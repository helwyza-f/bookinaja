package platformadmin

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/billing"
	platformrealtime "github.com/helwiza/backend/internal/platform/realtime"
	"github.com/helwiza/backend/internal/platform/security"
	"github.com/lib/pq"
)

// Notifier = kemampuan minimal kirim notifikasi (inbox + push) yang dipenuhi
// oleh notification.Service. Disuntik lewat SetNotifier agar platformadmin tidak
// bergantung langsung ke paket notification (hindari import cycle & urutan wiring).
type Notifier interface {
	NotifyCustomer(ctx context.Context, customerID uuid.UUID, typ, title, body string, data map[string]string)
	NotifyTenantStaff(ctx context.Context, tenantID, excludeOwnerID, title, body string, data map[string]string)
}

func xenditConfigured() bool {
	return strings.TrimSpace(os.Getenv("XENDIT_SECRET_KEY")) != "" &&
		strings.TrimSpace(os.Getenv("XENDIT_CALLBACK_TOKEN")) != ""
}

func midtransConfigured() bool {
	return strings.TrimSpace(os.Getenv("MIDTRANS_SERVER_KEY")) != ""
}

type Handler struct {
	svc             *Service
	repo            *Repository
	notifier        Notifier
	bookingVerifier BookingPlatformVerifier
	salesVerifier   SalesPlatformVerifier
	realtime        interface {
		Publish(string, platformrealtime.Event) error
	}
}

func NewHandler(svc *Service, repo *Repository) *Handler {
	return &Handler{svc: svc, repo: repo}
}

// SetNotifier menyuntik implementasi Notifier (dipanggil di main setelah
// notification.Service dibuat).
func (h *Handler) SetNotifier(n Notifier) { h.notifier = n }

func (h *Handler) SetPaymentVerifiers(booking BookingPlatformVerifier, sales SalesPlatformVerifier) {
	h.bookingVerifier, h.salesVerifier = booking, sales
}

func (h *Handler) SetRealtime(b interface {
	Publish(string, platformrealtime.Event) error
}) {
	h.realtime = b
}

func (h *Handler) emitFinance(tenantID uuid.UUID, eventType string, entityID uuid.UUID) {
	if h.realtime == nil {
		return
	}
	e := platformrealtime.NewEvent(eventType)
	e.TenantID, e.EntityType, e.EntityID = tenantID.String(), "bookinaja_finance", entityID.String()
	_ = h.realtime.Publish(platformrealtime.TenantFinanceChannel(tenantID.String()), e)
}

func (h *Handler) emitSubscriptionPayment(tenantID uuid.UUID, orderID, action string) {
	if h.realtime == nil {
		return
	}
	eventType := "subscription.payment_rejected"
	status := "rejected"
	if action == "approve" {
		eventType = "subscription.payment_approved"
		status = "paid"
	}
	e := platformrealtime.NewEvent(eventType)
	e.TenantID, e.EntityType, e.EntityID = tenantID.String(), "subscription_payment", orderID
	e.Summary = map[string]any{"status": status}
	e.Refs = map[string]any{"order_id": orderID}
	_ = h.realtime.Publish(platformrealtime.TenantFinanceChannel(tenantID.String()), e)
	_ = h.realtime.Publish(platformrealtime.TenantDashboardChannel(tenantID.String()), e)
}

func (h *Handler) PaymentReconciliations(c *gin.Context) {
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	pageSize, _ := strconv.Atoi(c.DefaultQuery("page_size", "25"))
	data, err := h.repo.ListPaymentReconciliations(c.Request.Context(), c.Query("status"), c.Query("settlement_status"), c.Query("tenant_id"), page, pageSize)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) PaymentReconciliationDetail(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id tidak valid"})
		return
	}
	item, err := h.repo.GetPaymentReconciliation(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "rekonsiliasi tidak ditemukan"})
		return
	}
	respondData(c, item)
}

func (h *Handler) reviewPaymentReconciliation(c *gin.Context, action string) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id tidak valid"})
		return
	}
	var req struct {
		Note string `json:"note"`
	}
	_ = c.ShouldBindJSON(&req)
	actor := reconciliationActor(c.GetString("userID"))
	if action == "needs-review" {
		if err := h.repo.MarkReconciliationNeedsReview(c.Request.Context(), id, actor, req.Note); err != nil {
			c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusOK, gin.H{"message": "rekonsiliasi ditandai perlu pemeriksaan"})
		return
	}
	item, err := h.repo.GetPaymentReconciliation(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "rekonsiliasi tidak ditemukan"})
		return
	}
	approve := action == "verify"
	if !approve && strings.TrimSpace(req.Note) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "alasan penolakan wajib diisi"})
		return
	}
	tx, err := h.repo.db.BeginTxx(c.Request.Context(), nil)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(c.Request.Context(), `SELECT pg_advisory_xact_lock(hashtext($1))`, item.TenantID.String()); err != nil {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
		return
	}
	item, err = h.repo.GetPaymentReconciliationForUpdate(c.Request.Context(), tx, id)
	if err != nil {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
		return
	}
	var afterCommit func()
	switch item.SourceType {
	case "booking":
		if h.bookingVerifier == nil {
			err = errors.New("verifier booking belum tersedia")
		} else {
			afterCommit, err = h.bookingVerifier.PlatformVerifyManualBookingPaymentTx(c.Request.Context(), tx, item.TenantID, item.PaymentAttemptID, approve, req.Note, actor)
		}
	case "sales_order":
		if h.salesVerifier == nil {
			err = errors.New("verifier order belum tersedia")
		} else {
			afterCommit, err = h.salesVerifier.PlatformVerifyManualPaymentTx(c.Request.Context(), tx, item.TenantID, item.PaymentAttemptID, approve, req.Note, actor)
		}
	default:
		err = errors.New("sumber rekonsiliasi tidak dikenal")
	}
	if err != nil {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
		return
	}
	if err := h.repo.FinalizePaymentReconciliationTx(c.Request.Context(), tx, item, approve, actor, req.Note); err != nil {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
		return
	}
	if err := tx.Commit(); err != nil {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
		return
	}
	if afterCommit != nil {
		afterCommit()
	}
	h.emitFinance(item.TenantID, map[bool]string{true: "finance.reconciliation.verified", false: "finance.reconciliation.rejected"}[approve], item.ID)
	c.JSON(http.StatusOK, gin.H{"message": map[bool]string{true: "pembayaran diverifikasi", false: "pembayaran ditolak"}[approve]})
}

func (h *Handler) VerifyPaymentReconciliation(c *gin.Context) {
	h.reviewPaymentReconciliation(c, "verify")
}
func (h *Handler) RejectPaymentReconciliation(c *gin.Context) {
	h.reviewPaymentReconciliation(c, "reject")
}
func (h *Handler) NeedsReviewPaymentReconciliation(c *gin.Context) {
	h.reviewPaymentReconciliation(c, "needs-review")
}

func (h *Handler) BalanceWithdrawals(c *gin.Context) {
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	size, _ := strconv.Atoi(c.DefaultQuery("page_size", "25"))
	data, err := h.repo.ListBalanceWithdrawals(c.Request.Context(), c.Query("status"), page, size)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) updateBalanceWithdrawal(c *gin.Context, action string) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id tidak valid"})
		return
	}
	var req struct {
		Note      string `json:"note"`
		Reference string `json:"reference"`
		ProofURL  string `json:"proof_url"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	item, lookupErr := h.repo.GetBalanceWithdrawal(c.Request.Context(), id)
	if lookupErr != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "withdrawal tidak ditemukan"})
		return
	}
	if err := h.repo.UpdateBalanceWithdrawal(c.Request.Context(), id, action, reconciliationActor(c.GetString("userID")), req.Note, req.Reference, req.ProofURL); err != nil {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
		return
	}
	h.emitFinance(item.TenantID, "finance.withdrawal."+action, id)
	// Kabari tenant bahwa status penarikan berubah (inbox + push). Non-blocking
	// terhadap respons; kegagalan notif tak menggagalkan aksi.
	if h.notifier != nil {
		if title, body := withdrawalNotice(action, item.Amount); title != "" {
			h.notifier.NotifyTenantStaff(c.Request.Context(), item.TenantID.String(), "", title, body, map[string]string{
				"type":          "finance",
				"withdrawal_id": id.String(),
			})
		}
	}
	c.JSON(http.StatusOK, gin.H{"message": "withdrawal diperbarui"})
}

// withdrawalNotice menyusun judul & isi notifikasi tenant per aksi payout.
func withdrawalNotice(action string, amount int64) (string, string) {
	nominal := "Rp" + formatThousands(amount)
	switch action {
	case "process":
		return "Penarikan saldo diproses",
			"Pengajuan penarikan " + nominal + " sedang diproses tim Bookinaja."
	case "reject":
		return "Penarikan saldo ditolak",
			"Pengajuan penarikan " + nominal + " ditolak. Cek catatan admin di menu Saldo Bookinaja."
	case "payout":
		return "Penarikan saldo berhasil",
			"Penarikan " + nominal + " sudah ditransfer ke rekening payout Anda."
	default:
		return "", ""
	}
}

// formatThousands memformat angka rupiah dengan pemisah ribuan titik.
func formatThousands(v int64) string {
	neg := v < 0
	if neg {
		v = -v
	}
	digits := fmt.Sprintf("%d", v)
	var b strings.Builder
	for i, c := range digits {
		if i > 0 && (len(digits)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(c)
	}
	if neg {
		return "-" + b.String()
	}
	return b.String()
}
func (h *Handler) ProcessBalanceWithdrawal(c *gin.Context) { h.updateBalanceWithdrawal(c, "process") }
func (h *Handler) RejectBalanceWithdrawal(c *gin.Context)  { h.updateBalanceWithdrawal(c, "reject") }
func (h *Handler) PayoutBalanceWithdrawal(c *gin.Context)  { h.updateBalanceWithdrawal(c, "payout") }

func (h *Handler) ListQRISTerms(c *gin.Context) {
	items, err := h.repo.ListQRISTerms(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, gin.H{"items": items})
}
func (h *Handler) PublishQRISTerms(c *gin.Context) {
	var req struct {
		Version     string     `json:"version"`
		Title       string     `json:"title"`
		ContentURL  string     `json:"content_url"`
		ContentText string     `json:"content_text"`
		EffectiveAt *time.Time `json:"effective_at"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	when := time.Now().UTC()
	if req.EffectiveAt != nil {
		when = *req.EffectiveAt
	}
	item, err := h.repo.PublishQRISTerms(c.Request.Context(), req.Version, req.Title, req.ContentURL, req.ContentText, when)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"data": item})
}

func (h *Handler) Login(c *gin.Context) {
	var req struct {
		Email    string `json:"email" binding:"required,email"`
		Password string `json:"password" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "email dan password wajib diisi"})
		return
	}
	if err := h.svc.Authenticate(req.Email, req.Password); err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "email atau password salah"})
		return
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"user_id":   "platform-admin",
		"tenant_id": "",
		"role":      "platform_admin",
		"exp":       time.Now().Add(time.Hour * 168).Unix(),
	})
	tokenString, err := token.SignedString([]byte(security.JWTSecret()))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal membuat token"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"token": tokenString, "user": gin.H{"email": req.Email, "role": "platform_admin"}})
}

func (h *Handler) Me(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"status": "authenticated", "role": c.GetString("userRole")})
}

func (h *Handler) Summary(c *gin.Context) {
	data, err := h.repo.Summary(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) DiscoveryAnalytics(c *gin.Context) {
	data, err := h.repo.GetDiscoveryAnalytics(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) SetTenantPlan(c *gin.Context) {
	tenantID, err := uuid.Parse(strings.TrimSpace(c.Param("tenant_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant id tidak valid"})
		return
	}
	var req struct {
		Plan string `json:"plan"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload plan tidak valid"})
		return
	}
	if err := h.repo.SetTenantPlan(c.Request.Context(), tenantID, req.Plan); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "plan tenant diperbarui"})
}

func (h *Handler) GetPaymentGatewaySetting(c *gin.Context) {
	data, err := h.repo.GetPaymentGatewaySetting(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, gin.H{
		"active_gateway":      data.ActiveGateway,
		"updated_at":          data.UpdatedAt,
		"midtrans_configured": midtransConfigured(),
		"xendit_configured":   xenditConfigured(),
	})
}

func (h *Handler) UpdatePaymentGatewaySetting(c *gin.Context) {
	var req struct {
		ActiveGateway string `json:"active_gateway"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload gateway pembayaran tidak valid"})
		return
	}
	gateway := strings.ToLower(strings.TrimSpace(req.ActiveGateway))
	if gateway != "midtrans" && gateway != "xendit" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "gateway tidak dikenal (pilih midtrans atau xendit)"})
		return
	}
	// Cegah mengaktifkan gateway yang key-nya belum ada di server.
	if gateway == "xendit" && !xenditConfigured() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Key Xendit belum dikonfigurasi di server (XENDIT_SECRET_KEY & XENDIT_CALLBACK_TOKEN)"})
		return
	}
	if gateway == "midtrans" && !midtransConfigured() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Key Midtrans belum dikonfigurasi di server (MIDTRANS_SERVER_KEY)"})
		return
	}
	if err := h.repo.UpdatePaymentGatewaySetting(c.Request.Context(), gateway); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	billing.InvalidateGatewayCache()

	data, err := h.repo.GetPaymentGatewaySetting(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"message": "gateway pembayaran diperbarui",
		"data": gin.H{
			"active_gateway":      data.ActiveGateway,
			"updated_at":          data.UpdatedAt,
			"midtrans_configured": midtransConfigured(),
			"xendit_configured":   xenditConfigured(),
		},
	})
}

func (h *Handler) GetQRISPlatformSetting(c *gin.Context) {
	data, err := h.repo.GetQRISPlatformSetting(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, gin.H{
		"image_url":     data.ImageURL,
		"merchant_name": data.MerchantName,
	})
}

func (h *Handler) UpdateQRISPlatformSetting(c *gin.Context) {
	var req struct {
		ImageURL     string `json:"image_url"`
		MerchantName string `json:"merchant_name"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload QRIS Bookinaja tidak valid"})
		return
	}
	data, err := h.repo.UpdateQRISPlatformSetting(c.Request.Context(), req.ImageURL, req.MerchantName)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"message": "QRIS Bookinaja diperbarui",
		"data": gin.H{
			"image_url":     data.ImageURL,
			"merchant_name": data.MerchantName,
		},
	})
}

// digitsOnly menyaring jadi angka saja (format wa.me, tanpa + / spasi).
func digitsOnly(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// GetSupportSetting (platform admin) — baca nomor WA support.
func (h *Handler) GetSupportSetting(c *gin.Context) {
	wa, err := h.repo.GetSupportWhatsApp(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat setelan support"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"support_whatsapp": wa})
}

// UpdateSupportSetting (platform admin) — ubah nomor WA support.
func (h *Handler) UpdateSupportSetting(c *gin.Context) {
	var req struct {
		SupportWhatsApp string `json:"support_whatsapp"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	wa := digitsOnly(req.SupportWhatsApp)
	if err := h.repo.UpdateSupportWhatsApp(c.Request.Context(), wa); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal menyimpan nomor support"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Nomor WhatsApp support diperbarui", "support_whatsapp": wa})
}

// PublicAppConfig (tanpa auth) — konfigurasi app runtime utk klien mobile,
// mis. nomor WA support agar bisa diganti dari admin panel tanpa rebuild app.
func (h *Handler) PublicAppConfig(c *gin.Context) {
	wa, _ := h.repo.GetSupportWhatsApp(c.Request.Context())
	c.JSON(http.StatusOK, gin.H{"support_whatsapp": wa})
}

func (h *Handler) GetDiscoveryFeedSetting(c *gin.Context) {
	data, err := h.repo.GetDiscoveryFeedSetting(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) UpdateDiscoveryFeedSetting(c *gin.Context) {
	var req struct {
		EnableDiscoveryPosts bool `json:"enable_discovery_posts"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload pengaturan discovery feed tidak valid"})
		return
	}
	if err := h.repo.UpdateDiscoveryFeedSetting(c.Request.Context(), req.EnableDiscoveryPosts); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	data, err := h.repo.GetDiscoveryFeedSetting(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"message": "pengaturan discovery feed diperbarui",
		"data":    data,
	})
}

func (h *Handler) GetPlanFeatureSettings(c *gin.Context) {
	data, err := h.svc.LoadPlanFeatureSettings(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) UpdatePlanFeatureSettings(c *gin.Context) {
	var req struct {
		Plans map[string][]string `json:"plans"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload plan features tidak valid"})
		return
	}

	data, err := h.svc.UpdatePlanFeatureSettings(c.Request.Context(), req.Plans)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "plan features diperbarui",
		"data":    data,
	})
}

func (h *Handler) Tenants(c *gin.Context) {
	data, err := h.repo.ListTenants(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) UpdateTenantDiscoveryEditorial(c *gin.Context) {
	tenantID := strings.TrimSpace(c.Param("tenant_id"))
	if tenantID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id wajib diisi"})
		return
	}

	var req struct {
		DiscoveryHeadline    string     `json:"discovery_headline"`
		DiscoverySubheadline string     `json:"discovery_subheadline"`
		PromoLabel           string     `json:"promo_label"`
		FeaturedImageURL     string     `json:"featured_image_url"`
		HighlightCopy        string     `json:"highlight_copy"`
		DiscoveryTags        []string   `json:"discovery_tags"`
		DiscoveryBadges      []string   `json:"discovery_badges"`
		DiscoveryFeatured    bool       `json:"discovery_featured"`
		DiscoveryPromoted    bool       `json:"discovery_promoted"`
		DiscoveryPriority    int        `json:"discovery_priority"`
		PromoStartsAt        *time.Time `json:"promo_starts_at"`
		PromoEndsAt          *time.Time `json:"promo_ends_at"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload editorial tidak valid"})
		return
	}
	if req.DiscoveryPriority < 0 {
		req.DiscoveryPriority = 0
	}

	payload := map[string]any{
		"tenant_id":             tenantID,
		"discovery_headline":    strings.TrimSpace(req.DiscoveryHeadline),
		"discovery_subheadline": strings.TrimSpace(req.DiscoverySubheadline),
		"promo_label":           strings.TrimSpace(req.PromoLabel),
		"featured_image_url":    strings.TrimSpace(req.FeaturedImageURL),
		"highlight_copy":        strings.TrimSpace(req.HighlightCopy),
		"discovery_tags":        pq.StringArray(cleanStringSlice(req.DiscoveryTags)),
		"discovery_badges":      pq.StringArray(cleanStringSlice(req.DiscoveryBadges)),
		"discovery_featured":    req.DiscoveryFeatured,
		"discovery_promoted":    req.DiscoveryPromoted,
		"discovery_priority":    req.DiscoveryPriority,
		"promo_starts_at":       req.PromoStartsAt,
		"promo_ends_at":         req.PromoEndsAt,
	}

	if err := h.repo.UpdateTenantDiscoveryEditorial(c.Request.Context(), tenantID, payload); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "editorial discovery tenant diperbarui"})
}

func cleanStringSlice(values []string) []string {
	out := make([]string, 0, len(values))
	seen := map[string]struct{}{}
	for _, value := range values {
		trimmed := strings.TrimSpace(value)
		if trimmed == "" {
			continue
		}
		key := strings.ToLower(trimmed)
		if _, exists := seen[key]; exists {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, trimmed)
	}
	return out
}

func (h *Handler) Customers(c *gin.Context) {
	data, err := h.repo.ListCustomers(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) TenantDetail(c *gin.Context) {
	tenantID := strings.TrimSpace(c.Param("tenant_id"))
	if tenantID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id wajib diisi"})
		return
	}
	detail, err := h.repo.GetTenantDetail(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	insights, err := h.repo.GetTenantInsights(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	balance, err := h.repo.GetTenantBalance(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, gin.H{
		"tenant": detail,
		"summary": gin.H{
			"subscription_summary": gin.H{
				"revenue":              insights["subscription_revenue"],
				"transactions":         insights["subscription_transactions"],
				"status":               detail["status"],
				"current_period_start": detail["subscription_current_period_start"],
				"current_period_end":   detail["subscription_current_period_end"],
			},
			"booking_summary": gin.H{
				"balance":       balance["balance"],
				"transactions":  insights["booking_transactions"],
				"customers":     insights["customers_count"],
				"bookings":      insights["bookings_count"],
				"midtrans_logs": insights["midtrans_logs"],
			},
		},
	})
}

func (h *Handler) TenantCustomers(c *gin.Context) {
	tenantID := strings.TrimSpace(c.Param("tenant_id"))
	if tenantID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id wajib diisi"})
		return
	}
	data, err := h.repo.ListCustomersByTenant(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) TenantTransactions(c *gin.Context) {
	tenantID := strings.TrimSpace(c.Param("tenant_id"))
	if tenantID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id wajib diisi"})
		return
	}
	page, pageSize := parsePageParams(c)
	data, total, err := h.repo.ListTransactionsByTenant(c.Request.Context(), tenantID, page, pageSize)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondPage(c, data, page, pageSize, total)
}

func (h *Handler) Transactions(c *gin.Context) {
	page, pageSize := parsePageParams(c)
	data, total, err := h.repo.ListTransactions(c.Request.Context(), page, pageSize)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondPage(c, data, page, pageSize, total)
}

func (h *Handler) TenantBalances(c *gin.Context) {
	data, err := h.repo.ListTenantBalances(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) TenantBalanceDetail(c *gin.Context) {
	tenantID := strings.TrimSpace(c.Param("tenant_id"))
	if tenantID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id wajib diisi"})
		return
	}
	data, err := h.repo.GetTenantBalance(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) MidtransNotifications(c *gin.Context) {
	tenantSlug := strings.TrimSpace(c.Query("tenant"))
	page, pageSize := parsePageParams(c)
	data, total, err := h.repo.ListMidtransNotificationLogs(c.Request.Context(), page, pageSize, tenantSlug)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondPage(c, data, page, pageSize, total)
}

func (h *Handler) TenantMidtransNotifications(c *gin.Context) {
	tenantID := strings.TrimSpace(c.Param("tenant_id"))
	if tenantID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id wajib diisi"})
		return
	}
	page, pageSize := parsePageParams(c)
	data, total, err := h.repo.ListMidtransNotificationLogsByTenantID(c.Request.Context(), tenantID, page, pageSize)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondPage(c, data, page, pageSize, total)
}

func (h *Handler) Revenue(c *gin.Context) {
	tenantSlug := strings.TrimSpace(c.Query("tenant"))
	start, _ := parseTimePtr(c.Query("from"))
	end, _ := parseTimePtr(c.Query("to"))

	data, err := h.repo.RevenueReport(c.Request.Context(), tenantSlug, start, end)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) RevenueBreakdown(c *gin.Context) {
	start, _ := parseTimePtr(c.Query("from"))
	end, _ := parseTimePtr(c.Query("to"))

	data, err := h.repo.RevenueByTenant(c.Request.Context(), start, end)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) RevenueTimeseries(c *gin.Context) {
	tenantSlug := strings.TrimSpace(c.Query("tenant"))
	interval := strings.TrimSpace(c.Query("interval"))
	start, _ := parseTimePtr(c.Query("from"))
	end, _ := parseTimePtr(c.Query("to"))

	data, err := h.repo.RevenueTimeseries(c.Request.Context(), tenantSlug, interval, start, end)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) RevenueCSV(c *gin.Context) {
	tenantSlug := strings.TrimSpace(c.Query("tenant"))
	start, _ := parseTimePtr(c.Query("from"))
	end, _ := parseTimePtr(c.Query("to"))

	csvData, err := h.repo.RevenueCSV(c.Request.Context(), tenantSlug, start, end)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	filename := "revenue-report.csv"
	if tenantSlug != "" {
		filename = "revenue-" + sanitizeFilename(tenantSlug) + ".csv"
	}
	c.Header("Content-Type", "text/csv")
	c.Header("Content-Disposition", `attachment; filename="`+filename+`"`)
	_, _ = c.Writer.WriteString(csvData)
}

func (h *Handler) ReferralWithdrawals(c *gin.Context) {
	status := strings.TrimSpace(c.Query("status"))
	data, err := h.repo.ListReferralWithdrawals(c.Request.Context(), status)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) UpdateReferralWithdrawalStatus(c *gin.Context) {
	withdrawalID := strings.TrimSpace(c.Param("id"))
	if withdrawalID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "withdrawal id wajib diisi"})
		return
	}
	var req struct {
		Status string `json:"status" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "status wajib diisi"})
		return
	}
	if err := h.repo.UpdateReferralWithdrawalStatus(c.Request.Context(), withdrawalID, req.Status); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "status pencairan diperbarui"})
}

func parseTimePtr(raw string) (*time.Time, error) {
	if strings.TrimSpace(raw) == "" {
		return nil, nil
	}
	parsed, err := time.Parse("2006-01-02", raw)
	if err != nil {
		return nil, err
	}
	return &parsed, nil
}

func parsePageParams(c *gin.Context) (int, int) {
	page := 1
	pageSize := 25
	if raw := strings.TrimSpace(c.Query("page")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
			page = parsed
		}
	}
	if raw := strings.TrimSpace(c.Query("page_size")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
			pageSize = parsed
		}
	}
	return page, pageSize
}

func respondData(c *gin.Context, data any) {
	c.JSON(http.StatusOK, gin.H{"data": data})
}

func respondPage(c *gin.Context, items any, page, pageSize, total int) {
	c.JSON(http.StatusOK, gin.H{
		"data": items,
		"meta": gin.H{
			"page":      page,
			"page_size": pageSize,
			"total":     total,
		},
	})
}

func sanitizeFilename(value string) string {
	safe := strings.TrimSpace(strings.ToLower(value))
	safe = strings.ReplaceAll(safe, " ", "-")
	safe = strings.Map(func(r rune) rune {
		switch {
		case r >= 'a' && r <= 'z':
			return r
		case r >= '0' && r <= '9':
			return r
		case r == '-', r == '_':
			return r
		default:
			return '-'
		}
	}, safe)
	safe = strings.Trim(safe, "-_")
	if safe == "" {
		return "report"
	}
	return safe
}

// =============================================================================
// PLAN PRICING
// =============================================================================

func (h *Handler) GetPlanPricing(c *gin.Context) {
	res, err := h.repo.GetPlanPricing(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat harga paket"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": res})
}

func (h *Handler) UpdatePlanPricing(c *gin.Context) {
	var req struct {
		Plans map[string]PlanPricingEntry `json:"plans" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || len(req.Plans) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload plans wajib diisi"})
		return
	}
	for name, entry := range req.Plans {
		if entry.Monthly < 0 || entry.Annual < 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "harga tidak boleh negatif: " + name})
			return
		}
	}
	if err := h.repo.UpdatePlanPricing(c.Request.Context(), req.Plans); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal menyimpan harga paket"})
		return
	}
	res, _ := h.repo.GetPlanPricing(c.Request.Context())
	c.JSON(http.StatusOK, gin.H{"data": res})
}

// =============================================================================
// BILLING LIFECYCLE — trial & grace (period/phase)
// =============================================================================

func (h *Handler) GetBillingLifecycle(c *gin.Context) {
	res, err := h.repo.GetBillingLifecycle(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat konfigurasi lifecycle"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": res})
}

func (h *Handler) UpdateBillingLifecycle(c *gin.Context) {
	var req struct {
		TrialDays        int `json:"trial_days"`
		GraceFrictionDay int `json:"grace_friction_day"`
		GraceLockDay     int `json:"grace_lock_day"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload lifecycle tidak valid"})
		return
	}
	res, err := h.svc.UpdateBillingLifecycle(c.Request.Context(), BillingLifecycle{
		TrialDays:        req.TrialDays,
		GraceFrictionDay: req.GraceFrictionDay,
		GraceLockDay:     req.GraceLockDay,
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "konfigurasi lifecycle diperbarui", "data": res})
}

// =============================================================================
// OTP LOGS
// =============================================================================

func (h *Handler) ListOtpLogs(c *gin.Context) {
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	pageSize, _ := strconv.Atoi(c.DefaultQuery("page_size", "25"))
	status := c.Query("status")
	q := c.Query("q")
	items, total, err := h.repo.ListOtpLogs(c.Request.Context(), status, q, page, pageSize)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat log OTP"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"data": items,
		"meta": gin.H{"page": page, "page_size": pageSize, "total": total},
	})
}

// =============================================================================
// BROADCAST NOTIFIKASI
// =============================================================================

func (h *Handler) Broadcast(c *gin.Context) {
	if h.notifier == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "notifier belum siap"})
		return
	}
	var req struct {
		Target     string `json:"target" binding:"required"` // all_staff | tenant_staff | tenant_customers | customer
		TenantID   string `json:"tenant_id"`
		CustomerID string `json:"customer_id"`
		Title      string `json:"title" binding:"required"`
		Body       string `json:"body"`
		LinkURL    string `json:"link"`      // deep-link internal (bookinaja://…) atau URL web
		ImageURL   string `json:"image_url"` // banner opsional di detail notifikasi
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "target dan title wajib diisi"})
		return
	}
	title := strings.TrimSpace(req.Title)
	body := strings.TrimSpace(req.Body)
	if title == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "title wajib diisi"})
		return
	}
	data := map[string]string{"source": "platform_broadcast"}
	if l := strings.TrimSpace(req.LinkURL); l != "" {
		data["link"] = l
	}
	if img := strings.TrimSpace(req.ImageURL); img != "" {
		data["image_url"] = img
	}
	ctx := c.Request.Context()

	switch req.Target {
	case "customer":
		id, err := uuid.Parse(strings.TrimSpace(req.CustomerID))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "customer_id tidak valid"})
			return
		}
		h.notifier.NotifyCustomer(ctx, id, "general", title, body, data)
		c.JSON(http.StatusOK, gin.H{"queued": 1})
		return

	case "tenant_staff":
		if strings.TrimSpace(req.TenantID) == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id wajib diisi"})
			return
		}
		h.notifier.NotifyTenantStaff(ctx, req.TenantID, "", title, body, data)
		c.JSON(http.StatusOK, gin.H{"queued": 1})
		return

	case "all_staff":
		ids, err := h.repo.ListActiveTenantIDs(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat daftar tenant"})
			return
		}
		go func() {
			bg := context.Background()
			for _, id := range ids {
				h.notifier.NotifyTenantStaff(bg, id, "", title, body, data)
			}
		}()
		c.JSON(http.StatusOK, gin.H{"queued": len(ids)})
		return

	case "tenant_customers":
		if strings.TrimSpace(req.TenantID) == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id wajib diisi"})
			return
		}
		ids, err := h.repo.ListCustomerIDs(ctx, req.TenantID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat daftar customer"})
			return
		}
		go func() {
			bg := context.Background()
			for _, s := range ids {
				if id, err := uuid.Parse(s); err == nil {
					h.notifier.NotifyCustomer(bg, id, "general", title, body, data)
				}
			}
		}()
		c.JSON(http.StatusOK, gin.H{"queued": len(ids)})
		return

	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "target tidak dikenal"})
	}
}

// =============================================================================
// APP VERSION (update control)
// =============================================================================

// PublicAppVersion — dipanggil app mobile saat launch (tanpa auth). Query
// ?platform=android|ios → kembalikan build terbaru/min + store url + pesan.
func (h *Handler) PublicAppVersion(c *gin.Context) {
	cfg, err := h.repo.GetAppVersionConfig(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat versi"})
		return
	}
	plat := strings.ToLower(strings.TrimSpace(c.Query("platform")))
	block := cfg.Android
	if plat == "ios" {
		block = cfg.IOS
	}
	c.JSON(http.StatusOK, gin.H{
		"platform":       plat,
		"latest_version": block.LatestVersion,
		"min_version":    block.MinVersion,
		"latest_build":   block.LatestBuild,
		"min_build":      block.MinBuild,
		"store_url":      block.StoreURL,
		"message":        cfg.Message,
	})
}

func (h *Handler) GetAppVersion(c *gin.Context) {
	cfg, err := h.repo.GetAppVersionConfig(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, cfg)
}

func (h *Handler) UpdateAppVersion(c *gin.Context) {
	var req AppVersionConfig
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload versi tidak valid"})
		return
	}
	if err := h.repo.UpdateAppVersionConfig(c.Request.Context(), req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	cfg, _ := h.repo.GetAppVersionConfig(c.Request.Context())
	c.JSON(http.StatusOK, gin.H{"message": "versi aplikasi diperbarui", "data": cfg})
}

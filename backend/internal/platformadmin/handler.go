package platformadmin

import (
	"context"
	"github.com/helwiza/backend/internal/platform/platformmidtrans"
	"log"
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

func (h *Handler) midtransConfigured(ctx context.Context) bool {
	return platformmidtrans.Configured(ctx, h.repo.db)
}

type Handler struct {
	svc      *Service
	repo     *Repository
	notifier Notifier
	realtime interface {
		Publish(string, platformrealtime.Event) error
	}
	appGate appGate
}

func NewHandler(svc *Service, repo *Repository) *Handler {
	h := &Handler{svc: svc, repo: repo}
	h.appGate.load = repo.GetAppVersionConfig
	return h
}

// SetNotifier menyuntik implementasi Notifier (dipanggil di main setelah
// notification.Service dibuat).
func (h *Handler) SetNotifier(n Notifier) { h.notifier = n }

func (h *Handler) SetRealtime(b interface {
	Publish(string, platformrealtime.Event) error
}) {
	h.realtime = b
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
	h.repo.LogPlatformSubscriptionChange(c.Request.Context(), tenantID, "platform_subscription_plan",
		map[string]any{"plan": req.Plan, "admin": c.GetString("userID")})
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
		"midtrans_configured": h.midtransConfigured(c.Request.Context()),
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
	if gateway != "midtrans" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "gateway tidak dikenal (hanya midtrans; Xendit sudah dipensiunkan)"})
		return
	}
	if gateway == "midtrans" && !h.midtransConfigured(c.Request.Context()) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Key Midtrans belum diisi (atur di Pengaturan → Midtrans)"})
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
			"midtrans_configured": h.midtransConfigured(c.Request.Context()),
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

// GetSupportSetting (platform admin) - baca nomor WA support.
func (h *Handler) GetSupportSetting(c *gin.Context) {
	wa, err := h.repo.GetSupportWhatsApp(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat setelan support"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"support_whatsapp": wa})
}

// UpdateSupportSetting (platform admin) - ubah nomor WA support.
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

// GetMasterKey (platform admin) - status master key (aktif + kapan di-rotate).
// Nilai key tidak pernah dikembalikan.
func (h *Handler) GetMasterKey(c *gin.Context) {
	info, err := h.svc.MasterKeyStatus(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat status master key"})
		return
	}
	c.JSON(http.StatusOK, info)
}

// SetMasterKey (platform admin) - set/rotate master key.
func (h *Handler) SetMasterKey(c *gin.Context) {
	var req struct {
		Key string `json:"key"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	info, err := h.svc.SetMasterKey(c.Request.Context(), req.Key)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Master key diperbarui", "status": info})
}

// DisableMasterKey (platform admin) - matikan master key.
func (h *Handler) DisableMasterKey(c *gin.Context) {
	if err := h.svc.DisableMasterKey(c.Request.Context()); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal menonaktifkan master key"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Master key dinonaktifkan"})
}

// PublicAppConfig (tanpa auth) - konfigurasi app runtime utk klien mobile,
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

func (h *Handler) CustomerDetail(c *gin.Context) {
	customerID := strings.TrimSpace(c.Param("customer_id"))
	if _, err := uuid.Parse(customerID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "customer id tidak valid"})
		return
	}
	data, err := h.repo.GetCustomer360(c.Request.Context(), customerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	if len(data) == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "customer tidak ditemukan"})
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

func (h *Handler) TenantDailyActivity(c *gin.Context) {
	tenantID := strings.TrimSpace(c.Param("tenant_id"))
	if tenantID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id wajib diisi"})
		return
	}
	days := 30
	if parsed, err := strconv.Atoi(strings.TrimSpace(c.DefaultQuery("days", "30"))); err == nil && parsed == 90 {
		days = 90
	}
	data, err := h.repo.GetTenantDailyActivity(c.Request.Context(), tenantID, days)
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
	go revalidateWebPricing()
	res, _ := h.repo.GetPlanPricing(c.Request.Context())
	c.JSON(http.StatusOK, gin.H{"data": res})
}

// revalidateWebPricing meminta website membuang cache harga paket supaya
// halaman /pricing langsung memakai harga baru. Gagal = cukup log; cache tetap
// kedaluwarsa sendiri dalam 5 menit.
func revalidateWebPricing() {
	root := strings.TrimSpace(os.Getenv("APP_ROOT_DOMAIN"))
	if root == "" {
		root = "bookinaja.com"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://"+root+"/api/revalidate/pricing", nil)
	if err != nil {
		return
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Printf("[pricing] revalidate web gagal: %v", err)
		return
	}
	_ = resp.Body.Close()
	if resp.StatusCode >= 300 {
		log.Printf("[pricing] revalidate web status %d", resp.StatusCode)
	}
}

// =============================================================================
// BILLING LIFECYCLE - trial & grace (period/phase)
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

// PublicAppVersion - dipanggil app mobile saat launch (tanpa auth). Query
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
	h.appGate.refresh()
	cfg, _ := h.repo.GetAppVersionConfig(c.Request.Context())
	c.JSON(http.StatusOK, gin.H{"message": "versi aplikasi diperbarui", "data": cfg})
}

// POST /platform/tenants/:tenant_id/unarchive - pulihkan workspace yg diarsipkan.
func (h *Handler) UnarchiveTenant(c *gin.Context) {
	tenantID, err := uuid.Parse(strings.TrimSpace(c.Param("tenant_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant id tidak valid"})
		return
	}
	if err := h.repo.UnarchiveTenant(c.Request.Context(), tenantID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "workspace dipulihkan"})
}

// PATCH /platform/tenants/:tenant_id/subscription/period - body {"period_end":"YYYY-MM-DD"}
// (akhir hari itu WIB) atau RFC3339.
func (h *Handler) SetTenantPeriodEnd(c *gin.Context) {
	tenantID, err := uuid.Parse(strings.TrimSpace(c.Param("tenant_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant id tidak valid"})
		return
	}
	var req struct {
		PeriodEnd string `json:"period_end"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	raw := strings.TrimSpace(req.PeriodEnd)
	end, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		wib := time.FixedZone("WIB", 7*3600)
		d, derr := time.ParseInLocation("2006-01-02", raw, wib)
		if derr != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "format tanggal harus YYYY-MM-DD"})
			return
		}
		end = d.Add(24*time.Hour - time.Second) // akhir hari
	}
	if err := h.repo.SetTenantPeriodEnd(c.Request.Context(), tenantID, end); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	h.repo.LogPlatformSubscriptionChange(c.Request.Context(), tenantID, "platform_subscription_period",
		map[string]any{"period_end": end, "admin": c.GetString("userID")})
	c.JSON(http.StatusOK, gin.H{"message": "tanggal berakhir langganan diperbarui"})
}

// GET /platform/tenants/:tenant_id/subscriptions - riwayat order + perubahan admin.
func (h *Handler) TenantSubscriptionHistory(c *gin.Context) {
	tenantID, err := uuid.Parse(strings.TrimSpace(c.Param("tenant_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant id tidak valid"})
		return
	}
	data, err := h.repo.TenantSubscriptionHistory(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

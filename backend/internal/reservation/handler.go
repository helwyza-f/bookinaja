package reservation

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"github.com/helwiza/backend/internal/bookingform"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/auth"
	"github.com/helwiza/backend/internal/fnb"
	"github.com/helwiza/backend/internal/middleware"
)

type Handler struct {
	service       *Service
	actorResolver actorResolver
}

type actorResolver interface {
	GetUserByID(ctx context.Context, id uuid.UUID) (*auth.CheckMeUserResponse, error)
}

func NewHandler(s *Service, resolver actorResolver) *Handler {
	return &Handler{service: s, actorResolver: resolver}
}

func (h *Handler) adminActor(c *gin.Context) ActorContext {
	actor := ActorContext{Type: "admin"}

	if roleValue, exists := c.Get("userRole"); exists {
		if role, ok := roleValue.(string); ok {
			actor.Role = role
		}
	}

	userValue, exists := c.Get("userID")
	if !exists {
		return actor
	}

	var userID uuid.UUID
	switch v := userValue.(type) {
	case uuid.UUID:
		userID = v
	case string:
		parsed, err := uuid.Parse(v)
		if err != nil {
			return actor
		}
		userID = parsed
	default:
		return actor
	}

	actor.UserID = &userID

	if h.actorResolver == nil {
		return actor
	}

	user, err := h.actorResolver.GetUserByID(c.Request.Context(), userID)
	if err != nil || user == nil {
		return actor
	}

	actor.Name = user.Name
	actor.Email = user.Email
	if user.Role != "" {
		actor.Role = user.Role
	}
	return actor
}

// --- PUBLIC ENDPOINTS (Tanpa Auth / Customer Facing) ---

// Create menangani pembuatan booking baru sekaligus Silent Login untuk Portal Customer
// PreviewBooking mengembalikan total + DP server-authoritative untuk sebuah
// pilihan, tanpa membuat booking. Dipakai app customer agar "bayar sekarang"
// jelas sebelum commit.
func (h *Handler) PreviewBooking(c *gin.Context) {
	var req PreviewBookingReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "LENGKAPI DATA BOOKING DENGAN BENAR"})
		return
	}
	res, err := h.service.PreviewBooking(c.Request.Context(), req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) Create(c *gin.Context) {
	var req CreateBookingReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "LENGKAPI DATA BOOKING DENGAN BENAR"})
		return
	}

	isManualWalkIn := c.FullPath() == "/api/v1/bookings/manual"

	// Memanggil service. Hasil kembalian menyertakan data Customer untuk generate JWT
	actor := ActorContext{Type: "customer"}
	if isManualWalkIn {
		actor = h.adminActor(c)
	}
	// Nomor sudah terdaftar & pemesan belum login sebagai pemilik nomor itu:
	// booking tetap dibuat, tapi akses akun (kode akses, redirect, profil)
	// ditahan sampai OTP ke nomor tersebut diverifikasi. Mencegah siapa pun
	// yang tahu nomor orang lain masuk ke akunnya lewat booking.
	needsOTP := false
	if !isManualWalkIn {
		ownerID, lookupErr := h.service.RegisteredCustomerID(c.Request.Context(), req.CustomerPhone)
		if lookupErr != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memeriksa nomor. Coba lagi."})
			return
		}
		needsOTP = ownerID != "" && middleware.CustomerIDFromBearer(c) != ownerID
	}

	b, cust, err := h.service.Create(c.Request.Context(), req, isManualWalkIn, actor)
	if err != nil {
		// Jika terjadi bentrok jadwal, return 409 Conflict
		if err.Error() == "MAAF, SLOT WAKTU TERSEBUT SUDAH TERISI" {
			c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
			return
		}
		if errors.Is(err, ErrCustomerNameRequired) {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if strings.HasPrefix(err.Error(), "MOHON ISI:") {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if err.Error() == "WAKTU BOOKING SUDAH LEWAT" ||
			err.Error() == "WAKTU MULAI DI LUAR JAM OPERASIONAL" ||
			err.Error() == "JADWAL DI LUAR JAM OPERASIONAL" {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	tenantSlugVal, _ := c.Get("tenantSlug")
	tenantSlug, _ := tenantSlugVal.(string)
	if needsOTP {
		otpErr := h.service.SendBookingOTP(c.Request.Context(), req.CustomerPhone)
		safe := *b
		safe.AccessToken = uuid.Nil
		resp := gin.H{
			"message":      "BOOKING BERHASIL",
			"booking_id":   b.ID,
			"booking":      safe,
			"requires_otp": true,
			"phone":        cust.Phone,
		}
		if otpErr != nil {
			resp["otp_error"] = otpErr.Error()
		}
		c.JSON(http.StatusCreated, resp)
		_ = h.service.SendBookingConfirmation(c.Request.Context(), b, cust, tenantSlug)
		return
	}

	redirectURL := bookingVerifyURL(tenantSlug, b.AccessToken.String())

	c.JSON(http.StatusCreated, gin.H{
		"message":      "BOOKING BERHASIL",
		"booking_id":   b.ID,
		"booking":      b,
		"customer":     cust,
		"redirect_url": redirectURL,
	})

	_ = h.service.SendBookingConfirmation(c.Request.Context(), b, cust, tenantSlug)
}

func (h *Handler) ExchangeAccessToken(c *gin.Context) {
	var req struct {
		Code string `json:"code" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "KODE AKSES TIDAK VALID"})
		return
	}

	booking, cust, sessionToken, err := h.service.ExchangeAccessToken(c.Request.Context(), req.Code)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":        "AKSES BERHASIL DITUKAR",
		"booking_id":     booking.ID,
		"tenant_slug":    booking.TenantSlug,
		"redirect_url":   fmt.Sprintf("/user/me/bookings/%s/live", booking.ID.String()),
		"customer_token": sessionToken,
		"customer":       cust,
	})
}

// Availability mengecek slot waktu yang sudah terisi (Busy Slots)
func (h *Handler) Availability(c *gin.Context) {
	resourceID := c.Param("resource_id")
	dateStr := c.Query("date")

	targetDate, err := time.Parse("2006-01-02", dateStr)
	if err != nil {
		targetDate = time.Now()
	}

	busy, err := h.service.GetAvailability(c.Request.Context(), resourceID, targetDate)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MENGAMBIL DATA JADWAL"})
		return
	}

	// Window operasional efektif untuk tanggal ini (jadwal per-hari + hari libur).
	openTime, closeTime, is24h, isClosed, _ := h.service.GetResourceOperatingWindow(c.Request.Context(), resourceID, targetDate)

	c.JSON(http.StatusOK, gin.H{
		"busy_slots":            busy,
		"slot_interval_minutes": h.service.GetResourceSlotInterval(c.Request.Context(), resourceID),
		"open_time":             openTime,
		"close_time":            closeTime,
		"is_24h":                is24h,
		"is_closed":             isClosed,
	})
}

// Status mengambil detail booking berdasarkan Access Token (Tiket Guest)
func (h *Handler) Status(c *gin.Context) {
	token := c.Param("token")
	b, err := h.service.GetStatusByToken(c.Request.Context(), token)
	if err != nil || b == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "RESERVASI TIDAK DITEMUKAN"})
		return
	}
	c.JSON(http.StatusOK, b)
}

// --- ADMIN & POS CONTROL HUB ENDPOINTS (Protected by Middleware) ---

// ListAll mengambil histori booking untuk tabel dashboard
func (h *Handler) ListAll(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	status := c.Query("status")
	from := c.Query("from")
	to := c.Query("to")
	// ?by=created → from/to memfilter waktu dibuat (bukan jadwal);
	// ?limit= opsional, dibatasi BookingListMaxRows.
	limit, _ := strconv.Atoi(c.Query("limit"))
	bookings, err := h.service.ListByTenant(c.Request.Context(), tenantID, status, from, to, c.Query("by"), limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, bookings)
}

func (h *Handler) GetAnalyticsSummary(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	days := 30
	if raw := c.Query("days"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed <= 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "PARAMETER days TIDAK VALID"})
			return
		}
		days = parsed
	}

	summary, err := h.service.GetAnalyticsSummary(c.Request.Context(), tenantID, days)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MENGAMBIL RINGKASAN BOOKING"})
		return
	}
	c.JSON(http.StatusOK, summary)
}

// GetAdvancedAnalytics - analitik lanjutan (fitur Pro, di-gate di router):
// jam sibuk, hari sibuk, retensi (baru vs kembali).
func (h *Handler) GetAdvancedAnalytics(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	days := 30
	if raw := c.Query("days"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed <= 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "PARAMETER days TIDAK VALID"})
			return
		}
		days = parsed
	}

	data, err := h.service.GetAdvancedAnalytics(c.Request.Context(), tenantID, days)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MENGAMBIL ANALITIK LANJUTAN"})
		return
	}
	c.JSON(http.StatusOK, data)
}

// ── Aturan harga fleksibel (fitur Pro, di-gate di router) ───────────────────
func (h *Handler) ListPricingRules(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	rules, err := h.service.ListPricingRules(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MEMUAT ATURAN HARGA"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rules})
}

func (h *Handler) CreatePricingRule(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	var req UpsertPricingRuleReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "PAYLOAD ATURAN HARGA TIDAK VALID"})
		return
	}
	rule, err := h.service.CreatePricingRule(c.Request.Context(), tenantID, req)
	if err != nil {
		if errors.Is(err, ErrInvalidPricingRule) {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MEMBUAT ATURAN HARGA"})
		return
	}
	c.JSON(http.StatusCreated, rule)
}

func (h *Handler) UpdatePricingRule(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	id := c.Param("id")
	var req UpsertPricingRuleReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "PAYLOAD ATURAN HARGA TIDAK VALID"})
		return
	}
	rule, err := h.service.UpdatePricingRule(c.Request.Context(), id, tenantID, req)
	if err != nil {
		if errors.Is(err, ErrInvalidPricingRule) {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MEMPERBARUI ATURAN HARGA"})
		return
	}
	c.JSON(http.StatusOK, rule)
}

func (h *Handler) DeletePricingRule(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	id := c.Param("id")
	if err := h.service.DeletePricingRule(c.Request.Context(), id, tenantID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MENGHAPUS ATURAN HARGA"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// GetActiveSessions menarik grid sesi Ongoing untuk POS
func (h *Handler) GetActiveSessions(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)

	sessions, err := h.service.GetActiveSessions(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MENGAMBIL SESI AKTIF"})
		return
	}
	c.JSON(http.StatusOK, sessions)
}

// AddOrder menambah item FnB ke bill bokingan dari POS
func (h *Handler) AddOrder(c *gin.Context) {
	bookingID := c.Param("id")
	tenantID := c.MustGet("tenantID").(string)

	var req AddOrderReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "DATA PESANAN TIDAK VALID"})
		return
	}

	err := h.service.AddFnbOrder(c.Request.Context(), bookingID, tenantID, req, h.adminActor(c))
	if err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "PESANAN BERHASIL DITAMBAHKAN"})
}

// ExtendSession menambah durasi unit dari Dashboard POS
func (h *Handler) ExtendSession(c *gin.Context) {
	bookingID := c.Param("id")
	tenantID := c.MustGet("tenantID").(string)

	var req struct {
		AdditionalDuration int `json:"additional_duration" binding:"required,min=1"`
		// Opsional: paket utama lain utk perpanjangan (kosong = paket saat ini).
		ResourceItemID string `json:"resource_item_id"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "DURASI MINIMAL 1 SESI"})
		return
	}

	err := h.service.ExtendSessionWithItem(c.Request.Context(), bookingID, tenantID, req.AdditionalDuration, req.ResourceItemID, h.adminActor(c))
	if err != nil {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "DURASI BERHASIL DIPERPANJANG"})
}

// AddAddonItem menambah layanan resource tambahan ke billing
func (h *Handler) AddAddonItem(c *gin.Context) {
	bookingID := c.Param("id")
	tenantID := c.MustGet("tenantID").(string)

	var req struct {
		ItemID string `json:"item_id" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ITEM ID WAJIB DIISI"})
		return
	}

	err := h.service.AddAddonOrder(c.Request.Context(), bookingID, tenantID, req.ItemID, h.adminActor(c))
	if err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "LAYANAN TAMBAHAN DITAMBAHKAN"})
}

// GetDetail detail lengkap untuk sidebar POS
func (h *Handler) GetDetail(c *gin.Context) {
	id := c.Param("id")
	tenantID := c.MustGet("tenantID").(string)

	booking, err := h.service.GetDetailForAdmin(c.Request.Context(), id, tenantID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			c.JSON(http.StatusNotFound, gin.H{"error": "BOOKING TIDAK DITEMUKAN"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, booking)
}

func (h *Handler) GetMyDetail(c *gin.Context) {
	id := c.Param("id")
	tenantID := optionalTenantID(c)
	customerIDValue, exists := c.Get("customerID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}

	customerID, ok := customerIDValue.(string)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}

	booking, err := h.service.GetDetailForCustomer(c.Request.Context(), id, tenantID, customerID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			c.JSON(http.StatusNotFound, gin.H{"error": "BOOKING TIDAK DITEMUKAN"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, booking)
}

func (h *Handler) GetCustomerResources(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	data, err := h.service.GetCustomerResources(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MENGAMBIL KATALOG"})
		return
	}
	c.JSON(http.StatusOK, data)
}

func (h *Handler) GetCustomerFnb(c *gin.Context) {
	tenantID := optionalTenantID(c)
	bookingID := c.Query("booking_id")
	search := c.Query("q")
	customerIDValue, exists := c.Get("customerID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	customerID, ok := customerIDValue.(string)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}

	if bookingID != "" {
		scopedItems, err := h.service.GetCustomerFnbMenuByBooking(c.Request.Context(), bookingID, tenantID, customerID, search)
		if err == nil {
			c.JSON(http.StatusOK, scopedItems)
			return
		}
	}

	var scopedItems []fnb.Item
	scopedItems, err := h.service.GetCustomerFnbMenu(c.Request.Context(), tenantID, search)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MENGAMBIL MENU"})
		return
	}
	c.JSON(http.StatusOK, scopedItems)
}

func (h *Handler) CustomerBookingAvailability(c *gin.Context) {
	tenantID := optionalTenantID(c)
	bookingID := c.Param("id")
	dateStr := c.Query("date")
	targetDate, err := time.Parse("2006-01-02", dateStr)
	if err != nil {
		targetDate = time.Now()
	}
	customerIDValue, exists := c.Get("customerID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	customerID, ok := customerIDValue.(string)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	avail, err := h.service.GetCustomerAvailabilityByBooking(c.Request.Context(), bookingID, tenantID, customerID, targetDate)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MENGAMBIL DATA JADWAL"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"busy_slots":            avail.Busy,
		"slot_interval_minutes": avail.IntervalMin,
		"open_time":             avail.OpenTime,
		"close_time":            avail.CloseTime,
	})
}

func (h *Handler) GetCustomerLiveSnapshot(c *gin.Context) {
	tenantID := optionalTenantID(c)
	customerIDValue, exists := c.Get("customerID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	customerID, ok := customerIDValue.(string)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	bookingID := c.Param("id")
	date := time.Now()
	if dateStr := c.Query("date"); dateStr != "" {
		if parsed, err := time.Parse("2006-01-02", dateStr); err == nil {
			date = parsed
		}
	}
	snapshot, err := h.service.GetCustomerLiveSnapshot(c.Request.Context(), bookingID, tenantID, customerID, date)
	if err != nil {
		if err.Error() == "LIVE CONTROLLER HANYA BISA DIAKSES SAAT SESI AKTIF" {
			c.JSON(http.StatusForbidden, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MENGAMBIL SNAPSHOT BOOKING"})
		return
	}
	c.JSON(http.StatusOK, snapshot)
}

func (h *Handler) CustomerExtendSession(c *gin.Context) {
	bookingID := c.Param("id")
	tenantID := optionalTenantID(c)
	customerIDValue, exists := c.Get("customerID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	customerID, ok := customerIDValue.(string)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}

	var req struct {
		AdditionalDuration int `json:"additional_duration" binding:"required,min=1"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "DURASI MINIMAL 1 SESI"})
		return
	}
	if err := h.service.CustomerExtendSession(c.Request.Context(), bookingID, tenantID, customerID, req.AdditionalDuration); err != nil {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "DURASI BERHASIL DIPERPANJANG"})
}

func (h *Handler) CustomerAddOrder(c *gin.Context) {
	bookingID := c.Param("id")
	tenantID := optionalTenantID(c)
	customerIDValue, exists := c.Get("customerID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	customerID, ok := customerIDValue.(string)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}

	var req AddOrderReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "DATA PESANAN TIDAK VALID"})
		return
	}
	if err := h.service.CustomerAddFnbOrder(c.Request.Context(), bookingID, tenantID, customerID, req); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "PESANAN BERHASIL DITAMBAHKAN"})
}

func (h *Handler) CustomerAddAddonItem(c *gin.Context) {
	bookingID := c.Param("id")
	tenantID := optionalTenantID(c)
	customerIDValue, exists := c.Get("customerID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	customerID, ok := customerIDValue.(string)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}

	var req struct {
		ItemID string `json:"item_id" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ITEM ID WAJIB DIISI"})
		return
	}
	if err := h.service.CustomerAddAddonOrder(c.Request.Context(), bookingID, tenantID, customerID, req.ItemID); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "LAYANAN TAMBAHAN DITAMBAHKAN"})
}

func (h *Handler) CustomerActivate(c *gin.Context) {
	bookingID := c.Param("id")
	tenantID := optionalTenantID(c)
	customerIDValue, exists := c.Get("customerID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	customerID, ok := customerIDValue.(string)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}

	booking, err := h.service.ActivateForCustomer(c.Request.Context(), bookingID, tenantID, customerID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, booking)
}

// CustomerCancel membatalkan booking dari sisi customer sesuai kebijakan tenant.
func (h *Handler) CustomerCancel(c *gin.Context) {
	bookingID := c.Param("id")
	tenantID := optionalTenantID(c)
	customerIDValue, exists := c.Get("customerID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	customerID, ok := customerIDValue.(string)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}

	var req struct {
		Reason string `json:"reason"`
	}
	_ = c.ShouldBindJSON(&req)

	booking, err := h.service.CancelForCustomer(c.Request.Context(), bookingID, tenantID, customerID, req.Reason)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, booking)
}

// CustomerReschedule memindah jadwal booking oleh customer sendiri.
func (h *Handler) CustomerReschedule(c *gin.Context) {
	bookingID := c.Param("id")
	tenantID := optionalTenantID(c)
	customerIDValue, exists := c.Get("customerID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	customerID, ok := customerIDValue.(string)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}

	var req struct {
		StartTime time.Time `json:"start_time" binding:"required"`
		EndTime   time.Time `json:"end_time" binding:"required"`
		Reason    string    `json:"reason"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Jadwal baru tidak valid"})
		return
	}

	booking, err := h.service.RescheduleForCustomer(c.Request.Context(), bookingID, tenantID, customerID, req.StartTime, req.EndTime, req.Reason)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, booking)
}

func (h *Handler) CustomerCompleteSession(c *gin.Context) {
	bookingID := c.Param("id")
	tenantID := optionalTenantID(c)
	customerIDValue, exists := c.Get("customerID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	customerID, ok := customerIDValue.(string)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}

	booking, err := h.service.CompleteForCustomer(c.Request.Context(), bookingID, tenantID, customerID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, booking)
}

func (h *Handler) GetPublicDetailByToken(c *gin.Context) {
	token := c.Param("id")
	if _, err := uuid.Parse(token); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "TOKEN AKSES TIDAK VALID"})
		return
	}

	booking, err := h.service.GetStatusByToken(c.Request.Context(), token)
	if err != nil || booking == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "RESERVASI TIDAK DITEMUKAN"})
		return
	}
	c.JSON(http.StatusOK, booking)
}

func (h *Handler) SyncSession(c *gin.Context) {
	bookingID := c.Param("id")
	tenantID := optionalTenantID(c)
	booking, err := h.service.SyncSessionState(c.Request.Context(), bookingID, tenantID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, booking)
}

func optionalTenantID(c *gin.Context) string {
	if tenantID, exists := c.Get("tenantID"); exists {
		if tenantIDStr, ok := tenantID.(string); ok {
			return tenantIDStr
		}
	}
	return ""
}

// UpdateStatus eksekusi transisi status (Check-out, Cancel, dll)
func (h *Handler) UpdateStatus(c *gin.Context) {
	id := c.Param("id")
	tenantID := c.MustGet("tenantID").(string)

	statusValue, exists := c.Get("bookingStatusRequest")
	if !exists {
		var req struct {
			Status string `json:"status" binding:"required"`
		}
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "STATUS TIDAK VALID"})
			return
		}
		statusValue = req.Status
	}

	status, _ := statusValue.(string)
	if status == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "STATUS TIDAK VALID"})
		return
	}

	err := h.service.UpdateStatus(c.Request.Context(), id, tenantID, status, h.adminActor(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL UPDATE STATUS"})
		return
	}

	// Audit + persist alasan khusus untuk pembatalan oleh admin.
	if status == "cancelled" {
		reason := c.GetString("bookingCancelReason")
		h.service.RecordAdminCancellation(c.Request.Context(), id, tenantID, reason, h.adminActor(c))
		if choice := c.GetString("bookingCancelRefund"); choice == "full" || choice == "forfeit" {
			h.service.ApplyCancelRefundChoice(c.Request.Context(), id, tenantID, choice == "full")
		}
	}

	c.JSON(http.StatusOK, gin.H{"message": "STATUS BERHASIL DIPERBARUI"})
}

// Reschedule memindahkan jam/tanggal booking yang belum berjalan.
func (h *Handler) Reschedule(c *gin.Context) {
	id := c.Param("id")
	tenantID := c.MustGet("tenantID").(string)

	var req struct {
		StartTime time.Time `json:"start_time" binding:"required"`
		EndTime   time.Time `json:"end_time" binding:"required"`
		Reason    string    `json:"reason"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JADWAL BARU TIDAK VALID"})
		return
	}

	if err := h.service.Reschedule(c.Request.Context(), id, tenantID, req.StartTime, req.EndTime, req.Reason, h.adminActor(c)); err != nil {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "JADWAL BERHASIL DIPINDAH"})
}

// UpdateNote menyimpan catatan internal admin pada booking.
func (h *Handler) UpdateNote(c *gin.Context) {
	id := c.Param("id")
	tenantID := c.MustGet("tenantID").(string)

	var req struct {
		Note string `json:"note"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "CATATAN TIDAK VALID"})
		return
	}

	if err := h.service.UpdateInternalNote(c.Request.Context(), id, tenantID, req.Note, h.adminActor(c)); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "CATATAN TERSIMPAN"})
}

func (h *Handler) Delete(c *gin.Context) {
	id := c.Param("id")
	tenantID := c.MustGet("tenantID").(string)
	var body struct {
		Reason string `json:"reason"`
	}
	_ = c.ShouldBindJSON(&body) // alasan opsional (tapi UI meminta)
	if err := h.service.Delete(c.Request.Context(), id, tenantID, strings.TrimSpace(body.Reason), h.adminActor(c)); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "BOOKING BERHASIL DIHAPUS"})
}

func (h *Handler) SettleCash(c *gin.Context) {
	id := c.Param("id")
	tenantID := c.MustGet("tenantID").(string)
	if err := h.service.SettleCash(c.Request.Context(), id, tenantID, h.adminActor(c)); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "PEMBAYARAN CASH BERHASIL DILUNASI"})
}

func (h *Handler) RecordDeposit(c *gin.Context) {
	id := c.Param("id")
	tenantID := c.MustGet("tenantID").(string)
	var req struct {
		Notes string `json:"notes"`
		// Amount: nominal DP yang benar-benar diterima (opsional). 0 = pakai
		// deposit_amount booking; selain itu DP booking di-override ke nilai ini.
		Amount float64 `json:"amount"`
	}
	_ = c.ShouldBindJSON(&req)
	if err := h.service.RecordDepositByAdmin(c.Request.Context(), id, tenantID, req.Notes, req.Amount, h.adminActor(c)); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "DP BERHASIL DICATAT"})
}

func (h *Handler) OverrideDeposit(c *gin.Context) {
	id := c.Param("id")
	tenantID := c.MustGet("tenantID").(string)
	var req struct {
		Reason string `json:"reason"`
	}
	_ = c.ShouldBindJSON(&req)
	if err := h.service.OverrideDepositRequirement(c.Request.Context(), id, tenantID, req.Reason, h.adminActor(c)); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "OVERRIDE DP BERHASIL DIAKTIFKAN"})
}

func (h *Handler) SendReceiptWhatsApp(c *gin.Context) {
	id := c.Param("id")
	tenantID := c.MustGet("tenantID").(string)
	result, err := h.service.SendReceiptWhatsApp(c.Request.Context(), id, tenantID)
	if err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, result)
}

// MarkRefunded POST /bookings/:id/refunded - tandai refund manual sudah dilakukan.
func (h *Handler) MarkRefunded(c *gin.Context) {
	var req struct {
		Note   string `json:"note"`
		Method string `json:"method"` // cash | transfer (default transfer)
	}
	_ = c.ShouldBindJSON(&req)
	if err := h.service.MarkRefunded(c.Request.Context(), c.Param("id"), c.MustGet("tenantID").(string), req.Note, req.Method, h.adminActor(c)); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "REFUND DITANDAI SELESAI"})
}

// POST /bookings/:id/items - tambah item ke rincian (paket/add-on/menu/biaya lain).
func (h *Handler) AddBookingItem(c *gin.Context) {
	var req AddBookingItemReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INPUT TIDAK VALID"})
		return
	}
	if err := h.service.AddBookingItem(c.Request.Context(), c.Param("id"), c.MustGet("tenantID").(string), req, h.adminActor(c)); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "ITEM DITAMBAHKAN"})
}

// DELETE /bookings/:id/items/:kind/:item_id - kurangi 1 unit (kind: option|order).
// PIN manajer bila tenant mengaktifkannya.
func (h *Handler) ReduceBookingItem(c *gin.Context) {
	if err := h.service.ReduceBookingItem(c.Request.Context(), c.Param("id"), c.MustGet("tenantID").(string),
		c.Param("kind"), c.Param("item_id"), h.adminActor(c)); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "ITEM DIKURANGI"})
}

// PUT /bookings/:id/package-swap/:item_id - ganti paket awal (PIN manajer bila aktif).
func (h *Handler) SwapBookingPackage(c *gin.Context) {
	var req struct {
		ItemID string `json:"item_id"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "PAKET BARU WAJIB DIPILIH"})
		return
	}
	if err := h.service.SwapBookingPackage(c.Request.Context(), c.Param("id"), c.MustGet("tenantID").(string),
		c.Param("item_id"), req.ItemID, h.adminActor(c)); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "PAKET DIGANTI"})
}

// PUT /bookings/:id/form-answers - admin mengubah jawaban pertanyaan booking.
func (h *Handler) UpdateFormAnswers(c *gin.Context) {
	var req struct {
		FormAnswers []bookingform.AnswerInput `json:"form_answers"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INPUT TIDAK VALID"})
		return
	}
	answers, err := h.service.UpdateFormAnswers(c.Request.Context(), c.Param("id"), c.MustGet("tenantID").(string), req.FormAnswers, h.adminActor(c))
	if err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"form_answers": answers})
}

// AttachLoyaltyReward POST /bookings/:id/loyalty-reward - pasang hadiah stempel.
func (h *Handler) AttachLoyaltyReward(c *gin.Context) {
	if err := h.service.SetLoyaltyReward(c.Request.Context(), c.MustGet("tenantID").(string), c.Param("id"), true, h.adminActor(c)); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "HADIAH DIPASANG"})
}

// DetachLoyaltyReward DELETE /bookings/:id/loyalty-reward - lepas hadiah stempel.
func (h *Handler) DetachLoyaltyReward(c *gin.Context) {
	if err := h.service.SetLoyaltyReward(c.Request.Context(), c.MustGet("tenantID").(string), c.Param("id"), false, h.adminActor(c)); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "HADIAH DILEPAS"})
}

// CustomerLoyaltyReward POST/DELETE /user/me/bookings/:id/loyalty-reward -
// customer pasang (POST) / lepas (DELETE) hadiah stempel di booking miliknya.
func (h *Handler) CustomerLoyaltyReward(c *gin.Context) {
	customerID, ok := c.Get("customerID")
	cid, isStr := customerID.(string)
	if !ok || !isStr {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	attach := c.Request.Method == http.MethodPost
	booking, err := h.service.SetLoyaltyRewardForCustomer(c.Request.Context(), c.Param("id"), optionalTenantID(c), cid, attach)
	if err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, booking)
}

// CustomerUpdateNote PUT /user/me/bookings/:id/note - customer mengubah pesan
// khusus untuk bisnis selama booking belum selesai/batal.
func (h *Handler) CustomerUpdateNote(c *gin.Context) {
	customerID, ok := c.Get("customerID")
	cid, ok2 := customerID.(string)
	if !ok || !ok2 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	var req struct {
		Note string `json:"note"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	note, err := h.service.UpdateCustomerNoteForCustomer(c.Request.Context(), c.Param("id"), optionalTenantID(c), cid, req.Note)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"customer_note": note})
}

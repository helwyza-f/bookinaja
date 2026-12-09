package billing

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler {
	return &Handler{svc: svc}
}

// GET /api/v1/billing/subscription-payment-options - SHIM kompatibilitas untuk
// app mobile versi lama. Langganan kini selalu via payment gateway (QRIS manual
// Bookinaja sudah dihapus), jadi manual_qris_enabled selalu false → app lama
// otomatis jatuh ke jalur gateway /billing/checkout yang masih ada.
func (h *Handler) SubscriptionPaymentOptions(c *gin.Context) {
	gatewayEnabled, gatewaySandbox := true, false
	if cfg, err := h.svc.SubscriptionGatewayConfig(c.Request.Context()); err == nil {
		gatewayEnabled, gatewaySandbox = cfg.GatewayEnabled, cfg.GatewayIsSandbox
	}
	c.JSON(http.StatusOK, gin.H{
		"manual_qris_enabled": false,
		"gateway_enabled":     gatewayEnabled,
		"gateway_is_sandbox":  gatewaySandbox,
	})
}

// POST /api/v1/billing/checkout (auth required)
func (h *Handler) Checkout(c *gin.Context) {
	tenantIDVal, ok := c.Get("tenantID")
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID missing"})
		return
	}
	tenantIDStr, ok := tenantIDVal.(string)
	if !ok || tenantIDStr == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}

	tenantSlugVal, _ := c.Get("tenantSlug")
	tenantSlug, _ := tenantSlugVal.(string)
	if tenantSlug == "" {
		tenantSlug = "tenant"
	}

	tenantID, err := uuid.Parse(tenantIDStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}

	var req CheckoutReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}

	res, err := h.svc.Checkout(c.Request.Context(), tenantID, tenantSlug, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// GET /api/v1/billing/subscription (auth required)
func (h *Handler) GetSubscription(c *gin.Context) {
	tenantIDVal, ok := c.Get("tenantID")
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID missing"})
		return
	}
	tenantIDStr, ok := tenantIDVal.(string)
	if !ok || tenantIDStr == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}

	tenantID, err := uuid.Parse(tenantIDStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}

	info, err := h.svc.GetSubscription(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, info)
}

// GET /api/v1/billing/plans (auth required) - katalog harga jual (override-aware)
// agar app owner menampilkan harga yang benar-benar akan ditagih.
func (h *Handler) ListPlans(c *gin.Context) {
	plans, err := h.svc.PlanCatalog(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"plans": plans})
}

// GET /api/v1/billing/orders?limit=20 (auth required)
func (h *Handler) ListOrders(c *gin.Context) {
	tenantIDVal, ok := c.Get("tenantID")
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID missing"})
		return
	}
	tenantIDStr, ok := tenantIDVal.(string)
	if !ok || tenantIDStr == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	tenantID, err := uuid.Parse(tenantIDStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}

	limit := 20
	if v := c.Query("limit"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil {
			limit = parsed
		}
	}

	orders, err := h.svc.ListOrders(c.Request.Context(), tenantID, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"orders": orders})
}

func tenantIDFrom(c *gin.Context) (uuid.UUID, bool) {
	v, _ := c.Get("tenantID")
	str, _ := v.(string)
	id, err := uuid.Parse(str)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return uuid.Nil, false
	}
	return id, true
}

// GET /api/v1/billing/orders/:orderId/status - polling layar bayar QRIS.
func (h *Handler) OrderStatus(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		return
	}
	status, err := h.svc.OrderStatus(c.Request.Context(), tenantID, c.Param("orderId"))
	if errors.Is(err, sql.ErrNoRows) {
		c.JSON(http.StatusNotFound, gin.H{"error": "order tidak ditemukan"})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"order_id": c.Param("orderId"), "status": status})
}

// POST /api/v1/billing/orders/:orderId/cancel - batalkan tagihan QRIS pending.
func (h *Handler) CancelOrder(c *gin.Context) {
	tenantID, ok := tenantIDFrom(c)
	if !ok {
		return
	}
	if err := h.svc.CancelPendingOrder(c.Request.Context(), tenantID, c.Param("orderId")); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// POST /api/v1/billing/bookings/checkout
func (h *Handler) BookingCheckout(c *gin.Context) {
	tenantSlugVal, _ := c.Get("tenantSlug")
	tenantSlug, _ := tenantSlugVal.(string)
	if tenantSlug == "" {
		tenantSlug = "tenant"
	}

	bookingID := c.Param("id")
	if bookingID == "" {
		var req BookingCheckoutReq
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
			return
		}
		bookingID = req.BookingID
	}

	bID, err := uuid.Parse(bookingID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "bookingID invalid"})
		return
	}

	var tenantID uuid.UUID
	if tenantIDVal, ok := c.Get("tenantID"); ok {
		tenantIDStr, ok := tenantIDVal.(string)
		if !ok || tenantIDStr == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
			return
		}
		tenantID, err = uuid.Parse(tenantIDStr)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
			return
		}
	} else {
		tenantID, err = h.svc.ResolveBookingTenantID(c.Request.Context(), bID)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID missing"})
			return
		}
	}

	mode := c.Query("mode")
	if mode == "" {
		mode = c.Query("type")
	}
	method := c.Query("method")
	if method == "" {
		var req BookingCheckoutReq
		_ = c.ShouldBindJSON(&req)
		if req.Method != "" {
			method = req.Method
		}
	}
	res, err := h.svc.CheckoutBookingPayment(c.Request.Context(), tenantID, tenantSlug, bID, mode, method)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) ListTenantPaymentMethods(c *gin.Context) {
	tenantIDVal, ok := c.Get("tenantID")
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID missing"})
		return
	}
	tenantID, err := uuid.Parse(tenantIDVal.(string))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	items, err := h.svc.ListTenantPaymentMethods(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) SubmitManualBookingPayment(c *gin.Context) {
	var req BookingPaymentManualSubmitReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}

	if req.BookingID == "" {
		req.BookingID = c.Param("id")
	}
	bookingID, err := uuid.Parse(req.BookingID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "bookingID invalid"})
		return
	}

	var tenantID uuid.UUID
	if tenantIDVal, ok := c.Get("tenantID"); ok {
		tenantID, err = uuid.Parse(tenantIDVal.(string))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
			return
		}
	} else {
		tenantID, err = h.svc.ResolveBookingTenantID(c.Request.Context(), bookingID)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID missing"})
			return
		}
	}

	var customerID *uuid.UUID
	if raw, exists := c.Get("customerID"); exists {
		if parsed, err := uuid.Parse(raw.(string)); err == nil {
			customerID = &parsed
		}
	}

	// Admin/staff hadir dengan userID di context (route tenant-admin ber-permission);
	// customer hanya membawa customerID. Pembayaran yang dicatat admin → instan.
	_, byAdmin := c.Get("userID")

	res, err := h.svc.SubmitManualBookingPayment(withStaffActor(c), tenantID, bookingID, customerID, req.Scope, req.Method, req.Note, req.ProofURL, byAdmin, req.Amount)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) VerifyManualBookingPayment(c *gin.Context) {
	tenantIDVal, ok := c.Get("tenantID")
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID missing"})
		return
	}
	tenantID, err := uuid.Parse(tenantIDVal.(string))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	attemptID, err := uuid.Parse(c.Param("attempt_id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "attemptID invalid"})
		return
	}
	var req BookingPaymentVerificationReq
	_ = c.ShouldBindJSON(&req)
	if err := h.svc.VerifyManualBookingPayment(withStaffActor(c), tenantID, attemptID, true, req.Notes); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Pembayaran manual diverifikasi"})
}

func (h *Handler) RejectManualBookingPayment(c *gin.Context) {
	tenantIDVal, ok := c.Get("tenantID")
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID missing"})
		return
	}
	tenantID, err := uuid.Parse(tenantIDVal.(string))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	attemptID, err := uuid.Parse(c.Param("attempt_id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "attemptID invalid"})
		return
	}
	var req BookingPaymentVerificationReq
	_ = c.ShouldBindJSON(&req)
	if err := h.svc.VerifyManualBookingPayment(withStaffActor(c), tenantID, attemptID, false, req.Notes); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Pembayaran manual ditolak"})
}

func (h *Handler) ListBookingPaymentAttempts(c *gin.Context) {
	tenantIDVal, ok := c.Get("tenantID")
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID missing"})
		return
	}
	tenantID, err := uuid.Parse(tenantIDVal.(string))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	bookingID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "bookingID invalid"})
		return
	}
	items, err := h.svc.ListBookingPaymentAttempts(c.Request.Context(), tenantID, bookingID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) ListTenantRevenueReport(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.ListTenantRevenueReport(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// TenantDashboardSummary mengembalikan ringkasan omzet & biaya (summary saja,
// tanpa baris detail) untuk beranda. Digating `dashboard.read` - terpisah dari
// modul Laporan lengkap (`reports.read`) sehingga staff bisa melihat beranda
// tanpa membuka Laporan.
func (h *Handler) TenantDashboardSummary(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	q := parseReportQuery(c)
	revenue, err := h.svc.ListTenantRevenueReport(c.Request.Context(), tenantID, q)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	// Staf terkunci ke satu kanal (q.Source dipaksa parseReportQuery) hanya
	// melihat omzet kanalnya; biaya = angka seluruh bisnis → tak dikirim.
	if lockedReportSource(c) != "" {
		c.JSON(http.StatusOK, gin.H{"revenue": revenue.Summary, "expenses": map[string]any{}})
		return
	}
	expenses, err := h.svc.ListTenantExpenseReport(c.Request.Context(), tenantID, q)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"revenue":  revenue.Summary,
		"expenses": expenses.Summary,
	})
}

func (h *Handler) ListTenantExpenseReport(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.ListTenantExpenseReport(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) ListTenantTransactionReport(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.ListTenantTransactionReport(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// ListTenantCashInReport - Uang masuk per tanggal bayar.
func (h *Handler) ListTenantCashInReport(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.ListTenantCashInReport(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) ListTenantCustomerReport(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.ListTenantCustomerReport(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) ListTenantLedgerEntries(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.ListTenantLedgerEntries(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) ListTenantMidtransNotifications(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.ListTenantMidtransNotifications(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func parseTenantIDFromContext(c *gin.Context) (uuid.UUID, bool) {
	tenantIDVal, ok := c.Get("tenantID")
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID missing"})
		return uuid.Nil, false
	}
	tenantID, err := uuid.Parse(tenantIDVal.(string))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return uuid.Nil, false
	}
	return tenantID, true
}

// reportChannelPerms membaca izin kanal laporan (sudah di-expand middleware:
// reports.finance / reports.read ⇒ keduanya). Owner = keduanya.
func reportChannelPerms(c *gin.Context) (booking, cashier, finance bool) {
	if c.GetString("userRole") == "owner" {
		return true, true, true
	}
	raw, _ := c.Get("permissions")
	perms, _ := raw.([]string)
	for _, p := range perms {
		switch p {
		case "reports.cashier":
			cashier = true
		case "reports.booking":
			booking = true
		case "reports.finance":
			finance = true
		}
	}
	return
}

// lockedReportSource: kanal yang DIPAKSA berdasarkan izin, untuk /reports/* dan
// ringkasan beranda. "" = bebas (owner, keduanya, atau tanpa izin kanal sama
// sekali - mis. hanya dashboard.read). "pos" = hanya reports.cashier;
// "booking" = hanya reports.booking.
func lockedReportSource(c *gin.Context) string {
	path := c.FullPath()
	if !strings.Contains(path, "/reports/") && !strings.Contains(path, "/dashboard/summary") {
		return ""
	}
	booking, cashier, _ := reportChannelPerms(c)
	switch {
	case cashier && !booking:
		return "pos"
	case booking && !cashier:
		return "booking"
	}
	return ""
}

func parseReportQuery(c *gin.Context) ReportQuery {
	q := parseReportQueryRaw(c)
	if locked := lockedReportSource(c); locked != "" {
		q.Source = locked
	}
	return q
}

func parseReportQueryRaw(c *gin.Context) ReportQuery {
	page, pageSize := parsePagination(c, 1, 50)
	return ReportQuery{
		Page:     page,
		PageSize: pageSize,
		From:     c.Query("from"),
		To:       c.Query("to"),
		Status:   c.Query("status"),
		Method:   c.Query("method"),
		Source:   c.Query("source"),
		Search:   c.Query("search"),
		PrevFrom: c.Query("prev_from"),
		PrevTo:   c.Query("prev_to"),
		Bucket:   c.Query("bucket"),
		Channel:  c.Query("channel"),
		Kasir:    c.Query("kasir"),
		Hour:     c.Query("hour"),
		Resource: c.Query("resource"),
		Category: c.Query("category"),
		Discount: c.Query("discount"),
		Promo:    c.Query("promo"),
		PromoID:  c.Query("promo_id"),
	}
}

func (h *Handler) GetTenantRevenueTimeseries(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.RevenueTimeseries(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) GetTenantPaymentBreakdown(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.PaymentBreakdown(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// reportJSON menjalankan fn lalu menulis hasilnya (500 bila error).
func (h *Handler) reportJSON(c *gin.Context, fn func(tenantID uuid.UUID, q ReportQuery) (any, error)) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := fn(tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// GetTenantProfitLoss - Laba-Rugi (omzet − diskon − HPP − biaya − susut) + tren 6 bulan.
func (h *Handler) GetTenantProfitLoss(c *gin.Context) {
	h.reportJSON(c, func(id uuid.UUID, q ReportQuery) (any, error) {
		return h.svc.ProfitLoss(c.Request.Context(), id, q)
	})
}

// GetTenantTransactionFilters - kasir & metode bayar yang dipakai pada periode.
func (h *Handler) GetTenantTransactionFilters(c *gin.Context) {
	h.reportJSON(c, func(id uuid.UUID, q ReportQuery) (any, error) {
		return h.svc.TransactionFilterOptions(c.Request.Context(), id, q)
	})
}

// GetTenantReceivablesByCustomer - piutang per pelanggan (posisi saat ini).
func (h *Handler) GetTenantReceivablesByCustomer(c *gin.Context) {
	h.reportJSON(c, func(id uuid.UUID, _ ReportQuery) (any, error) {
		return h.svc.ReceivablesByCustomer(c.Request.Context(), id)
	})
}

// GetTenantReceivablesForCustomer - nota belum lunas satu pelanggan
// (?customer_id=; kosong = tanpa pelanggan).
func (h *Handler) GetTenantReceivablesForCustomer(c *gin.Context) {
	h.reportJSON(c, func(id uuid.UUID, _ ReportQuery) (any, error) {
		return h.svc.ReceivablesForCustomer(c.Request.Context(), id, strings.TrimSpace(c.Query("customer_id")))
	})
}

// GetTenantCancellationInsight - alasan batal & pelanggan no-show.
func (h *Handler) GetTenantCancellationInsight(c *gin.Context) {
	h.reportJSON(c, func(id uuid.UUID, q ReportQuery) (any, error) {
		return h.svc.CancellationInsight(c.Request.Context(), id, q)
	})
}

// GetTenantDeletedByStaff - transaksi dihapus per staf penghapus.
func (h *Handler) GetTenantDeletedByStaff(c *gin.Context) {
	h.reportJSON(c, func(id uuid.UUID, q ReportQuery) (any, error) {
		return h.svc.DeletedByStaff(c.Request.Context(), id, q)
	})
}

// GetTenantPromoUsage - ringkasan pemakaian promo per kode (laporan diskon).
func (h *Handler) GetTenantPromoUsage(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.PromoUsage(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) GetTenantProductMix(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.ProductMix(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) GetTenantResourceMix(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.ResourceMix(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// GetTenantSalesInsight menggabungkan timeseries + payment-breakdown +
// product-mix dalam satu respons (dieksekusi paralel di service).
func (h *Handler) GetTenantSalesInsight(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.SalesInsight(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// GET /admin/reports/cancellations - nota batal/no-show/perlu-refund (Fase 3).
func (h *Handler) GetTenantCancellationReport(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.CancellationReport(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// GET /admin/reports/deleted - transaksi terhapus (soft-delete) untuk audit owner:
// siapa menghapus, alasan, kapan, & nilai. Rentang mem-filter kapan dihapus.
func (h *Handler) GetTenantDeletedTransactions(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.DeletedTransactionsReport(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// GET /admin/reports/utilization - okupansi resource (booking) & meja (POS).
func (h *Handler) GetTenantUtilization(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.Utilization(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// GET /admin/reports/aging - umur piutang (0-7/8-30/>30) seluruh tenant.
func (h *Handler) GetTenantAgingSummary(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.AgingSummary(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// GET /admin/reports/sales-breakdown - breakdown Ringkasan Penjualan per kanal,
// kasir, dan jam (drill-down Fase 2).
func (h *Handler) GetTenantSalesBreakdown(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.SalesBreakdown(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func parsePagination(c *gin.Context, defaultPage, defaultPageSize int) (int, int) {
	page := defaultPage
	pageSize := defaultPageSize
	if v := c.Query("page"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil {
			page = parsed
		}
	}
	if v := c.Query("page_size"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil {
			pageSize = parsed
		}
	}
	if v := c.Query("limit"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil {
			pageSize = parsed
		}
	}
	return page, pageSize
}

// GET /admin/reports/booking-insight - ringkasan booking, okupansi %, heatmap.
func (h *Handler) GetTenantBookingInsight(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	res, err := h.svc.BookingInsight(c.Request.Context(), tenantID, parseReportQuery(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// withStaffActor: context request + staf (userID) untuk riwayat booking.
func withStaffActor(c *gin.Context) context.Context {
	ctx := c.Request.Context()
	switch v, _ := c.Get("userID"); id := v.(type) {
	case uuid.UUID:
		return WithActorUser(ctx, id)
	case string:
		if parsed, err := uuid.Parse(id); err == nil {
			return WithActorUser(ctx, parsed)
		}
	}
	return ctx
}

package sales

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) *Handler {
	return &Handler{service: service}
}

// CustomerCreateDineInOrder membuat order self-order dine-in dari aplikasi customer:
// wajib login (customerID dari sesi), item F&B terikat meja. Server memvalidasi
// meja milik tenant & app_mode sebelum membuat order.
func (h *Handler) CustomerCreateDineInOrder(c *gin.Context) {
	customerID, ok := customerIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Silakan login dulu untuk memesan"})
		return
	}
	var req CreateDineInOrderInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Input pesanan tidak valid: " + err.Error()})
		return
	}
	tenantID, err := uuid.Parse(strings.TrimSpace(req.TenantID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	// table_id opsional: kosong = takeaway/bawa pulang (order dine-in tanpa meja).
	tableID, err := h.service.selfOrderTable(reqCtx(c), tenantID, req.TableID, req.TableToken)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	order, err := h.service.CreateDineInOrder(reqCtx(c), tenantID, customerID, tableID, req.Items, req.Notes)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, order)
}

// PublicCreateGuestDineInOrder membuat self-order dine-in TANPA login/OTP dari
// halaman publik (scan QR meja). Menyiapkan customer 'provisioned' dari
// nama+nomor WA, lalu mengembalikan akses ke pesanan yang baru dibuat.
func (h *Handler) PublicCreateGuestDineInOrder(c *gin.Context) {
	var req CreateGuestDineInOrderInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Input pesanan tidak valid: " + err.Error()})
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Nama wajib diisi"})
		return
	}
	tenantID, err := uuid.Parse(strings.TrimSpace(req.TenantID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	tableID, err := h.service.selfOrderTable(reqCtx(c), tenantID, req.TableID, req.TableToken)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	order, token, err := h.service.CreateGuestDineInOrder(reqCtx(c), tenantID, req.Name, req.Phone, tableID, req.Items, req.Notes)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.Header("Cache-Control", "private, no-store")
	c.JSON(http.StatusCreated, gin.H{"order": gin.H{"id": order.ID}, "guest_order_token": token})
}

func tenantIDFromContext(c *gin.Context) (uuid.UUID, bool) {
	raw, ok := c.Get("tenantID")
	if !ok {
		return uuid.Nil, false
	}
	tenantID, err := uuid.Parse(strings.TrimSpace(raw.(string)))
	if err != nil {
		return uuid.Nil, false
	}
	return tenantID, true
}

func optionalTenantID(c *gin.Context) *uuid.UUID {
	raw, ok := c.Get("tenantID")
	if !ok || raw == nil {
		return nil
	}
	tenantID, err := uuid.Parse(strings.TrimSpace(raw.(string)))
	if err != nil {
		return nil
	}
	return &tenantID
}

func userIDFromContext(c *gin.Context) *uuid.UUID {
	raw, ok := c.Get("userID")
	if !ok || raw == nil {
		return nil
	}
	parsed, err := uuid.Parse(strings.TrimSpace(raw.(string)))
	if err != nil {
		return nil
	}
	return &parsed
}

// pushActorFromContext mengembalikan id pemilik device-token untuk pelaku
// request - SAMA dengan pemetaan di push.ownerFromContext (account → accountID,
// admin/staff → userID). Dipakai agar notifikasi "pesanan baru" TIDAK dikirim
// balik ke perangkat kasir yang membuatnya. Tak bisa pakai created_by_user_id
// karena untuk sesi account-first, token terdaftar atas accountID (bukan userID).
func pushActorFromContext(c *gin.Context) string {
	if c.GetString("authType") == "account" {
		return strings.TrimSpace(c.GetString("accountID"))
	}
	return strings.TrimSpace(c.GetString("userID"))
}

func customerIDFromContext(c *gin.Context) (uuid.UUID, bool) {
	raw, ok := c.Get("customerID")
	if !ok || raw == nil {
		return uuid.Nil, false
	}
	parsed, err := uuid.Parse(strings.TrimSpace(raw.(string)))
	if err != nil {
		return uuid.Nil, false
	}
	return parsed, true
}

// CreateMenuOrder membuat order kasir Menu standalone (F&B tanpa booking).
func (h *Handler) CreateMenuOrder(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}

	var req CreateMenuOrderInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}

	order, err := h.service.CreateMenuOrder(reqCtx(c), tenantID, userIDFromContext(c), pushActorFromContext(c), req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, order)
}

// PreviewPricing - POST /public/pricing/preview {tenant_id, subtotal}. Mengembalikan
// harga efektif setelah aturan harga fleksibel (untuk keranjang kasir/self-order).
func (h *Handler) PreviewPricing(c *gin.Context) {
	var req struct {
		TenantID string  `json:"tenant_id" binding:"required"`
		Subtotal float64 `json:"subtotal"`
		// Total tambahan opsi menu di subtotal (dikecualikan dari aturan harga).
		OptionExtra float64 `json:"option_extra"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	tID, err := uuid.Parse(req.TenantID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id invalid"})
		return
	}
	c.JSON(http.StatusOK, h.service.PreviewPricing(reqCtx(c), tID, req.Subtotal, req.OptionExtra))
}

// PreviewPricingForStaff - POST /sales-orders/pricing-preview {subtotal}. Tenant
// dari konteks (kasir login). Untuk menampilkan harga efektif di keranjang kasir.
func (h *Handler) PreviewPricingForStaff(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	var req struct {
		Subtotal float64 `json:"subtotal"`
		// Total tambahan opsi menu di subtotal (dikecualikan dari aturan harga).
		OptionExtra float64 `json:"option_extra"`
		// Promo keranjang (opsional) - dicek tanpa membuat order.
		PromoCode  string `json:"promo_code"`
		UseReward  bool   `json:"use_reward"`
		Points     int64  `json:"points"`
		CustomerID string `json:"customer_id"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	var customerID *uuid.UUID
	if id, err := uuid.Parse(strings.TrimSpace(req.CustomerID)); err == nil {
		customerID = &id
	}
	c.JSON(http.StatusOK, h.service.PreviewCart(reqCtx(c), tenantID, req.Subtotal, req.OptionExtra,
		CartDiscountRequest{PromoCode: req.PromoCode, UseReward: req.UseReward, Points: req.Points}, customerID))
}

func (h *Handler) ExchangeAccessToken(c *gin.Context) {
	var req struct {
		Code string `json:"code" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "KODE AKSES TIDAK VALID"})
		return
	}

	order, cust, sessionToken, err := h.service.ExchangeAccessToken(reqCtx(c), req.Code)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": err.Error()})
		return
	}

	c.Header("Cache-Control", "private, no-store")
	if cust == nil {
		c.JSON(http.StatusOK, gin.H{"order_id": order.ID, "guest_order_token": sessionToken})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"message":        "AKSES ORDER BERHASIL DITUKAR",
		"order_id":       order.ID,
		"tenant_id":      order.TenantID,
		"redirect_url":   "/user/me/orders/" + order.ID.String() + "/payment",
		"customer_token": sessionToken,
		"customer":       cust,
	})
}

func (h *Handler) GetByID(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	order, err := h.service.GetByIDForStaff(reqCtx(c), tenantID, orderID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "sales order not found"})
		return
	}
	c.JSON(http.StatusOK, order)
}

func (h *Handler) GetMyDetail(c *gin.Context) {
	customerID, ok := customerIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "customer invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	order, err := h.service.GetByIDForCustomer(reqCtx(c), optionalTenantID(c), orderID, customerID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "sales order not found"})
		return
	}
	if c.GetString("authType") == "guest_order" {
		order.AccessToken = uuid.Nil
		order.CustomerID = nil
	}
	c.JSON(http.StatusOK, order)
}

// CustomerCancelDineInOrder membatalkan self-order milik customer sendiri -
// hanya selama penyiapan masih "placed" & belum terbayar (guard di service).
func (h *Handler) CustomerCancelDineInOrder(c *gin.Context) {
	customerID, ok := customerIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "customer invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	if err := h.service.CancelForCustomer(reqCtx(c), optionalTenantID(c), orderID, customerID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "cancelled"})
}

// CustomerWithdrawManualPayment membatalkan pengajuan pembayaran manual milik
// customer sendiri (selama masih menunggu verifikasi tenant).
func (h *Handler) CustomerWithdrawManualPayment(c *gin.Context) {
	customerID, ok := customerIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "customer invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	if err := h.service.WithdrawCustomerManualPayment(reqCtx(c), optionalTenantID(c), orderID, customerID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "withdrawn"})
}

func (h *Handler) List(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	limit := 20
	if v := c.Query("limit"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil {
			limit = parsed
		}
	}
	var kinds []string
	if raw := strings.TrimSpace(c.Query("kind")); raw != "" {
		allowed := map[string]bool{"menu": true, "booking": true, "public": true}
		for _, k := range strings.Split(raw, ",") {
			if k = strings.TrimSpace(k); allowed[k] {
				kinds = append(kinds, k)
			}
		}
	}
	// Mode Riwayat (?range=today|week|month|all): transaksi final per rentang,
	// halaman offset + ringkasan total seluruh rentang.
	if rng := strings.TrimSpace(c.Query("range")); rng != "" {
		offset, _ := strconv.Atoi(c.Query("offset"))
		page, err := h.service.ListHistory(reqCtx(c), tenantID, kinds, rng, c.Query("search"), limit, offset)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusOK, page)
		return
	}
	items, err := h.service.ListByTenant(reqCtx(c), tenantID, limit, c.Query("status"), c.Query("search"), kinds)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) ListPaymentMethods(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	items, err := h.service.ListPaymentMethods(reqCtx(c), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) ListOpen(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	limit := 20
	if v := c.Query("limit"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil {
			limit = parsed
		}
	}
	items, err := h.service.ListOpenByTenant(reqCtx(c), tenantID, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) ActionFeed(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	limit := 40
	if v := c.Query("limit"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil {
			limit = parsed
		}
	}
	windowMinutes := 240
	if v := c.Query("window_minutes"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil {
			windowMinutes = parsed
		}
	}
	posOnly := strings.EqualFold(strings.TrimSpace(c.Query("pos_only")), "1") ||
		strings.EqualFold(strings.TrimSpace(c.Query("pos_only")), "true")
	var (
		items []POSActionFeedItem
		err   error
	)
	if posOnly {
		items, err = h.service.ListPOSActionFeedPosOnly(reqCtx(c), tenantID, limit, c.Query("search"))
	} else {
		items, err = h.service.ListPOSActionFeed(reqCtx(c), tenantID, limit, windowMinutes, c.Query("search"))
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) AddItem(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	var req AddItemInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	item, err := h.service.AddItem(reqCtx(c), tenantID, orderID, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, item)
}

func (h *Handler) UpdateItem(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	itemID, err := uuid.Parse(c.Param("item_id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order item id invalid"})
		return
	}
	var req UpdateItemInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	if err := h.service.UpdateItem(reqCtx(c), tenantID, orderID, itemID, req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "sales order item updated"})
}

func (h *Handler) DeleteItem(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	itemID, err := uuid.Parse(c.Param("item_id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order item id invalid"})
		return
	}
	if err := h.service.DeleteItem(reqCtx(c), tenantID, orderID, itemID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "sales order item deleted"})
}

func (h *Handler) Checkout(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	var req CheckoutInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	if err := h.service.Checkout(reqCtx(c), tenantID, orderID, req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "sales order checked out"})
}

func (h *Handler) SettleCash(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	var req CashSettleInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	if err := h.service.SettleCash(reqCtx(c), tenantID, orderID, req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "sales order settled"})
}

func (h *Handler) CheckoutPayment(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	var req PaymentCheckoutInput
	_ = c.ShouldBindJSON(&req)
	res, err := h.service.CheckoutPayment(reqCtx(c), tenantID, orderID, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) CustomerCheckoutPayment(c *gin.Context) {
	customerID, ok := customerIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "customer invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	order, err := h.service.GetByIDForCustomer(reqCtx(c), optionalTenantID(c), orderID, customerID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "sales order not found"})
		return
	}
	var req PaymentCheckoutInput
	_ = c.ShouldBindJSON(&req)
	req.guestOrder = c.GetString("authType") == "guest_order"
	res, err := h.service.CheckoutPayment(reqCtx(c), order.TenantID, orderID, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) SubmitManualPayment(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	var req ManualPaymentInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	// Dicatat oleh staff kasir → settle seketika, tak menunggu verifikasi.
	req.AutoVerify = true
	res, err := h.service.SubmitManualPayment(reqCtx(c), tenantID, orderID, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) CustomerSubmitManualPayment(c *gin.Context) {
	customerID, ok := customerIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "customer invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	order, err := h.service.GetByIDForCustomer(reqCtx(c), optionalTenantID(c), orderID, customerID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "sales order not found"})
		return
	}
	var req ManualPaymentInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	// Diajukan customer → wajib lewat verifikasi admin.
	req.AutoVerify = false
	res, err := h.service.SubmitManualPayment(reqCtx(c), order.TenantID, orderID, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) VerifyManualPayment(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	attemptID, err := uuid.Parse(c.Param("attempt_id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "attempt id invalid"})
		return
	}
	var req PaymentVerificationInput
	_ = c.ShouldBindJSON(&req)
	if err := h.service.VerifyManualPayment(reqCtx(c), tenantID, attemptID, true, req.Notes); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Pembayaran manual diverifikasi"})
}

func (h *Handler) RejectManualPayment(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	attemptID, err := uuid.Parse(c.Param("attempt_id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "attempt id invalid"})
		return
	}
	var req PaymentVerificationInput
	_ = c.ShouldBindJSON(&req)
	if err := h.service.VerifyManualPayment(reqCtx(c), tenantID, attemptID, false, req.Notes); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Pembayaran manual ditolak"})
}

func (h *Handler) Close(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	if err := h.service.Close(reqCtx(c), tenantID, orderID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "sales order closed"})
}

func (h *Handler) Cancel(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	if err := h.service.Cancel(reqCtx(c), tenantID, orderID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "sales order cancelled"})
}

// POST /sales-orders/:id/refund - catat uang dikembalikan ke pelanggan
// (tunai/transfer manual), opsional sekaligus batalkan pesanan.
func (h *Handler) Refund(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	var req struct {
		Amount float64 `json:"amount"`
		Method string  `json:"method"`
		Reason string  `json:"reason"`
		Cancel bool    `json:"cancel"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	if err := h.service.Refund(reqCtx(c), tenantID, orderID, RefundInput{
		Amount: req.Amount, Method: req.Method, Reason: req.Reason, Cancel: req.Cancel,
		Actor: userIDFromContext(c),
	}); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "refund dicatat"})
}

// POST /sales-orders/:id/apply-promo - terapkan kode promo pada order kasir.
func (h *Handler) ApplyPromo(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	var req struct {
		Code string `json:"code"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	order, err := h.service.ApplyPromo(reqCtx(c), tenantID, orderID, req.Code)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, order)
}

// DELETE /sales-orders/:id/promo - lepas promo dari order kasir.
func (h *Handler) RemovePromo(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	order, err := h.service.RemovePromo(reqCtx(c), tenantID, orderID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, order)
}

// POST /sales-orders/:id/apply-reward - tebus reward membership pada order kasir.
func (h *Handler) ApplyReward(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	order, err := h.service.ApplyReward(reqCtx(c), tenantID, orderID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, order)
}

// DELETE /sales-orders/:id/reward - lepas reward dari order kasir.
func (h *Handler) RemoveReward(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	order, err := h.service.RemoveReward(reqCtx(c), tenantID, orderID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, order)
}

// POST /sales-orders/:id/apply-points - tukar poin loyalti jadi diskon di kasir.
func (h *Handler) ApplyPoints(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	var req struct {
		Points int64 `json:"points"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	order, err := h.service.ApplyPoints(reqCtx(c), tenantID, orderID, req.Points)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, order)
}

// DELETE /sales-orders/:id/points - lepas tukar poin dari order kasir.
func (h *Handler) RemovePoints(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	order, err := h.service.RemovePoints(reqCtx(c), tenantID, orderID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, order)
}

// DELETE /sales-orders/:id - soft-delete order (hapus dari laporan/daftar).
// Butuh permission orders.delete (owner-only default).
func (h *Handler) SoftDelete(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	var body struct {
		Reason string `json:"reason"`
	}
	_ = c.ShouldBindJSON(&body)
	deletedBy := strings.TrimSpace(c.GetString("userID"))
	if deletedBy == "" {
		deletedBy = "admin"
	}
	if err := h.service.SoftDelete(reqCtx(c), tenantID, orderID, strings.TrimSpace(body.Reason), deletedBy); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "sales order deleted"})
}

// SetFulfillment menggeser progres penyiapan self-order (placed/preparing/ready).
func (h *Handler) SetFulfillment(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "sales order id invalid"})
		return
	}
	var req struct {
		Status string `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "input tidak valid"})
		return
	}
	order, err := h.service.SetFulfillmentStatus(reqCtx(c), tenantID, orderID, strings.TrimSpace(req.Status))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, order)
}

// CancelNeedsManagerPin dipakai gerbang PIN Manajer (aksi order_cancel). Draft
// kasir yang baru dibuat & belum dibayar dibatalkan otomatis oleh klien saat
// keranjang berubah - itu tak perlu PIN. PIN wajib bila order sudah ada
// pembayaran ATAU sudah "hidup" > 30 menit (open bill yang sudah jalan).
// ItemEditNeedsManagerPin: ubah/hapus item bon terbuka butuh PIN (aksi
// order_cancel) bila sudah ada pembayaran atau pesanan sudah diproses dapur -
// cegah item dihapus setelah pelanggan bayar. Bon belum dibayar bebas diedit.
func (h *Handler) ItemEditNeedsManagerPin(c *gin.Context) bool {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		return true
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return true
	}
	order, err := h.service.repo.GetByID(reqCtx(c), tenantID, orderID)
	if err != nil || order == nil {
		return false
	}
	switch order.FulfillmentStatus {
	case "preparing", "ready", "served":
		return true
	}
	return order.PaidAmount > 0
}

func (h *Handler) CancelNeedsManagerPin(c *gin.Context) bool {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		return true
	}
	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return true
	}
	order, err := h.service.repo.GetByID(reqCtx(c), tenantID, orderID)
	if err != nil || order == nil {
		return false // biar handler yang membalas "not found"
	}
	if order.Status == "cancelled" {
		return false
	}
	return order.PaidAmount > 0 || time.Since(order.CreatedAt) > 30*time.Minute
}

package loyalty

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) *Handler { return &Handler{service: service} }

func tenantUUIDFromContext(c *gin.Context) (uuid.UUID, bool) {
	raw, exists := c.Get("tenantID")
	if !exists {
		return uuid.Nil, false
	}
	switch v := raw.(type) {
	case uuid.UUID:
		return v, true
	case string:
		id, err := uuid.Parse(strings.TrimSpace(v))
		if err != nil {
			return uuid.Nil, false
		}
		return id, true
	default:
		return uuid.Nil, false
	}
}

func customerUUIDFromContext(c *gin.Context) (uuid.UUID, bool) {
	raw, ok := c.Get("customerID")
	if !ok {
		return uuid.Nil, false
	}
	s, ok := raw.(string)
	if !ok {
		return uuid.Nil, false
	}
	id, err := uuid.Parse(strings.TrimSpace(s))
	if err != nil {
		return uuid.Nil, false
	}
	return id, true
}

// GET /admin/loyalty/program
func (h *Handler) GetProgram(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	p, err := h.service.GetProgram(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil program"})
		return
	}
	c.JSON(http.StatusOK, p)
}

// PUT /admin/loyalty/program
func (h *Handler) UpsertProgram(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	var req UpsertProgramReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	p, err := h.service.UpsertProgram(c.Request.Context(), tenantID, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, p)
}

// GET /admin/loyalty/dashboard - program + metrik + aktivitas terbaru.
func (h *Handler) Dashboard(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	res, err := h.service.Dashboard(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil dashboard"})
		return
	}
	c.JSON(http.StatusOK, res)
}

// GET /admin/loyalty/cards
func (h *Handler) ListCards(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	limit, _ := strconv.Atoi(c.Query("limit"))
	offset, _ := strconv.Atoi(c.Query("offset"))
	rows, err := h.service.ListCards(c.Request.Context(), tenantID, limit, offset)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil kartu"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

// GET /admin/loyalty/cards/:id/ledger
func (h *Handler) CardLedger(c *gin.Context) {
	if _, ok := tenantUUIDFromContext(c); !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	cardID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id kartu tidak valid"})
		return
	}
	limit, _ := strconv.Atoi(c.Query("limit"))
	items, err := h.service.LedgerForCard(c.Request.Context(), cardID, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil riwayat"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// GET /admin/loyalty/card?token= - pratinjau kartu kasir (read-only).
func (h *Handler) LookupCard(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	token := strings.TrimSpace(c.Query("token"))
	if token == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "token wajib"})
		return
	}
	res, err := h.service.LookupByToken(c.Request.Context(), tenantID, token)
	if err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, ErrCardNotFound) {
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// GET /admin/loyalty/points?customer_id= - saldo poin pelanggan utk tukar di kasir.
func (h *Handler) PointsBalance(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	customerID, err := uuid.Parse(strings.TrimSpace(c.Query("customer_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "customer_id tidak valid"})
		return
	}
	info, err := h.service.PointsBalance(c.Request.Context(), tenantID, customerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil saldo poin"})
		return
	}
	c.JSON(http.StatusOK, info)
}

// GET /admin/loyalty/customer?customer_id= - kartu pelanggan (detail pelanggan
// admin). {card:null} bila tak ada program aktif. counter = stempel mentah.
func (h *Handler) CustomerCard(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	cid, err := uuid.Parse(strings.TrimSpace(c.Query("customer_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "customer_id tidak valid"})
		return
	}
	v, counter, err := h.service.CustomerCard(c.Request.Context(), tenantID, cid)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil kartu"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"card": v, "counter": counter})
}

// GET /admin/loyalty/customer/history?customer_id= - riwayat stempel (ledger).
func (h *Handler) CustomerHistory(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	cid, err := uuid.Parse(strings.TrimSpace(c.Query("customer_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "customer_id tidak valid"})
		return
	}
	limit, _ := strconv.Atoi(c.Query("limit"))
	items, err := h.service.CustomerHistory(c.Request.Context(), tenantID, cid, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil riwayat"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// POST /admin/loyalty/cards/set - {customer_id, count}: atur jumlah stempel.
func (h *Handler) SetStamps(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	var req struct {
		CustomerID string `json:"customer_id"`
		Count      int    `json:"count"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	cid, err := uuid.Parse(strings.TrimSpace(req.CustomerID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "customer_id tidak valid"})
		return
	}
	v, err := h.service.SetStamps(c.Request.Context(), tenantID, cid, req.Count, c.GetString("userID"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"card": v, "counter": req.Count})
}

// POST /admin/loyalty/scan
func (h *Handler) Scan(c *gin.Context) {
	tenantID, ok := tenantUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tenant tidak valid"})
		return
	}
	var req struct {
		CardToken string `json:"card_token"`
		Action    string `json:"action"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.CardToken) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	res, err := h.service.Scan(c.Request.Context(), tenantID, strings.TrimSpace(req.CardToken), req.Action, c.GetString("userID"))
	if err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, ErrCardNotFound) {
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// GET /user/me/loyalty/cards - kartu loyalti pelanggan lintas tenant.
func (h *Handler) MyCards(c *gin.Context) {
	customerID, ok := customerUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	rows, err := h.service.MyCards(c.Request.Context(), customerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil kartu"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

// GET /user/me/loyalty/card?tenant_id= - satu kartu pelanggan di tenant tsb.
// Membuat kartu bila belum ada (lazy) selama tenant punya program aktif.
func (h *Handler) MyCardAtTenant(c *gin.Context) {
	customerID, ok := customerUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	tenantID, err := uuid.Parse(strings.TrimSpace(c.Query("tenant_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	view, err := h.service.CardViewForCustomer(c.Request.Context(), tenantID, customerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil kartu"})
		return
	}
	if view == nil {
		c.JSON(http.StatusOK, nil)
		return
	}
	c.JSON(http.StatusOK, view)
}

// GET /user/me/loyalty/ledger?tenant_id= - riwayat poin/stempel pelanggan di
// tenant tsb (earn, tukar, pembatalan). Untuk layar detail kartu customer.
func (h *Handler) MyLedger(c *gin.Context) {
	customerID, ok := customerUUIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	tenantID, err := uuid.Parse(strings.TrimSpace(c.Query("tenant_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	limit, _ := strconv.Atoi(c.Query("limit"))
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	items, err := h.service.MyLedger(c.Request.Context(), tenantID, customerID, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil riwayat"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// PublicHint GET /public/loyalty-hint?tenant_id=&phone= - penanda ringan utk
// form booking tamu: apakah nomor ini punya hadiah/poin di tenant tsb. Sengaja
// TANPA nilai/jumlah (siapa pun bisa mengetik nomor orang); detail setelah login.
func (h *Handler) PublicHint(c *gin.Context) {
	tenantID, err := uuid.Parse(strings.TrimSpace(c.Query("tenant_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	customerID, ok := h.service.repo.customerIDByPhone(c.Request.Context(), c.Query("phone"))
	if !ok {
		c.JSON(http.StatusOK, gin.H{"has_reward": false, "has_points": false})
		return
	}
	view, err := h.service.CardViewForCustomer(c.Request.Context(), tenantID, customerID)
	if err != nil || view == nil {
		c.JSON(http.StatusOK, gin.H{"has_reward": false, "has_points": false})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"has_reward": view.RewardReady,
		"has_points": view.Kind == "points" && view.PointsBalance > 0,
	})
}

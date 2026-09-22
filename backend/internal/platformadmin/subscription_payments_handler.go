package platformadmin

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/subsettings"
)

// GET /platform/subscription-payments?status=
func (h *Handler) ListSubscriptionPayments(c *gin.Context) {
	items, err := h.repo.ListSubscriptionPayments(c.Request.Context(), c.Query("status"))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// PATCH /platform/subscription-payments/:orderID  { action: approve|reject, note }
func (h *Handler) ReviewSubscriptionPayment(c *gin.Context) {
	orderID := c.Param("orderID")
	var req struct {
		Action string `json:"action"`
		Note   string `json:"note"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	if req.Action != "approve" && req.Action != "reject" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "action harus approve atau reject"})
		return
	}
	if req.Action == "reject" && strings.TrimSpace(req.Note) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "alasan penolakan wajib diisi"})
		return
	}
	var tenantID uuid.UUID
	if err := h.repo.db.GetContext(c.Request.Context(), &tenantID,
		`SELECT tenant_id FROM billing_orders WHERE order_id=$1 AND payment_method='manual_qris'`, orderID); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "order langganan tidak ditemukan"})
		return
	}
	if err := h.repo.ReviewSubscriptionPayment(c.Request.Context(), orderID, req.Action == "approve", reconciliationActor(c.GetString("userID")), req.Note); err != nil {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
		return
	}
	h.emitSubscriptionPayment(tenantID, orderID, req.Action)
	c.JSON(http.StatusOK, gin.H{"message": "tagihan langganan diperbarui"})
}

// GET /platform/subscription-payment-config
func (h *Handler) GetSubscriptionPaymentConfig(c *gin.Context) {
	cfg, err := h.repo.GetSubscriptionPaymentConfig(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, cfg)
}

// PUT /platform/subscription-payment-config
func (h *Handler) UpdateSubscriptionPaymentConfig(c *gin.Context) {
	var cfg subsettings.Config
	if err := c.ShouldBindJSON(&cfg); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	saved, err := h.repo.UpdateSubscriptionPaymentConfig(c.Request.Context(), cfg)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, saved)
}

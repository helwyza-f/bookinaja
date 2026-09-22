package billing

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func tenantCtx(c *gin.Context) (uuid.UUID, string, bool) {
	v, ok := c.Get("tenantID")
	if !ok {
		return uuid.Nil, "", false
	}
	s, _ := v.(string)
	id, err := uuid.Parse(s)
	if err != nil {
		return uuid.Nil, "", false
	}
	slug, _ := c.Get("tenantSlug")
	slugStr, _ := slug.(string)
	if slugStr == "" {
		slugStr = "tenant"
	}
	return id, slugStr, true
}

// GET /billing/subscription-payment-options
func (h *Handler) SubscriptionPaymentOptions(c *gin.Context) {
	opts, err := h.svc.SubscriptionPaymentOptions(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, opts)
}

// POST /billing/checkout/manual  { plan, interval }
func (h *Handler) StartManualSubscription(c *gin.Context) {
	tenantID, slug, ok := tenantCtx(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	var req struct {
		Plan     string `json:"plan"`
		Interval string `json:"interval"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	res, err := h.svc.StartManualSubscription(c.Request.Context(), tenantID, slug, req.Plan, req.Interval)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

// POST /billing/subscription/:orderID/proof  { proof_url, note }
func (h *Handler) SubmitManualSubscriptionProof(c *gin.Context) {
	tenantID, _, ok := tenantCtx(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	orderID := c.Param("orderID")
	var req struct {
		ProofURL string `json:"proof_url"`
		Note     string `json:"note"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	if err := h.svc.SubmitManualSubscriptionProof(c.Request.Context(), tenantID, orderID, req.ProofURL, req.Note); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "bukti pembayaran langganan terkirim, menunggu verifikasi"})
}

// POST /billing/subscription/:orderID/cancel
func (h *Handler) CancelManualSubscriptionOrder(c *gin.Context) {
	tenantID, _, ok := tenantCtx(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	if err := h.svc.CancelManualSubscriptionOrder(c.Request.Context(), tenantID, c.Param("orderID")); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "pengajuan pembayaran dibatalkan"})
}

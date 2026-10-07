package platformadmin

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/helwiza/backend/internal/platform/subsettings"
)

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

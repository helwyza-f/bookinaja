package midtrans

import (
	"crypto/subtle"
	"errors"
	"log"
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler {
	return &Handler{svc: svc}
}

func (h *Handler) Webhook(c *gin.Context) {
	var payload map[string]any
	if err := c.ShouldBindJSON(&payload); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}

	if err := h.svc.HandleNotification(c.Request.Context(), payload); err != nil {
		if errors.Is(err, ErrUnknownOrder) {
			log.Printf("[MIDTRANS WEBHOOK] ignored unknown order_id=%v", payload["order_id"])
			c.JSON(http.StatusOK, gin.H{"ok": true, "ignored": true})
			return
		}
		log.Printf("[MIDTRANS WEBHOOK] failed order_id=%v transaction_status=%v error=%v", payload["order_id"], payload["transaction_status"], err)
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// XenditWebhook POST /api/webhooks/xendit — callback invoice & QR (langganan).
func (h *Handler) XenditWebhook(c *gin.Context) {
	expected := strings.TrimSpace(os.Getenv("XENDIT_CALLBACK_TOKEN"))
	if expected == "" {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "xendit callback token belum dikonfigurasi"})
		return
	}
	if subtle.ConstantTimeCompare([]byte(strings.TrimSpace(c.GetHeader("x-callback-token"))), []byte(expected)) != 1 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid callback token"})
		return
	}
	var payload map[string]any
	if err := c.ShouldBindJSON(&payload); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	if err := h.svc.HandleXenditNotification(c.Request.Context(), payload); err != nil {
		log.Printf("[XENDIT WEBHOOK] failed event=%v error=%v", payload["event"], err)
		// 200 utk order tak dikenal agar Xendit tak retry tanpa henti.
		c.JSON(http.StatusOK, gin.H{"ok": false, "error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

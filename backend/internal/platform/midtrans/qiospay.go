package midtrans

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/helwiza/backend/internal/platform/qiospay"
)

// HandleQiosPayNotification memetakan callback QiosPay (Bookinaja Pay) ke
// pipeline settlement bersama. Signature sudah diverifikasi di handler; status
// lunas dicek ulang ke API QiosPay agar callback palsu/rusak tak melunasi.
// Ledger memakai nominal tagihan (tanpa kode unik); payload asli (berisi
// unique_code & total_amount) tersimpan di raw_payload utk laporan platform.
func (s *Service) HandleQiosPayNotification(ctx context.Context, event string, payload map[string]any) error {
	switch strings.ToLower(event) {
	case "invoice.paid", "invoice.expired", "invoice.cancelled":
	default:
		return nil // ping / event lain: cukup 200
	}
	data, _ := payload["data"].(map[string]any)
	if data == nil {
		return errors.New("payload qiospay tanpa data")
	}
	str := func(k string) string {
		if v, ok := data[k]; ok && v != nil {
			return strings.TrimSpace(fmt.Sprintf("%v", v))
		}
		return ""
	}
	orderID := str("ref_id")
	if orderID == "" {
		return errors.New("payload qiospay tanpa ref_id")
	}
	if _, err := s.resolveOrderTenant(ctx, orderID); err != nil {
		return err // ErrUnknownOrder → 200 diabaikan (order milik environment lain)
	}
	var status string
	switch strings.ToLower(event) {
	case "invoice.paid":
		inv, err := qiospay.GetInvoice(ctx, nil, orderID)
		if err != nil {
			return fmt.Errorf("cek status qiospay: %w", err)
		}
		if !strings.EqualFold(inv.Status, "paid") {
			return fmt.Errorf("status qiospay %q belum paid", inv.Status)
		}
		status = "settlement"
		data["amount"] = inv.Amount // sumber kebenaran: API, bukan body callback
	case "invoice.expired":
		status = "expire"
	case "invoice.cancelled":
		status = "cancel"
	default:
		return nil // ping / event lain: cukup 200
	}
	return s.processNotification(ctx, orderID, status, "accept", "qris", str("id"), fmt.Sprintf("%v", data["amount"]), payload)
}

// QiosPayWebhook POST /api/webhooks/qiospay - callback Bookinaja Pay.
func (h *Handler) QiosPayWebhook(c *gin.Context) {
	raw, err := io.ReadAll(io.LimitReader(c.Request.Body, 1<<20))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "body tidak terbaca"})
		return
	}
	if err := qiospay.VerifySignature(c.GetHeader("X-QiosPay-Signature"), raw, time.Now()); err != nil {
		log.Printf("[QIOSPAY WEBHOOK] signature ditolak: %v", err)
		c.JSON(http.StatusUnauthorized, gin.H{"error": "signature tidak valid"})
		return
	}
	var payload map[string]any
	if err := json.Unmarshal(raw, &payload); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload invalid"})
		return
	}
	event := strings.TrimSpace(c.GetHeader("X-QiosPay-Event"))
	if event == "" {
		event = fmt.Sprintf("%v", payload["event"])
	}
	if err := h.svc.HandleQiosPayNotification(c.Request.Context(), event, payload); err != nil {
		if errors.Is(err, ErrUnknownOrder) {
			c.JSON(http.StatusOK, gin.H{"ok": true, "ignored": true})
			return
		}
		log.Printf("[QIOSPAY WEBHOOK] gagal event=%s error=%v", event, err)
		// 5xx → QiosPay retry (1m..24j); cek ulang status bisa sukses nanti.
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

package platformadmin

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/helwiza/backend/internal/billing"
	"github.com/helwiza/backend/internal/platform/platformmidtrans"
)

// GET /platform/payment-gateway/midtrans — key sandbox/prod (tersamar) + mode.
func (h *Handler) GetPlatformMidtrans(c *gin.Context) {
	respondData(c, platformmidtrans.GetView(c.Request.Context(), h.repo.db))
}

// PUT /platform/payment-gateway/midtrans — simpan key & / atau ganti mode.
func (h *Handler) UpdatePlatformMidtrans(c *gin.Context) {
	var in platformmidtrans.UpdateInput
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	view, err := platformmidtrans.Update(c.Request.Context(), h.repo.db, in)
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, platformmidtrans.ErrModeNotReady) || errors.Is(err, platformmidtrans.ErrInvalidMode) ||
			errors.Is(err, platformmidtrans.ErrInvalidKeyShape) || errors.Is(err, platformmidtrans.ErrNoEncryption) {
			status = http.StatusBadRequest
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	billing.InvalidateGatewayCache()
	respondData(c, view)
}

// POST /platform/payment-gateway/midtrans/test {"mode":"sandbox|production"}
// Uji server key tersimpan ke API Midtrans environment itu (cek status order
// fiktif: 404 = key valid, 401 = key salah / beda environment).
func (h *Handler) TestPlatformMidtrans(c *gin.Context) {
	var in struct {
		Mode string `json:"mode"`
	}
	_ = c.ShouldBindJSON(&in)
	mode := strings.ToLower(strings.TrimSpace(in.Mode))
	if mode != platformmidtrans.ModeProduction {
		mode = platformmidtrans.ModeSandbox
	}
	key := platformmidtrans.ServerKeyFor(c.Request.Context(), h.repo.db, mode)
	if key == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Server key " + mode + " belum diisi"})
		return
	}
	base := "https://api.sandbox.midtrans.com"
	if mode == platformmidtrans.ModeProduction {
		base = "https://api.midtrans.com"
	}
	req, _ := http.NewRequestWithContext(c.Request.Context(), http.MethodGet,
		fmt.Sprintf("%s/v2/bookinaja-key-check-%d/status", base, time.Now().UnixNano()), nil)
	req.SetBasicAuth(key, "")
	req.Header.Set("Accept", "application/json")
	resp, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "Gagal menghubungi Midtrans: " + err.Error()})
		return
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
	text := string(body)
	switch {
	case resp.StatusCode == http.StatusUnauthorized || strings.Contains(text, "Unauthorized") || strings.Contains(text, `"401"`):
		respondData(c, gin.H{"ok": false, "message": "Key ditolak Midtrans " + mode + " — salah key atau beda environment"})
	default:
		respondData(c, gin.H{"ok": true, "message": "Key valid untuk Midtrans " + mode})
	}
}

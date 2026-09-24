// Package whatsapp menangani webhook WhatsApp Cloud API (Meta Graph API).
// Fase 1: verifikasi handshake (GET) + penerimaan event pesan/status (POST) yang
// di-ack 200. Parsing→inbox/booking & pengiriman pesan menyusul di fase berikut.
package whatsapp

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
)

// Handler memegang rahasia webhook dari environment. verifyToken = rahasia yang
// dicocokkan Meta saat verifikasi; appSecret = App Secret Meta untuk memvalidasi
// tanda tangan X-Hub-Signature-256 (opsional — bila kosong, validasi dilewati).
type Handler struct {
	verifyToken string
	appSecret   string
	svc         *Service // opsional; bila nil, inbound hanya di-log (kompat Fase 1)
}

// New membangun Handler dari env WHATSAPP_VERIFY_TOKEN & WHATSAPP_APP_SECRET,
// tanpa service (mode log-only lama).
func New() *Handler {
	return &Handler{
		verifyToken: strings.TrimSpace(os.Getenv("WHATSAPP_VERIFY_TOKEN")),
		appSecret:   strings.TrimSpace(os.Getenv("WHATSAPP_APP_SECRET")),
	}
}

// NewWithService membangun Handler yang memproses inbound ke DB via service.
func NewWithService(svc *Service) *Handler {
	h := New()
	h.svc = svc
	return h
}

// Verify menangani GET handshake dari Meta. Meta memanggil dengan query
// hub.mode=subscribe, hub.verify_token, hub.challenge. Bila token cocok, balas
// 200 dengan challenge apa adanya (text/plain); selain itu 403.
func (h *Handler) Verify(c *gin.Context) {
	mode := c.Query("hub.mode")
	token := c.Query("hub.verify_token")
	challenge := c.Query("hub.challenge")

	if h.verifyToken == "" {
		log.Printf("[whatsapp] verify ditolak: WHATSAPP_VERIFY_TOKEN belum diset")
		c.String(http.StatusForbidden, "verify token not configured")
		return
	}
	if mode == "subscribe" && token == h.verifyToken {
		// Challenge harus dikembalikan mentah sebagai body 200 (bukan JSON).
		c.String(http.StatusOK, challenge)
		return
	}
	log.Printf("[whatsapp] verify gagal: mode=%q token_cocok=%v", mode, token == h.verifyToken)
	c.String(http.StatusForbidden, "verification failed")
}

// Receive menangani POST event dari Meta (pesan masuk & status pengiriman).
// Fase 1: validasi tanda tangan (bila appSecret ada), catat ringkas, lalu ack 200
// cepat — Meta akan retry bila tak dapat 2xx. Pemrosesan lanjutan menyusul.
func (h *Handler) Receive(c *gin.Context) {
	body, err := c.GetRawData()
	if err != nil {
		// Tetap 200 agar Meta tak retry beruntun untuk body tak terbaca.
		c.Status(http.StatusOK)
		return
	}

	if h.appSecret != "" {
		if !validSignature(h.appSecret, c.GetHeader("X-Hub-Signature-256"), body) {
			log.Printf("[whatsapp] tanda tangan tidak valid — event diabaikan")
			c.Status(http.StatusUnauthorized)
			return
		}
	}

	// Ack cepat wajib; proses inbound. Bila service tak dipasang, fallback log.
	if h.svc != nil {
		if err := h.svc.HandleEvent(c.Request.Context(), body); err != nil {
			log.Printf("[whatsapp] gagal proses event: %v", err)
		}
	} else {
		logInbound(body)
	}
	c.Status(http.StatusOK)
}

// validSignature memeriksa header "sha256=<hex>" = HMAC-SHA256(appSecret, body).
func validSignature(appSecret, header string, body []byte) bool {
	const prefix = "sha256="
	if !strings.HasPrefix(header, prefix) {
		return false
	}
	want, err := hex.DecodeString(strings.TrimPrefix(header, prefix))
	if err != nil {
		return false
	}
	mac := hmac.New(sha256.New, []byte(appSecret))
	mac.Write(body)
	return hmac.Equal(want, mac.Sum(nil))
}

// logInbound mencatat ringkasan event (jumlah pesan/status) tanpa membocorkan isi
// penuh. Sekadar bukti webhook hidup untuk Fase 1.
func logInbound(body []byte) {
	var payload struct {
		Entry []struct {
			Changes []struct {
				Value struct {
					Messages []struct {
						From string `json:"from"`
						Type string `json:"type"`
					} `json:"messages"`
					Statuses []struct {
						Status string `json:"status"`
					} `json:"statuses"`
				} `json:"value"`
			} `json:"changes"`
		} `json:"entry"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		log.Printf("[whatsapp] event masuk (tak terparse, %d byte)", len(body))
		return
	}
	var msgs, statuses int
	for _, e := range payload.Entry {
		for _, ch := range e.Changes {
			msgs += len(ch.Value.Messages)
			statuses += len(ch.Value.Statuses)
		}
	}
	log.Printf("[whatsapp] event masuk: %d pesan, %d status", msgs, statuses)
}

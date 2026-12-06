package wasender

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
)

// Tiket Embedded Signup: alur FB SDK hanya boleh jalan di domain yang terdaftar
// di Meta (Allowed Domains for JS SDK). Supaya tidak perlu mendaftarkan tiap
// subdomain tenant, alur dipindah ke satu halaman tetap di domain utama
// (bookinaja.com/connect/whatsapp). Halaman itu tak punya sesi admin tenant,
// jadi tenant diwakili tiket HMAC berumur pendek.

var ErrBadTicket = errors.New("tiket tidak valid atau kedaluwarsa - ulangi dari halaman Nomor WhatsApp")

type signupTicket struct {
	TenantID uuid.UUID `json:"t"`
	UserID   string    `json:"u"`
	Exp      int64     `json:"e"`
}

const ticketTTL = 30 * time.Minute

func ticketKey() []byte { return []byte("waba-es:" + os.Getenv("JWT_SECRET")) }

func SignTicket(tenantID uuid.UUID, userID string) string {
	raw, _ := json.Marshal(signupTicket{TenantID: tenantID, UserID: userID, Exp: time.Now().Add(ticketTTL).Unix()})
	payload := base64.RawURLEncoding.EncodeToString(raw)
	mac := hmac.New(sha256.New, ticketKey())
	mac.Write([]byte(payload))
	return payload + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func ParseTicket(s string) (signupTicket, error) {
	var t signupTicket
	parts := strings.Split(strings.TrimSpace(s), ".")
	if len(parts) != 2 {
		return t, ErrBadTicket
	}
	mac := hmac.New(sha256.New, ticketKey())
	mac.Write([]byte(parts[0]))
	if !hmac.Equal([]byte(base64.RawURLEncoding.EncodeToString(mac.Sum(nil))), []byte(parts[1])) {
		return t, ErrBadTicket
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil || json.Unmarshal(raw, &t) != nil || t.TenantID == uuid.Nil {
		return t, ErrBadTicket
	}
	if time.Now().Unix() > t.Exp {
		return t, ErrBadTicket
	}
	return t, nil
}

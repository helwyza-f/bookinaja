package fonnte

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"strings"
)

// ===== Nomor pengirim per tenant =====
//
// TenantTokenResolver dipasang dari main: mengembalikan token device Fonnte
// milik tenant ("" = pakai nomor platform). Dijaga di sini agar paket fonnte
// tetap bebas DB.
var TenantTokenResolver func(ctx context.Context, tenantID string) string

// TenantSendFailed dipanggil saat kirim via token tenant gagal (mis. device
// terputus) — dipakai utk menandai status. Opsional.
var TenantSendFailed func(tenantID string, err error)

// TenantPreSend: jalur kirim lain milik tenant (mis. WABA resmi). true =
// terkirim, tak perlu Fonnte.
var TenantPreSend func(tenantID, target, message string) bool

// SendForTenant: kirim dari nomor tenant bila ada; gagal → fallback nomor
// platform supaya pelanggan tetap menerima notifikasi.
func SendForTenant(tenantID, target, message string) (bool, error) {
	tenantID = strings.TrimSpace(tenantID)
	if tenantID != "" && TenantPreSend != nil && TenantPreSend(tenantID, target, message) {
		return true, nil
	}
	if tenantID != "" && TenantTokenResolver != nil {
		if tok := TenantTokenResolver(context.Background(), tenantID); tok != "" {
			ok, err := SendMessageWithToken(tok, target, message)
			if ok {
				return true, nil
			}
			if TenantSendFailed != nil {
				TenantSendFailed(tenantID, err)
			}
			logWA("tenant.fallback", map[string]any{"tenant": tenantID, "error": fmt.Sprint(err)})
		}
	}
	return SendMessage(target, message)
}

// AccountToken: token akun Fonnte platform (utk add-device).
func AccountToken() string { return strings.TrimSpace(os.Getenv("FONNTE_ACCOUNT_TOKEN")) }

func NormalizeNumber(n string) string {
	var b strings.Builder
	for _, r := range n {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	s := b.String()
	if strings.HasPrefix(s, "0") {
		s = "62" + s[1:]
	} else if strings.HasPrefix(s, "8") {
		s = "62" + s
	}
	return s
}

func postForm(path, token string, fields map[string]string) (map[string]any, error) {
	if token == "" {
		return nil, fmt.Errorf("token fonnte kosong")
	}
	body := &bytes.Buffer{}
	w := multipart.NewWriter(body)
	for k, v := range fields {
		_ = w.WriteField(k, v)
	}
	_ = w.Close()
	req, _ := http.NewRequest("POST", baseURL+path, body)
	req.Header.Set("Authorization", token)
	req.Header.Set("Content-Type", w.FormDataContentType())
	resp, err := getHTTPClient().Do(req)
	if err != nil {
		return nil, fmt.Errorf("fonnte: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	out := map[string]any{}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("fonnte: respons tak terbaca (%d)", resp.StatusCode)
	}
	return out, nil
}

func str(m map[string]any, k string) string {
	if v, ok := m[k]; ok && v != nil {
		return strings.TrimSpace(fmt.Sprint(v))
	}
	return ""
}

func failReason(m map[string]any) error {
	r := str(m, "reason")
	if r == "" {
		r = str(m, "detail")
	}
	if r == "" {
		r = "gagal"
	}
	return fmt.Errorf("fonnte: %s", r)
}

// SendMessageWithToken: kirim pesan memakai token device tertentu.
func SendMessageWithToken(token, target, message string) (bool, error) {
	m, err := postForm("/send", token, map[string]string{
		"target": NormalizeNumber(target), "message": message, "countryCode": "62",
	})
	if err != nil {
		return false, err
	}
	if m["status"] != true {
		return false, failReason(m)
	}
	return true, nil
}

// AddDevice: daftarkan device baru di akun platform → token device.
func AddDevice(name, number string) (string, error) {
	acct := AccountToken()
	if acct == "" {
		return "", fmt.Errorf("FONNTE_ACCOUNT_TOKEN belum diset di server")
	}
	if len(name) > 30 {
		name = name[:30]
	}
	if len(name) < 2 {
		name = "Bookinaja tenant"
	}
	m, err := postForm("/add-device", acct, map[string]string{
		"name": name, "device": NormalizeNumber(number), "autoread": "false", "personal": "false", "group": "false",
	})
	if err != nil {
		return "", err
	}
	if m["status"] != true || str(m, "token") == "" {
		return "", failReason(m)
	}
	return str(m, "token"), nil
}

// QR: base64 PNG utk discan. connected=true bila device sudah tersambung.
func QR(token string) (qr string, connected bool, err error) {
	m, err := postForm("/qr", token, map[string]string{"type": "qr"})
	if err != nil {
		return "", false, err
	}
	if m["status"] != true {
		reason := strings.ToLower(str(m, "reason"))
		if strings.Contains(reason, "free device") {
			// Akun Fonnte hanya boleh 1 device gratis tersambung → device ini
			// perlu paket berbayar dulu.
			return "", false, fmt.Errorf("nomor ini perlu diaktifkan paketnya oleh tim Bookinaja sebelum bisa disambungkan. Hubungi tim Bookinaja")
		}
		if strings.Contains(reason, "device already connect") {
			return "", true, nil
		}
		return "", false, failReason(m)
	}
	return str(m, "url"), false, nil
}

type DeviceInfo struct {
	Number    string `json:"number"`
	Connected bool   `json:"connected"`
	Package   string `json:"package"`
	Quota     string `json:"quota"`
	Expired   string `json:"expired"`
}

func Device(token string) (*DeviceInfo, error) {
	m, err := postForm("/device", token, nil)
	if err != nil {
		return nil, err
	}
	if m["status"] != true {
		return nil, failReason(m)
	}
	return &DeviceInfo{
		Number:    str(m, "device"),
		Connected: str(m, "device_status") == "connect",
		Package:   str(m, "package"),
		Quota:     str(m, "quota"),
		Expired:   str(m, "expired"),
	}, nil
}

func Disconnect(token string) error {
	m, err := postForm("/disconnect", token, nil)
	if err != nil {
		return err
	}
	if m["status"] != true && !strings.Contains(strings.ToLower(str(m, "detail")), "already") {
		return failReason(m)
	}
	return nil
}

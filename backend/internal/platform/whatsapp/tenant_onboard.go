package whatsapp

// Onboarding WABA milik tenant via Embedded Signup (Bookinaja = Tech Provider).
// Alur: popup Meta di web → code + waba_id + phone_number_id → tukar code jadi
// business token → subscribe app ke WABA → register nomor (kecuali coexistence)
// → buat template notifikasi di WABA tenant.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
)

// ESConfig: app id & configuration id Embedded Signup (env).
func ESConfig() (appID, configID string) {
	return strings.TrimSpace(os.Getenv("WHATSAPP_APP_ID")), strings.TrimSpace(os.Getenv("WHATSAPP_ES_CONFIG_ID"))
}

func ESReady() bool {
	a, c := ESConfig()
	return a != "" && c != "" && strings.TrimSpace(os.Getenv("WHATSAPP_APP_SECRET")) != "" && MasterKeyReady()
}

func EncryptToken(s string) ([]byte, error) { return encrypt(s) }
func DecryptToken(b []byte) (string, error) { return decrypt(b) }

func graphDo(ctx context.Context, method, path, token string, body any) (map[string]any, error) {
	var rdr io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rdr = bytes.NewReader(b)
	}
	u := path
	if !strings.HasPrefix(u, "https://") {
		u = fmt.Sprintf("https://graph.facebook.com/%s/%s", graphVersion, strings.TrimPrefix(path, "/"))
	}
	req, err := http.NewRequestWithContext(ctx, method, u, rdr)
	if err != nil {
		return nil, err
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	out := map[string]any{}
	_ = json.Unmarshal(raw, &out)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var ge graphError
		_ = json.Unmarshal(raw, &ge)
		msg := ge.Error.Message
		if msg == "" {
			msg = strings.TrimSpace(string(raw))
		}
		if ge.Error.Code != 0 {
			msg = fmt.Sprintf("(#%d) %s", ge.Error.Code, msg)
		}
		return out, fmt.Errorf("meta graph %d: %s", resp.StatusCode, msg)
	}
	return out, nil
}

// ExchangeCode: code dari Embedded Signup → business integration token.
func ExchangeCode(ctx context.Context, code string) (string, error) {
	appID, _ := ESConfig()
	q := url.Values{}
	q.Set("client_id", appID)
	q.Set("client_secret", strings.TrimSpace(os.Getenv("WHATSAPP_APP_SECRET")))
	q.Set("code", code)
	out, err := graphDo(ctx, http.MethodGet, "oauth/access_token?"+q.Encode(), "", nil)
	if err != nil {
		return "", err
	}
	tok, _ := out["access_token"].(string)
	if tok == "" {
		return "", fmt.Errorf("meta: access_token kosong")
	}
	return tok, nil
}

func SubscribeApp(ctx context.Context, wabaID, token string) error {
	_, err := graphDo(ctx, http.MethodPost, wabaID+"/subscribed_apps", token, nil)
	return err
}

// UnsubscribeApp: berhenti menerima webhook dari WABA (saat tenant memutuskan).
func UnsubscribeApp(ctx context.Context, wabaID, token string) error {
	_, err := graphDo(ctx, http.MethodDelete, wabaID+"/subscribed_apps", token, nil)
	return err
}

func RegisterPhone(ctx context.Context, phoneNumberID, token, pin string) error {
	_, err := graphDo(ctx, http.MethodPost, phoneNumberID+"/register", token, map[string]any{
		"messaging_product": "whatsapp", "pin": pin,
	})
	return err
}

func PhoneInfo(ctx context.Context, phoneNumberID, token string) (display, name string, err error) {
	out, err := graphDo(ctx, http.MethodGet, phoneNumberID+"?fields=display_phone_number,verified_name", token, nil)
	if err != nil {
		return "", "", err
	}
	display, _ = out["display_phone_number"].(string)
	name, _ = out["verified_name"].(string)
	return display, name, nil
}

type wabaPhone struct {
	ID       string `json:"id"`
	Display  string `json:"display_phone_number"`
	OnBizApp bool   `json:"is_on_biz_app"`
}

// FindBizAppPhone: cari phone_number_id nomor WhatsApp Business app di WABA.
// Event selesai alur coexistence hanya membawa waba_id, tanpa phone_number_id.
func FindBizAppPhone(ctx context.Context, wabaID, token string) (string, error) {
	out, err := graphDo(ctx, http.MethodGet, wabaID+"/phone_numbers?fields=id,display_phone_number,is_on_biz_app&limit=100", token, nil)
	if err != nil {
		return "", err
	}
	raw, _ := json.Marshal(out["data"])
	var list []wabaPhone
	if err := json.Unmarshal(raw, &list); err != nil {
		return "", err
	}
	return pickBizAppPhone(list)
}

// pickBizAppPhone tidak menebak: bila ada lebih dari satu kandidat, gagal
// daripada mengirim notifikasi dari nomor yang salah.
func pickBizAppPhone(list []wabaPhone) (string, error) {
	var found []string
	for _, p := range list {
		if p.OnBizApp && p.ID != "" {
			found = append(found, p.ID)
		}
	}
	switch len(found) {
	case 1:
		return found[0], nil
	case 0:
		return "", errors.New("nomor WhatsApp Business belum muncul di akun Meta, coba lagi beberapa menit lagi")
	default:
		return "", errors.New("ada lebih dari satu nomor WhatsApp Business di akun Meta ini, hubungi tim Bookinaja")
	}
}

// CreateTemplateRaw: buat template; "sudah ada" dianggap sukses (status "").
func CreateTemplateRaw(ctx context.Context, wabaID, token string, payload any) (string, error) {
	_, status, err := createTemplate(ctx, wabaID, token, payload)
	if err != nil && strings.Contains(strings.ToLower(err.Error()), "already") {
		return "", nil
	}
	return status, err
}

// TemplateStatuses: nama template → status Meta (huruf besar) di WABA.
func TemplateStatuses(ctx context.Context, wabaID, token string) (map[string]string, error) {
	list, err := listTemplates(ctx, wabaID, token)
	if err != nil {
		return nil, err
	}
	out := make(map[string]string, len(list))
	for _, t := range list {
		out[t.Name] = strings.ToUpper(t.Status)
	}
	return out, nil
}

// SendTemplateParams: kirim template dgn parameter body berurutan.
func SendTemplateParams(ctx context.Context, phoneNumberID, token, to, name, lang string, params []string) error {
	_, err := sendTemplate(ctx, phoneNumberID, token, to, name, lang, bodyComponents(params))
	return err
}

// SendTextRaw: teks bebas (hanya sah dalam jendela 24 jam).
func SendTextRaw(ctx context.Context, phoneNumberID, token, to, body string) error {
	_, err := sendText(ctx, phoneNumberID, token, to, body)
	return err
}

// SyncSMBApp meminta sinkronisasi data WhatsApp Business app untuk nomor
// coexistence: syncType "smb_app_state_sync" (kontak) atau "history" (riwayat
// chat 6 bulan). Wajib dalam 24 jam setelah onboarding & hanya sekali per jenis.
func SyncSMBApp(ctx context.Context, phoneNumberID, token, syncType string) error {
	_, err := graphDo(ctx, http.MethodPost, phoneNumberID+"/smb_app_data", token, map[string]any{
		"messaging_product": "whatsapp",
		"sync_type":         syncType,
	})
	return err
}

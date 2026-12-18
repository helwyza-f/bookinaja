// Package qiospay = klien QiosPay (QRIS dinamis, mode My PG) untuk Bookinaja
// Pay. Dana pembeli masuk rekening QRIS milik platform; QiosPay hanya membuat
// tagihan bernominal unik & mengirim callback saat lunas.
//
// Env: QIOSPAY_API_KEY (header x-api-key), QIOSPAY_PRIVATE_KEY (HMAC callback),
// QIOSPAY_CALLBACK_URL (opsional; default <api-host>/api/webhooks/qiospay).
// Docs: https://my.qiospay.com/dokumentasi
package qiospay

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/helwiza/backend/internal/platform/env"
)

const baseURL = "https://my.qiospay.com/v1"

// ExpiryMinutes = masa berlaku QR (selaras TTL reuse attempt pembayaran 30 mnt).
const ExpiryMinutes = 30

var ErrNotConfigured = errors.New("QRIS otomatis belum dikonfigurasi")

// ErrNotFound = tagihan tidak dikenal QiosPay (HTTP 404).
var ErrNotFound = errors.New("tagihan qiospay tidak ditemukan")

func apiKey() string     { return strings.TrimSpace(os.Getenv("QIOSPAY_API_KEY")) }
func privateKey() string { return strings.TrimSpace(os.Getenv("QIOSPAY_PRIVATE_KEY")) }

// Configured = API key & private key tersedia.
func Configured() bool { return apiKey() != "" && privateKey() != "" }

// CallbackURL = endpoint webhook milik environment ini (staging/prod terpisah,
// dikirim per tagihan agar keduanya bisa jalan bersamaan).
func CallbackURL() string {
	if u := strings.TrimSpace(os.Getenv("QIOSPAY_CALLBACK_URL")); u != "" {
		return u
	}
	domain := env.AppDomain()
	host := "api." + domain
	if strings.HasPrefix(domain, "dev.") {
		host = "dev-api." + strings.TrimPrefix(domain, "dev.")
	}
	return fmt.Sprintf("%s://%s/api/webhooks/qiospay", env.AppProtocol(), host)
}

// Invoice = objek transaksi QiosPay (respons create/detail & isi callback).
type Invoice struct {
	ID           string         `json:"id"`
	RefID        string         `json:"ref_id"`
	Status       string         `json:"status"` // pending | paid | expired | cancelled
	Amount       int64          `json:"amount"`
	UniqueCode   int64          `json:"unique_code"`
	TotalAmount  int64          `json:"total_amount"`
	MDR          int64          `json:"mdr"`
	NetAmount    int64          `json:"net_amount"`
	QRISContent  string         `json:"qris_content"`
	QRImageURL   string         `json:"qr_image_url"`
	PayURL       string         `json:"pay_url"`
	PaidAt       string         `json:"paid_at"`
	PaidBy       string         `json:"paid_by"`
	ExpiresAt    string         `json:"expires_at"`
	MerchantCode string         `json:"merchant_code"`
	Metadata     map[string]any `json:"metadata"`
}

type CreateReq struct {
	OrderID     string
	Amount      int64
	Description string
	Metadata    map[string]any
}

func do(ctx context.Context, client *http.Client, method, path string, body any, out any) error {
	key := apiKey()
	if key == "" {
		return ErrNotConfigured
	}
	if client == nil {
		client = &http.Client{Timeout: 20 * time.Second}
	}
	var rd io.Reader
	if body != nil {
		raw, _ := json.Marshal(body)
		rd = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, baseURL+path, rd)
	if err != nil {
		return err
	}
	req.Header.Set("x-api-key", key)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("gagal menghubungi QiosPay: %w", err)
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode == http.StatusNotFound {
		return ErrNotFound
	}
	if res.StatusCode >= 300 {
		var e struct {
			Error struct {
				Code    string `json:"code"`
				Message string `json:"message"`
			} `json:"error"`
		}
		_ = json.Unmarshal(data, &e)
		return fmt.Errorf("QiosPay %d %s: %s", res.StatusCode, e.Error.Code, e.Error.Message)
	}
	var wrap struct {
		Data json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(data, &wrap); err != nil {
		return err
	}
	return json.Unmarshal(wrap.Data, out)
}

// CreateInvoice membuat tagihan QRIS dinamis. Idempoten per OrderID selama
// tagihan masih pending/paid.
func CreateInvoice(ctx context.Context, client *http.Client, r CreateReq) (Invoice, error) {
	body := map[string]any{
		"order_id":      r.OrderID,
		"amount":        r.Amount,
		"keterangan":    r.Description,
		"callback_url":  CallbackURL(),
		"expired_menit": ExpiryMinutes,
	}
	if len(r.Metadata) > 0 {
		body["metadata"] = r.Metadata
	}
	var inv Invoice
	err := do(ctx, client, http.MethodPost, "/invoices", body, &inv)
	return inv, err
}

// GetInvoice = cek status tagihan by id QiosPay ATAU order_id kita.
func GetInvoice(ctx context.Context, client *http.Client, idOrOrderID string) (Invoice, error) {
	var inv Invoice
	err := do(ctx, client, http.MethodGet, "/invoices/"+url.PathEscape(idOrOrderID), nil, &inv)
	return inv, err
}

// Balance = saldo aktif My PG (dipakai potong biaya layanan). Field persis
// tak terdokumentasi publik → cari kunci yang lazim di /v1/me.
func Balance(ctx context.Context, client *http.Client) (int64, bool) {
	var me map[string]any
	if err := do(ctx, client, http.MethodGet, "/me", nil, &me); err != nil {
		return 0, false
	}
	return findNumber(me, "saldo_aktif", "active_balance", "saldo", "balance")
}

func findNumber(m map[string]any, keys ...string) (int64, bool) {
	for _, k := range keys {
		if v, ok := m[k]; ok {
			switch n := v.(type) {
			case float64:
				return int64(n), true
			case string:
				if f, err := strconv.ParseFloat(n, 64); err == nil {
					return int64(f), true
				}
			case map[string]any:
				if x, ok := findNumber(n, "amount", "value", "available"); ok {
					return x, true
				}
			}
		}
	}
	for _, v := range m {
		if sub, ok := v.(map[string]any); ok {
			if x, ok := findNumber(sub, keys...); ok {
				return x, true
			}
		}
	}
	return 0, false
}

// SignatureTolerance = selisih waktu maksimal header vs server (anti-replay).
const SignatureTolerance = 24*time.Hour + 30*time.Minute // retry terakhir QiosPay = 24 jam

// VerifySignature memeriksa header X-QiosPay-Signature "t=<ts>,v1=<hex>" dengan
// v1 = HMAC-SHA256(private key, ts + "." + raw body).
func VerifySignature(header string, rawBody []byte, now time.Time) error {
	secret := privateKey()
	if secret == "" {
		return ErrNotConfigured
	}
	var ts, sig string
	for _, part := range strings.Split(header, ",") {
		k, v, ok := strings.Cut(strings.TrimSpace(part), "=")
		if !ok {
			continue
		}
		switch k {
		case "t":
			ts = v
		case "v1":
			sig = v
		}
	}
	if ts == "" || sig == "" {
		return errors.New("signature tidak lengkap")
	}
	sec, err := strconv.ParseInt(ts, 10, 64)
	if err != nil {
		return errors.New("timestamp signature tidak valid")
	}
	if d := now.Sub(time.Unix(sec, 0)); math.Abs(float64(d)) > float64(SignatureTolerance) {
		return errors.New("signature kedaluwarsa")
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(ts + "." + string(rawBody)))
	want := mac.Sum(nil)
	got, err := hex.DecodeString(sig)
	if err != nil || !hmac.Equal(want, got) {
		return errors.New("signature tidak cocok")
	}
	return nil
}

// ServiceFee = perkiraan biaya layanan My PG skema Persen: 0,3% (min Rp50,
// maks Rp1.500), dibayar platform dari Saldo Aktif. Dipakai laporan platform.
func ServiceFee(total int64) int64 {
	if total <= 0 {
		return 0
	}
	f := int64(math.Ceil(float64(total) * 0.003))
	if f < 50 {
		f = 50
	}
	if f > 1500 {
		f = 1500
	}
	return f
}

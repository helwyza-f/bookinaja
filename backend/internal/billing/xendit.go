package billing

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

// Xendit = gateway platform untuk LANGGANAN (tenant→Bookinaja) sejak Midtrans
// ditolak (2026-11). Key: XENDIT_SECRET_KEY. Webhook: /api/webhooks/xendit
// (x-callback-token = XENDIT_CALLBACK_TOKEN).

const xenditAPI = "https://api.xendit.co"

// subscriptionChargeTTL: masa berlaku QR/invoice langganan (selaras reuse order).
const subscriptionChargeTTL = 30 * time.Minute

func xenditKey() string { return strings.TrimSpace(os.Getenv("XENDIT_SECRET_KEY")) }

func xenditDo(ctx context.Context, client *http.Client, method, path string, body any, headers map[string]string, out any) error {
	key := xenditKey()
	if key == "" {
		return fmt.Errorf("Xendit belum dikonfigurasi")
	}
	if client == nil {
		client = http.DefaultClient
	}
	raw, _ := json.Marshal(body)
	req, err := http.NewRequestWithContext(ctx, method, xenditAPI+path, bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.SetBasicAuth(key, "")
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("gagal menghubungi Xendit: %w", err)
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 300 {
		var e struct {
			ErrorCode string `json:"error_code"`
			Message   string `json:"message"`
		}
		_ = json.Unmarshal(data, &e)
		return fmt.Errorf("Xendit %d %s: %s", res.StatusCode, e.ErrorCode, e.Message)
	}
	return json.Unmarshal(data, out)
}

// createXenditQRIS: QRIS dinamis (QR Codes API) → qr_string dirender klien,
// sama seperti alur QR sebelumnya (app lama tetap jalan tanpa update).
func createXenditQRIS(ctx context.Context, client *http.Client, orderID string, amount int64) (qrString, expiry string, err error) {
	exp := time.Now().Add(subscriptionChargeTTL).UTC().Format(time.RFC3339)
	var out struct {
		QRString  string `json:"qr_string"`
		ExpiresAt string `json:"expires_at"`
	}
	err = xenditDo(ctx, client, http.MethodPost, "/qr_codes", map[string]any{
		"reference_id": orderID,
		"type":         "DYNAMIC",
		"currency":     "IDR",
		"amount":       amount,
		"expires_at":   exp,
	}, map[string]string{"api-version": "2022-07-31"}, &out)
	if err != nil {
		return "", "", err
	}
	if out.QRString == "" {
		return "", "", fmt.Errorf("Xendit tidak mengembalikan QR")
	}
	if out.ExpiresAt == "" {
		out.ExpiresAt = exp
	}
	return out.QRString, out.ExpiresAt, nil
}

// createXenditInvoice: halaman bayar Xendit (klien lama yg minta redirect_url).
func createXenditInvoice(ctx context.Context, client *http.Client, orderID string, amount int64, description, redirectURL string) (string, error) {
	var out struct {
		InvoiceURL string `json:"invoice_url"`
	}
	body := map[string]any{
		"external_id":      orderID,
		"amount":           amount,
		"description":      description,
		"currency":         "IDR",
		"invoice_duration": int(subscriptionChargeTTL.Seconds()),
	}
	if redirectURL != "" {
		body["success_redirect_url"] = redirectURL
		body["failure_redirect_url"] = redirectURL
	}
	if err := xenditDo(ctx, client, http.MethodPost, "/v2/invoices", body, nil, &out); err != nil {
		return "", err
	}
	return out.InvoiceURL, nil
}

package bookinajapay

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/helwiza/backend/internal/platform/platformmidtrans"
)

// LedgerSourceRefund = debit ledger saat dana dikembalikan ke pelanggan.
const LedgerSourceRefund = "bpay_refund"

type RefundReq struct {
	LedgerID string `json:"ledger_id"` // baris kredit bpay_* yg di-refund
	Amount   int64  `json:"amount"`
	Reason   string `json:"reason"`
}

type RefundResult struct {
	OrderID   string `json:"order_id"`
	RefundKey string `json:"refund_key"`
	Amount    int64  `json:"amount"`
	Status    string `json:"status"`
}

// Refund mengembalikan dana pelanggan lewat Midtrans (akun platform) lalu
// mendebit saldo tenant. Nominal ≤ (dibayar − sudah di-refund). Saldo tenant
// (tersedia + tertahan) harus cukup karena dana refund diambil dari saldo itu.
func (s *Service) Refund(ctx context.Context, tenantID uuid.UUID, actor string, req RefundReq) (*RefundResult, error) {
	reason := strings.TrimSpace(req.Reason)
	if req.Amount <= 0 {
		return nil, invalid("Nominal refund tidak valid")
	}
	if reason == "" {
		return nil, invalid("Alasan refund wajib diisi")
	}
	cfg := bpay.Load(ctx, s.db)

	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, "bpay-withdraw:"+tenantID.String()); err != nil {
		return nil, err
	}
	var src struct {
		OrderID string `db:"source_ref"`
		Gross   int64  `db:"gross_amount"`
		Type    string `db:"source_type"`
	}
	if err := tx.GetContext(ctx, &src, `SELECT source_ref, gross_amount, source_type FROM tenant_ledger_entries
		WHERE id::text = $1 AND tenant_id = $2 AND direction = 'credit' AND source_type IN ($3, $4)`,
		strings.TrimSpace(req.LedgerID), tenantID, bpay.LedgerSourceBooking, bpay.LedgerSourceOrder); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, invalid("Transaksi tidak ditemukan")
		}
		return nil, err
	}
	var refunded int64
	if err := tx.GetContext(ctx, &refunded, `SELECT COALESCE(SUM(gross_amount),0) FROM tenant_ledger_entries
		WHERE tenant_id = $1 AND source_type = $2 AND source_ref = $3`, tenantID, LedgerSourceRefund, src.OrderID); err != nil {
		return nil, err
	}
	if req.Amount > src.Gross-refunded {
		return nil, invalid(fmt.Sprintf("Maksimal refund Rp%s", rupiah(src.Gross-refunded)))
	}
	bal, err := balanceWith(ctx, tx, tenantID, cfg.SettleCutoff(time.Now()))
	if err != nil {
		return nil, err
	}
	if req.Amount > bal.Available+bal.Pending {
		return nil, invalid(fmt.Sprintf("Saldo tidak cukup untuk refund (tersedia + tertahan Rp%s)", rupiah(max64(bal.Available+bal.Pending, 0))))
	}

	refundKey := fmt.Sprintf("rf-%s", uuid.NewString()[:18])
	status, err := midtransRefund(ctx, platformmidtrans.AllCreds(ctx, s.db), src.OrderID, refundKey, req.Amount, reason)
	if err != nil {
		_ = audit(ctx, s.db, tenantID, actor, "refund.failed", map[string]any{
			"order_id": src.OrderID, "amount": req.Amount, "error": err.Error(),
		})
		return nil, invalid("Refund ditolak Midtrans: " + err.Error())
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO tenant_ledger_entries (tenant_id, source_type, source_ref, midtrans_order_id, direction,
			gross_amount, platform_fee, provider_fee, net_amount, balance_after, status, dedupe_key, raw_payload)
		VALUES ($1, $2, $3, $3, 'debit', $4, 0, 0, $4, 0, 'settled', $5, $6::jsonb)
		ON CONFLICT (dedupe_key) DO NOTHING`,
		tenantID, LedgerSourceRefund, src.OrderID, req.Amount, "bpay-refund:"+refundKey,
		fmt.Sprintf(`{"refund_key":%q,"reason":%q,"midtrans_status":%q}`, refundKey, reason, status)); err != nil {
		return nil, err
	}
	if err := audit(ctx, tx, tenantID, actor, "refund.created", map[string]any{
		"order_id": src.OrderID, "amount": req.Amount, "reason": reason, "refund_key": refundKey,
	}); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &RefundResult{OrderID: src.OrderID, RefundKey: refundKey, Amount: req.Amount, Status: status}, nil
}

// midtransRefund mencari dulu akun platform pemilik order lewat Status API,
// lalu refund HANYA di akun itu (Direct Refund QRIS/e-wallet → fallback refund
// standar). Error yang dikembalikan berasal dari akun pemilik order, bukan 404
// dari akun lain yang kebetulan dicoba belakangan.
func midtransRefund(ctx context.Context, creds []platformmidtrans.Creds, orderID, refundKey string, amount int64, reason string) (string, error) {
	client := &http.Client{Timeout: 20 * time.Second}
	call := func(c platformmidtrans.Creds, method, path string, body []byte) (map[string]any, int, error) {
		base := "https://api.sandbox.midtrans.com"
		if strings.EqualFold(c.Environment, "production") {
			base = "https://api.midtrans.com"
		}
		var rd io.Reader
		if body != nil {
			rd = bytes.NewReader(body)
		}
		req, _ := http.NewRequestWithContext(ctx, method, base+"/v2/"+orderID+path, rd)
		req.SetBasicAuth(c.ServerKey, "")
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "application/json")
		resp, err := client.Do(req)
		if err != nil {
			return nil, 0, err
		}
		defer resp.Body.Close()
		raw, _ := io.ReadAll(resp.Body)
		var out map[string]any
		_ = json.Unmarshal(raw, &out)
		return out, resp.StatusCode, nil
	}
	msgOf := func(out map[string]any, httpCode int) string {
		m := fmt.Sprint(out["status_message"])
		if m == "" || m == "<nil>" {
			m = fmt.Sprintf("http %d", httpCode)
		}
		return fmt.Sprintf("%s (kode %v)", m, out["status_code"])
	}

	// 1) Temukan akun pemilik order.
	var owner *platformmidtrans.Creds
	var lookupErr error
	for i := range creds {
		out, hc, err := call(creds[i], http.MethodGet, "/status", nil)
		if err != nil {
			lookupErr = err
			continue
		}
		if code := fmt.Sprint(out["status_code"]); code == "404" || code == "401" || hc == 401 {
			continue
		}
		owner = &creds[i]
		break
	}
	if owner == nil {
		if lookupErr != nil {
			return "", lookupErr
		}
		return "", errors.New("transaksi tidak ditemukan di akun Midtrans platform")
	}

	// 2) Refund di akun pemilik saja.
	body, _ := json.Marshal(map[string]any{"refund_key": refundKey, "amount": amount, "reason": reason})
	var errs []string
	for _, path := range []string{"/refund/online/direct", "/refund"} {
		out, hc, err := call(*owner, http.MethodPost, path, body)
		if err != nil {
			errs = append(errs, path+": "+err.Error())
			continue
		}
		switch fmt.Sprint(out["status_code"]) {
		case "200", "201":
			return strings.ToLower(fmt.Sprint(out["transaction_status"])), nil
		}
		errs = append(errs, msgOf(out, hc))
	}
	return "", fmt.Errorf("[%s] %s", owner.Environment, strings.Join(errs, "; "))
}

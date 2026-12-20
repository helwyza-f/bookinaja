package bookinajapay

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/jmoiron/sqlx"
)

// LedgerSourcePayout = debit ledger saat penarikan ditransfer.
const LedgerSourcePayout = "bpay_payout"

const (
	WStatusRequested = "requested"
	WStatusApproved  = "approved"
	WStatusPaid      = "paid"
	WStatusRejected  = "rejected"
	WStatusCancelled = "cancelled"
)

type Withdrawal struct {
	ID                string     `db:"id" json:"id"`
	TenantID          string     `db:"tenant_id" json:"tenant_id"`
	TenantName        string     `db:"tenant_name" json:"tenant_name,omitempty"`
	TenantSlug        string     `db:"tenant_slug" json:"tenant_slug,omitempty"`
	Amount            int64      `db:"amount" json:"amount"`
	Status            string     `db:"status" json:"status"`
	BankName          string     `db:"bank_name" json:"bank_name"`
	BankAccountNumber string     `db:"bank_account_number" json:"bank_account_number"`
	BankAccountName   string     `db:"bank_account_name" json:"bank_account_name"`
	RequestedAt       time.Time  `db:"requested_at" json:"requested_at"`
	ProcessedBy       string     `db:"processed_by" json:"processed_by,omitempty"`
	ProcessedAt       *time.Time `db:"processed_at" json:"processed_at,omitempty"`
	TransferRef       string     `db:"transfer_ref" json:"transfer_ref,omitempty"`
	ProofURL          string     `db:"proof_url" json:"proof_url,omitempty"`
	Reason            string     `db:"reason" json:"reason,omitempty"`
	Kind              string     `db:"kind" json:"kind"` // scheduled | manual | request
	PayoutType        string     `db:"payout_type" json:"payout_type"`
	PeriodEnd         *time.Time `db:"period_end" json:"period_end,omitempty"`
}

type AuditEvent struct {
	ID        int64           `db:"id" json:"id"`
	Actor     string          `db:"actor" json:"actor"`
	Action    string          `db:"action" json:"action"`
	Detail    json.RawMessage `db:"detail" json:"detail"`
	CreatedAt time.Time       `db:"created_at" json:"created_at"`
}

const withdrawalCols = `w.id::text AS id, w.tenant_id::text AS tenant_id, t.name AS tenant_name, t.slug AS tenant_slug,
	w.amount, w.status, w.bank_name, w.bank_account_number, w.bank_account_name, w.requested_at,
	w.processed_by, w.processed_at, w.transfer_ref, w.proof_url, w.reason, w.kind, w.payout_type, w.period_end`

// audit menulis jejak (best-effort: kegagalan audit tak membatalkan aksi utama
// kecuali dipanggil di dalam tx, di mana error ikut dikembalikan).
func audit(ctx context.Context, exec sqlx.ExecerContext, tenantID uuid.UUID, actor, action string, detail map[string]any) error {
	raw, _ := json.Marshal(detail)
	if detail == nil {
		raw = []byte("{}")
	}
	_, err := exec.ExecContext(ctx,
		`INSERT INTO tenant_bpay_audit (tenant_id, actor, action, detail) VALUES ($1,$2,$3,$4::jsonb)`,
		tenantID, actor, action, string(raw))
	return err
}

// RequestWithdrawal: tenant menarik saldo ke rekening terverifikasi. Dikunci
// per tenant (advisory lock) agar dua permintaan bersamaan tak melebihi saldo.
func (s *Service) RequestWithdrawal(ctx context.Context, tenantID uuid.UUID, actorID *uuid.UUID, actor string, amount int64) (*Withdrawal, error) {
	cfg := bpay.Load(ctx, s.db)
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, "bpay-withdraw:"+tenantID.String()); err != nil {
		return nil, err
	}
	var acc accountRow
	if err := tx.GetContext(ctx, &acc, `SELECT `+accountCols+` FROM tenant_bpay_accounts WHERE tenant_id = $1`, tenantID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, invalid("Daftarkan data penerima dana dulu")
		}
		return nil, err
	}
	if acc.Status != StatusVerified {
		return nil, invalid("Penarikan hanya bisa setelah data penerima dana terverifikasi")
	}
	if amount < cfg.MinWithdraw {
		return nil, invalid(fmt.Sprintf("Minimal penarikan Rp%s", rupiah(cfg.MinWithdraw)))
	}
	if acc.PendingNumber != "" {
		return nil, invalid("Tujuan cair baru sedang dicek, tunggu sebentar")
	}
	var active int
	if err := tx.GetContext(ctx, &active, `SELECT COUNT(*) FROM tenant_bpay_withdrawals
		WHERE tenant_id = $1 AND status IN ('requested','approved')`, tenantID); err != nil {
		return nil, err
	}
	if active > 0 {
		return nil, invalid("Masih ada penarikan yang sedang diproses")
	}
	// Dana QRIS langsung masuk rekening platform → seluruh saldo (termasuk
	// transaksi hari ini) boleh ditarik kapan saja, tak perlu tunggu H+1.
	bal, err := balanceWith(ctx, tx, tenantID, cfg.SettleCutoff(time.Now()))
	if err != nil {
		return nil, err
	}
	total := bal.Available + bal.Pending
	if amount > total {
		return nil, invalid(fmt.Sprintf("Saldo hanya Rp%s", rupiah(max64(total, 0))))
	}
	var id string
	if err := tx.GetContext(ctx, &id, `
		INSERT INTO tenant_bpay_withdrawals
			(tenant_id, amount, bank_name, bank_account_number, bank_account_name, requested_by, payout_type, period_end)
		VALUES ($1,$2,$3,$4,$5,$6,$7,NOW()) RETURNING id::text`,
		tenantID, amount, acc.BankName, acc.BankAccountNumber, acc.BankAccountName, actorID,
		payoutTypeOr(acc.PayoutType)); err != nil {
		return nil, err
	}
	if err := audit(ctx, tx, tenantID, actor, "withdrawal.requested", map[string]any{
		"withdrawal_id": id, "amount": amount, "bank": acc.BankName + " " + acc.BankAccountNumber,
	}); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tenantName, _, _ := s.repo.tenantMeta(ctx, tenantID)
	notifyOps(fmt.Sprintf("💸 *Tarik saldo Bookinaja Pay*\n%s minta cair Rp%s ke %s %s a.n. %s.\nTransfer lalu tandai dibayar.\n%s",
		tenantName, rupiah(amount), acc.BankName, acc.BankAccountNumber, acc.BankAccountName, adminLink(tenantID)))
	return s.getWithdrawal(ctx, id)
}

func (s *Service) getWithdrawal(ctx context.Context, id string) (*Withdrawal, error) {
	var w Withdrawal
	err := s.db.GetContext(ctx, &w, `SELECT `+withdrawalCols+`
		FROM tenant_bpay_withdrawals w JOIN tenants t ON t.id = w.tenant_id WHERE w.id = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &w, err
}

// CancelWithdrawal: tenant membatalkan penarikan yg belum diproses admin.
func (s *Service) CancelWithdrawal(ctx context.Context, tenantID uuid.UUID, actor, id string) error {
	res, err := s.db.ExecContext(ctx, `
		UPDATE tenant_bpay_withdrawals SET status = 'cancelled', updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2 AND status = 'requested'`, id, tenantID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return invalid("Penarikan ini sudah diproses dan tak bisa dibatalkan")
	}
	_ = audit(ctx, s.db, tenantID, actor, "withdrawal.cancelled", map[string]any{"withdrawal_id": id})
	return nil
}

func (s *Service) ListWithdrawals(ctx context.Context, tenantID *uuid.UUID, status string, limit int) ([]Withdrawal, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	q := `SELECT ` + withdrawalCols + ` FROM tenant_bpay_withdrawals w JOIN tenants t ON t.id = w.tenant_id WHERE 1=1`
	args := []any{}
	if tenantID != nil {
		args = append(args, *tenantID)
		q += fmt.Sprintf(` AND w.tenant_id = $%d`, len(args))
	}
	if st := strings.TrimSpace(status); st != "" {
		args = append(args, st)
		q += fmt.Sprintf(` AND w.status = $%d`, len(args))
	}
	args = append(args, limit)
	q += fmt.Sprintf(` ORDER BY w.requested_at DESC LIMIT $%d`, len(args))
	out := []Withdrawal{}
	if err := s.db.SelectContext(ctx, &out, q, args...); err != nil {
		return out, err
	}
	for i := range out {
		out[i].ProofURL = proofLink(ctx, out[i].ProofURL)
	}
	return out, nil
}

// ProcessWithdrawalReq = aksi admin pada penarikan.
type ProcessWithdrawalReq struct {
	TransferRef string `json:"transfer_ref"`
	ProofURL    string `json:"proof_url"`
	Reason      string `json:"reason"`
}

// ProcessWithdrawal: approve (requested→approved), paid (requested/approved→paid,
// tulis debit ledger), reject (requested/approved→rejected, saldo kembali).
func (s *Service) ProcessWithdrawal(ctx context.Context, id, action, by string, req ProcessWithdrawalReq) error {
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var w Withdrawal
	if err := tx.GetContext(ctx, &w, `SELECT id::text AS id, tenant_id::text AS tenant_id, amount, status,
			bank_name, bank_account_number, bank_account_name, requested_at, processed_by, processed_at,
			transfer_ref, proof_url, reason, '' AS tenant_name, '' AS tenant_slug
		FROM tenant_bpay_withdrawals WHERE id = $1 FOR UPDATE`, id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return invalid("penarikan tidak ditemukan")
		}
		return err
	}
	tenantID, _ := uuid.Parse(w.TenantID)
	switch action {
	case "approve":
		if w.Status != WStatusRequested {
			return invalid("hanya penarikan berstatus requested yang bisa disetujui")
		}
		if _, err := tx.ExecContext(ctx, `UPDATE tenant_bpay_withdrawals
			SET status = 'approved', processed_by = $2, processed_at = NOW(), updated_at = NOW() WHERE id = $1`, id, by); err != nil {
			return err
		}
	case "paid":
		if w.Status != WStatusRequested && w.Status != WStatusApproved {
			return invalid("penarikan ini tidak dalam antrean transfer")
		}
		if _, err := tx.ExecContext(ctx, `UPDATE tenant_bpay_withdrawals
			SET status = 'paid', processed_by = $2, processed_at = NOW(), transfer_ref = $3, proof_url = $4, updated_at = NOW()
			WHERE id = $1`, id, by, strings.TrimSpace(req.TransferRef), cleanProof(req.ProofURL)); err != nil {
			return err
		}
		// Debit ledger (idempoten per penarikan). net_amount = nominal ditransfer.
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO tenant_ledger_entries (tenant_id, source_type, source_id, source_ref, direction,
				gross_amount, platform_fee, provider_fee, net_amount, balance_after, status, dedupe_key, raw_payload)
			VALUES ($1, $2, $3, $4, 'debit', $5, 0, 0, $5, `+bpay.BalanceSQL("$1")+` - $5::bigint, 'settled', $6, $7::jsonb)
			ON CONFLICT (dedupe_key) DO NOTHING`,
			tenantID, LedgerSourcePayout, id, strings.TrimSpace(req.TransferRef), w.Amount,
			"bpay-payout:"+id, fmt.Sprintf(`{"bank":%q,"account":%q}`, w.BankName, w.BankAccountNumber)); err != nil {
			return err
		}
	case "reject":
		if w.Status != WStatusRequested && w.Status != WStatusApproved {
			return invalid("penarikan ini sudah selesai diproses")
		}
		if strings.TrimSpace(req.Reason) == "" {
			return invalid("alasan penolakan wajib diisi")
		}
		if _, err := tx.ExecContext(ctx, `UPDATE tenant_bpay_withdrawals
			SET status = 'rejected', processed_by = $2, processed_at = NOW(), reason = $3, updated_at = NOW()
			WHERE id = $1`, id, by, strings.TrimSpace(req.Reason)); err != nil {
			return err
		}
	default:
		return invalid("aksi tidak dikenal")
	}
	if err := audit(ctx, tx, tenantID, by, "withdrawal."+action, map[string]any{
		"withdrawal_id": id, "amount": w.Amount, "transfer_ref": req.TransferRef, "reason": req.Reason,
	}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	switch action {
	case "paid":
		s.notifyTenant(ctx, tenantID, "Dana sudah dikirim",
			fmt.Sprintf("Rp%s sudah dikirim ke %s •••%s a.n. %s.", rupiah(w.Amount), w.BankName, last4(w.BankAccountNumber), MaskName(w.BankAccountName)))
	case "reject":
		s.notifyTenant(ctx, tenantID, "Penarikan ditolak",
			fmt.Sprintf("Penarikan Rp%s ditolak: %s. Saldo kembali dan ikut pencairan otomatis.", rupiah(w.Amount), strings.TrimSpace(req.Reason)))
	}
	return nil
}

func (s *Service) AuditLog(ctx context.Context, tenantID uuid.UUID, limit int) ([]AuditEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	out := []AuditEvent{}
	err := s.db.SelectContext(ctx, &out, `SELECT id, actor, action, detail, created_at
		FROM tenant_bpay_audit WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2`, tenantID, limit)
	return out, err
}

// PlatformSummary = posisi dana Bookinaja Pay di seluruh tenant.
type PlatformSummary struct {
	TotalGross        int64 `db:"total_gross" json:"total_gross"`
	TotalMDR          int64 `db:"total_mdr" json:"total_mdr"`
	TotalFee          int64 `db:"total_fee" json:"total_fee"`
	TotalNet          int64 `db:"total_net" json:"total_net"`
	TotalPaidOut      int64 `db:"total_paid_out" json:"total_paid_out"`
	OwedToTenants     int64 `db:"-" json:"owed_to_tenants"` // net − paid out
	PendingWithdrawal int64 `db:"-" json:"pending_withdrawal"`
	PendingCount      int64 `db:"-" json:"pending_count"`
	AccountsToVerify  int64 `db:"-" json:"accounts_to_verify"`
	// Dampak bila program dimatikan: QR yang masih bisa dibayar & tenant aktif.
	OpenQR        int64 `db:"-" json:"open_qr"`
	ActiveTenants int64 `db:"-" json:"active_tenants"`
}

func (s *Service) PlatformSummary(ctx context.Context) (PlatformSummary, error) {
	var p PlatformSummary
	if err := s.db.GetContext(ctx, &p, `
		SELECT
			COALESCE(SUM(gross_amount) FILTER (WHERE direction = 'credit'), 0) AS total_gross,
			COALESCE(SUM(provider_fee) FILTER (WHERE direction = 'credit'), 0) AS total_mdr,
			COALESCE(SUM(platform_fee) FILTER (WHERE direction = 'credit'), 0) AS total_fee,
			COALESCE(SUM(net_amount) FILTER (WHERE direction = 'credit'), 0)   AS total_net,
			COALESCE(SUM(net_amount) FILTER (WHERE direction = 'debit'), 0)    AS total_paid_out
		FROM tenant_ledger_entries WHERE source_type LIKE 'bpay_%' AND status = 'settled'`); err != nil {
		return p, err
	}
	p.OwedToTenants = p.TotalNet - p.TotalPaidOut
	_ = s.db.GetContext(ctx, &p.PendingWithdrawal, `SELECT COALESCE(SUM(amount),0) FROM tenant_bpay_withdrawals WHERE status IN ('requested','approved')`)
	_ = s.db.GetContext(ctx, &p.PendingCount, `SELECT COUNT(*) FROM tenant_bpay_withdrawals WHERE status IN ('requested','approved')`)
	_ = s.db.GetContext(ctx, &p.AccountsToVerify, `SELECT COUNT(*) FROM tenant_bpay_accounts WHERE status = 'submitted'`)
	_ = s.db.GetContext(ctx, &p.OpenQR, `
		SELECT (SELECT COUNT(*) FROM sales_order_payment_attempts
		         WHERE method_code = $1 AND status = 'pending' AND expires_at > NOW())
		     + (SELECT COUNT(*) FROM booking_payment_attempts
		         WHERE method_code = $1 AND status = 'pending' AND expires_at > NOW())`, bpay.Method)
	_ = s.db.GetContext(ctx, &p.ActiveTenants, `SELECT COUNT(*) FROM tenant_bpay_accounts WHERE status = 'verified'`)
	return p, nil
}

func rupiah(n int64) string {
	s := fmt.Sprintf("%d", n)
	var b strings.Builder
	for i, c := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(c)
	}
	return b.String()
}

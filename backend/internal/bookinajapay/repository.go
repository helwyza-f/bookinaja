package bookinajapay

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/jmoiron/sqlx"
)

type Repository struct {
	db *sqlx.DB
}

func NewRepository(db *sqlx.DB) *Repository { return &Repository{db: db} }

const accountCols = `tenant_id::text AS tenant_id, status, owner_name, owner_nik_enc, owner_nik_last4,
	owner_phone, business_name, business_nib, business_address, bank_name,
	bank_account_number, bank_account_name, payout_type, pending_payout_type,
	pending_bank_name, pending_account_number, pending_submitted_at, terms_version, terms_accepted_at,
	submitted_at, verified_at, verified_by, rejection_reason, updated_at`

func (r *Repository) getAccount(ctx context.Context, tenantID uuid.UUID) (*accountRow, error) {
	var row accountRow
	err := r.db.GetContext(ctx, &row, `SELECT `+accountCols+` FROM tenant_bpay_accounts WHERE tenant_id = $1`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

func (r *Repository) upsertAccount(ctx context.Context, tenantID uuid.UUID, row accountRow, actor *uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO tenant_bpay_accounts (
			tenant_id, status, owner_name, owner_nik_enc, owner_nik_last4, owner_phone,
			business_name, business_nib, business_address, bank_name, bank_account_number,
			bank_account_name, terms_version, terms_accepted_at, terms_accepted_by,
			submitted_at, rejection_reason, payout_type, updated_at
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,NOW())
		ON CONFLICT (tenant_id) DO UPDATE SET
			status = EXCLUDED.status, owner_name = EXCLUDED.owner_name,
			owner_nik_enc = EXCLUDED.owner_nik_enc, owner_nik_last4 = EXCLUDED.owner_nik_last4,
			owner_phone = EXCLUDED.owner_phone, business_name = EXCLUDED.business_name,
			business_nib = EXCLUDED.business_nib, business_address = EXCLUDED.business_address,
			bank_name = EXCLUDED.bank_name, bank_account_number = EXCLUDED.bank_account_number,
			bank_account_name = EXCLUDED.bank_account_name, terms_version = EXCLUDED.terms_version,
			terms_accepted_at = EXCLUDED.terms_accepted_at,
			terms_accepted_by = COALESCE(EXCLUDED.terms_accepted_by, tenant_bpay_accounts.terms_accepted_by),
			submitted_at = EXCLUDED.submitted_at, rejection_reason = EXCLUDED.rejection_reason,
			payout_type = EXCLUDED.payout_type,
			verified_at = CASE WHEN EXCLUDED.status = 'verified' THEN tenant_bpay_accounts.verified_at ELSE NULL END,
			verified_by = CASE WHEN EXCLUDED.status = 'verified' THEN tenant_bpay_accounts.verified_by ELSE '' END,
			updated_at = NOW()`,
		tenantID, row.Status, row.OwnerName, row.OwnerNIKEnc, row.OwnerNIKLast4, row.OwnerPhone,
		row.BusinessName, row.BusinessNIB, row.BusinessAddress, row.BankName, row.BankAccountNumber,
		row.BankAccountName, row.TermsVersion, row.TermsAcceptedAt, actor,
		row.SubmittedAt, row.RejectionReason, payoutTypeOr(row.PayoutType))
	return err
}

func (r *Repository) setStatus(ctx context.Context, tenantID uuid.UUID, status, by, reason string) (bool, error) {
	res, err := r.db.ExecContext(ctx, `
		UPDATE tenant_bpay_accounts SET status = $2::text,
			verified_at = CASE WHEN $2::text = 'verified' THEN NOW() ELSE verified_at END,
			verified_by = CASE WHEN $2::text = 'verified' THEN $3::text ELSE verified_by END,
			rejection_reason = $4::text, updated_at = NOW()
		WHERE tenant_id = $1`, tenantID, status, by, reason)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// balance menghitung saldo dari ledger bpay_* (kredit net − debit). "Siap
// cair" = kredit sebelum cutoff (00.00 WIB hari ini) − yang sudah dicairkan;
// sisanya "diproses" (transaksi hari ini, cair besok).
func (r *Repository) balance(ctx context.Context, tenantID uuid.UUID, cfg bpay.Config) (Balance, error) {
	return balanceWith(ctx, r.db, tenantID, cfg.SettleCutoff(time.Now()))
}

// balanceWith bisa dipanggil dalam tx (pencairan mengunci per tenant dulu).
func balanceWith(ctx context.Context, q sqlx.QueryerContext, tenantID uuid.UUID, cutoff time.Time) (Balance, error) {
	var b Balance
	err := sqlx.GetContext(ctx, q, &b, `
		SELECT
			COALESCE(SUM(net_amount) FILTER (WHERE direction = 'credit' AND created_at < $3), 0)
			  - COALESCE(SUM(net_amount) FILTER (WHERE direction = 'debit'), 0)           AS available,
			COALESCE(SUM(net_amount) FILTER (WHERE direction = 'credit' AND created_at >= $3), 0) AS pending,
			COALESCE(SUM(gross_amount) FILTER (WHERE direction = 'credit'), 0)            AS total_gross,
			COALESCE(SUM(provider_fee) FILTER (WHERE direction = 'credit'), 0)            AS total_mdr,
			COALESCE(SUM(platform_fee) FILTER (WHERE direction = 'credit'), 0)            AS total_fee,
			COALESCE(SUM(net_amount) FILTER (WHERE direction = 'credit'), 0)              AS total_net,
			COALESCE(SUM(net_amount) FILTER (WHERE direction = 'debit'), 0)               AS total_payout,
			COUNT(*) FILTER (WHERE direction = 'credit')                                  AS tx_count
		FROM tenant_ledger_entries
		WHERE tenant_id = $1 AND source_type LIKE $2 AND status = 'settled'`,
		tenantID, "bpay_%", cutoff)
	if err != nil {
		return b, err
	}
	// Penarikan lama (API tenant) yg masih diproses mencadangkan saldo.
	if err := sqlx.GetContext(ctx, q, &b.Reserved, `
		SELECT COALESCE(SUM(amount), 0) FROM tenant_bpay_withdrawals
		WHERE tenant_id = $1 AND status IN ('requested','approved')`, tenantID); err != nil {
		return b, err
	}
	b.Available -= b.Reserved
	// Pencairan di luar jadwal bisa mencakup transaksi hari ini → "siap cair"
	// negatif; geser kelebihannya ke "diproses".
	if b.Available < 0 {
		b.Pending += b.Available
		b.Available = 0
		if b.Pending < 0 {
			b.Pending = 0
		}
	}
	return b, nil
}

// ledger = riwayat saldo terbaru (dengan label booking/pesanan).
func (r *Repository) ledger(ctx context.Context, tenantID uuid.UUID, limit, offset int) ([]LedgerItem, error) {
	items := []LedgerItem{}
	err := r.db.SelectContext(ctx, &items, `
		SELECT l.id::text AS id, l.source_type, l.source_id::text AS source_id, l.source_ref,
			l.direction, l.gross_amount, l.provider_fee, l.platform_fee, l.net_amount,
			l.status, l.payment_type, l.created_at,
			SUM(CASE WHEN l.direction = 'credit' THEN l.net_amount ELSE 0 END) OVER (ORDER BY l.created_at, l.id) AS cum_credit,
			CASE WHEN l.direction = 'credit' THEN COALESCE((SELECT SUM(r.gross_amount) FROM tenant_ledger_entries r
				WHERE r.tenant_id = l.tenant_id AND r.source_type = 'bpay_refund' AND r.source_ref = l.source_ref), 0)
			ELSE 0 END AS refunded,
			CASE WHEN l.source_type = 'bpay_refund' AND l.raw_payload->>'mode' = 'tenant_paid'
					THEN 'Refund dicatat (dibayar kasir) · ' || l.source_ref
				WHEN l.source_type = 'bpay_refund' THEN 'Refund ke pelanggan · ' || l.source_ref
				WHEN l.direction = 'debit' THEN 'Pencairan' ELSE `+ledgerLabelSQL+` END AS label
		FROM tenant_ledger_entries l
		WHERE l.tenant_id = $1 AND l.source_type LIKE 'bpay_%' AND l.status = 'settled'
		ORDER BY l.created_at DESC
		LIMIT $4 OFFSET $5`,
		tenantID, bpay.LedgerSourceBooking, bpay.LedgerSourceOrder, limit, offset)
	return items, err
}

// stats = ringkasan hari ini & bulan ini (zona WIB).
func (r *Repository) stats(ctx context.Context, tenantID uuid.UUID) (Stats, error) {
	var s Stats
	err := r.db.GetContext(ctx, &s, `
		WITH t AS (SELECT date_trunc('day', NOW() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta' AS d,
			date_trunc('month', NOW() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta' AS m)
		SELECT
			COALESCE(SUM(l.net_amount) FILTER (WHERE l.direction = 'credit' AND l.created_at >= t.d), 0) AS today_net,
			COUNT(*) FILTER (WHERE l.direction = 'credit' AND l.created_at >= t.d) AS today_count,
			COALESCE(SUM(l.gross_amount) FILTER (WHERE l.direction = 'credit' AND l.created_at >= t.m), 0) AS month_gross,
			COALESCE(SUM(l.net_amount) FILTER (WHERE l.direction = 'credit' AND l.created_at >= t.m), 0) AS month_net,
			COUNT(*) FILTER (WHERE l.direction = 'credit' AND l.created_at >= t.m) AS month_count,
			COALESCE(SUM(l.platform_fee + l.provider_fee) FILTER (WHERE l.direction = 'credit' AND l.created_at >= t.m), 0) AS month_fee,
			COALESCE(SUM(l.net_amount) FILTER (WHERE l.source_type = 'bpay_payout' AND l.created_at >= t.m), 0) AS month_paid_out,
			MAX(l.created_at) FILTER (WHERE l.source_type = 'bpay_payout') AS last_payout_at,
			COALESCE((SELECT p.net_amount FROM tenant_ledger_entries p WHERE p.tenant_id = $1 AND p.source_type = 'bpay_payout'
				AND p.status = 'settled' ORDER BY p.created_at DESC LIMIT 1), 0) AS last_payout_amount
		FROM t LEFT JOIN tenant_ledger_entries l ON l.tenant_id = $1 AND l.source_type LIKE 'bpay_%' AND l.status = 'settled'
		GROUP BY t.d, t.m`, tenantID)
	return s, err
}

type adminListRow struct {
	TenantName string `db:"tenant_name"`
	TenantSlug string `db:"tenant_slug"`
	accountRow
}

func (r *Repository) listAccounts(ctx context.Context, status string) ([]adminListRow, error) {
	rows := []adminListRow{}
	q := `SELECT t.name AS tenant_name, t.slug AS tenant_slug, a.tenant_id::text AS tenant_id, a.status,
		a.owner_name, a.owner_nik_enc, a.owner_nik_last4, a.owner_phone, a.business_name, a.business_nib,
		a.business_address, a.bank_name, a.bank_account_number, a.bank_account_name, a.payout_type,
		a.pending_payout_type, a.pending_bank_name, a.pending_account_number, a.pending_submitted_at, a.terms_version,
		a.terms_accepted_at, a.submitted_at, a.verified_at, a.verified_by, a.rejection_reason, a.updated_at
		FROM tenant_bpay_accounts a JOIN tenants t ON t.id = a.tenant_id`
	args := []any{}
	if status != "" {
		q += ` WHERE a.status = $1`
		args = append(args, status)
	}
	q += ` ORDER BY COALESCE(a.submitted_at, a.updated_at) DESC LIMIT 200`
	err := r.db.SelectContext(ctx, &rows, q, args...)
	return rows, err
}

func (r *Repository) tenantMeta(ctx context.Context, tenantID uuid.UUID) (name, slug string, err error) {
	var row struct {
		Name string `db:"name"`
		Slug string `db:"slug"`
	}
	err = r.db.GetContext(ctx, &row, `SELECT name, slug FROM tenants WHERE id = $1`, tenantID)
	return row.Name, row.Slug, err
}

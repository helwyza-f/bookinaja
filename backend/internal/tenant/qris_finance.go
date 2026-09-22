package tenant

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/qrissettings"
	"github.com/jmoiron/sqlx"
)

type BookinajaBalance struct {
	Available     int64  `json:"available"`
	Reserved      int64  `json:"reserved"`
	LedgerBalance int64  `json:"ledger_balance"`
	TotalPaidOut  int64  `json:"total_paid_out"`
	Currency      string `json:"currency"`
}

type BookinajaWithdrawal struct {
	ID              uuid.UUID  `db:"id" json:"id"`
	TenantID        uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	Amount          int64      `db:"amount" json:"amount"`
	Status          string     `db:"status" json:"status"`
	BankName        string     `db:"bank_name" json:"bank_name"`
	AccountName     string     `db:"account_name" json:"account_name"`
	AccountNumber   string     `db:"account_number" json:"account_number"`
	TenantNote      string     `db:"tenant_note" json:"tenant_note"`
	AdminNote       string     `db:"admin_note" json:"admin_note"`
	PayoutReference string     `db:"payout_reference" json:"payout_reference"`
	PayoutProofURL  string     `db:"payout_proof_url" json:"payout_proof_url"`
	RequestedBy     *uuid.UUID `db:"requested_by" json:"requested_by,omitempty"`
	ReviewedBy      string     `db:"reviewed_by" json:"reviewed_by"`
	RequestedAt     time.Time  `db:"requested_at" json:"requested_at"`
	ReviewedAt      *time.Time `db:"reviewed_at" json:"reviewed_at,omitempty"`
	PaidOutAt       *time.Time `db:"paid_out_at" json:"paid_out_at,omitempty"`
	CreatedAt       time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt       time.Time  `db:"updated_at" json:"updated_at"`
}

type BookinajaBalanceTransaction struct {
	ID               uuid.UUID `db:"id" json:"id"`
	SourceType       string    `db:"source_type" json:"source_type"`
	SourceID         uuid.UUID `db:"source_id" json:"source_id"`
	ReferenceCode    string    `db:"reference_code" json:"reference_code"`
	GrossAmount      int64     `db:"gross_amount" json:"gross_amount"`
	ProviderFee      int64     `db:"provider_fee" json:"provider_fee"`
	NetAmount        int64     `db:"net_amount" json:"net_amount"`
	SettlementStatus string    `db:"settlement_status" json:"settlement_status"`
	ReservedAmount   int64     `db:"reserved_amount" json:"reserved_amount"`
	PaidOutAmount    int64     `db:"paid_out_amount" json:"paid_out_amount"`
	CreatedAt        time.Time `db:"created_at" json:"created_at"`
}

type QRISServiceTerms struct {
	ID          uuid.UUID  `db:"id" json:"id"`
	Version     string     `db:"version" json:"version"`
	Title       string     `db:"title" json:"title"`
	ContentURL  string     `db:"content_url" json:"content_url"`
	ContentText string     `db:"content_text" json:"content_text"`
	ContentHash string     `db:"content_hash" json:"content_hash"`
	EffectiveAt time.Time  `db:"effective_at" json:"effective_at"`
	Accepted    bool       `db:"accepted" json:"accepted"`
	AcceptedAt  *time.Time `db:"accepted_at" json:"accepted_at,omitempty"`
}

func (r *Repository) GetBookinajaBalance(ctx context.Context, tenantID uuid.UUID) (BookinajaBalance, error) {
	var ledger, reserved, paid int64
	if err := r.db.GetContext(ctx, &ledger, `SELECT COALESCE(SUM(CASE WHEN direction='credit' THEN net_amount ELSE -net_amount END),0) FROM tenant_ledger_entries WHERE tenant_id=$1 AND status='settled' AND (payment_type='bookinaja_qris_static' OR dedupe_key LIKE 'bookinaja-qris-payout:%')`, tenantID); err != nil {
		return BookinajaBalance{}, err
	}
	if err := r.db.GetContext(ctx, &reserved, `SELECT COALESCE(SUM(amount),0) FROM tenant_balance_withdrawals WHERE tenant_id=$1 AND status IN ('pending','processing')`, tenantID); err != nil {
		return BookinajaBalance{}, err
	}
	if err := r.db.GetContext(ctx, &paid, `SELECT COALESCE(SUM(amount),0) FROM tenant_balance_withdrawals WHERE tenant_id=$1 AND status='paid_out'`, tenantID); err != nil {
		return BookinajaBalance{}, err
	}
	available := ledger - reserved
	if available < 0 {
		available = 0
	}
	return BookinajaBalance{Available: available, Reserved: reserved, LedgerBalance: ledger, TotalPaidOut: paid, Currency: "IDR"}, nil
}

func (r *Repository) ListBookinajaWithdrawals(ctx context.Context, tenantID uuid.UUID) ([]BookinajaWithdrawal, error) {
	var out []BookinajaWithdrawal
	err := r.db.SelectContext(ctx, &out, `SELECT * FROM tenant_balance_withdrawals WHERE tenant_id=$1 ORDER BY requested_at DESC`, tenantID)
	return out, err
}

func (r *Repository) ListBookinajaBalanceTransactions(ctx context.Context, tenantID uuid.UUID) ([]BookinajaBalanceTransaction, error) {
	var out []BookinajaBalanceTransaction
	err := r.db.SelectContext(ctx, &out, `SELECT r.id,r.source_type,r.source_id,r.reference_code,
		r.gross_amount,r.provider_fee,r.net_amount,r.settlement_status,r.created_at,
		COALESCE(SUM(CASE WHEN w.status IN ('pending','processing') THEN a.amount ELSE 0 END),0) reserved_amount,
		COALESCE(SUM(CASE WHEN w.status='paid_out' THEN a.amount ELSE 0 END),0) paid_out_amount
		FROM platform_payment_reconciliations r
		LEFT JOIN tenant_balance_withdrawal_allocations a ON a.reconciliation_id=r.id
		LEFT JOIN tenant_balance_withdrawals w ON w.id=a.withdrawal_id
		WHERE r.tenant_id=$1 AND r.status='verified'
		GROUP BY r.id ORDER BY r.reviewed_at DESC,r.created_at DESC`, tenantID)
	return out, err
}

func (r *Repository) CreateBookinajaWithdrawal(ctx context.Context, tenantID, actorID uuid.UUID, amount int64, note string) (BookinajaWithdrawal, error) {
	if amount <= 0 {
		return BookinajaWithdrawal{}, errors.New("nominal penarikan harus lebih besar dari nol")
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return BookinajaWithdrawal{}, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, tenantID.String()); err != nil {
		return BookinajaWithdrawal{}, err
	}
	var bank, account, number string
	if err = tx.QueryRowContext(ctx, `SELECT COALESCE(payout_bank_name,''),COALESCE(payout_account_name,''),COALESCE(payout_account_number,'') FROM tenants WHERE id=$1`, tenantID).Scan(&bank, &account, &number); err != nil {
		return BookinajaWithdrawal{}, err
	}
	if strings.TrimSpace(bank) == "" || strings.TrimSpace(account) == "" || strings.TrimSpace(number) == "" {
		return BookinajaWithdrawal{}, errors.New("lengkapi rekening payout QRIS Bookinaja terlebih dahulu")
	}
	var ledger, reserved int64
	if err = tx.GetContext(ctx, &ledger, `SELECT COALESCE(SUM(CASE WHEN direction='credit' THEN net_amount ELSE -net_amount END),0) FROM tenant_ledger_entries WHERE tenant_id=$1 AND status='settled' AND (payment_type='bookinaja_qris_static' OR dedupe_key LIKE 'bookinaja-qris-payout:%')`, tenantID); err != nil {
		return BookinajaWithdrawal{}, err
	}
	if err = tx.GetContext(ctx, &reserved, `SELECT COALESCE(SUM(amount),0) FROM tenant_balance_withdrawals WHERE tenant_id=$1 AND status IN ('pending','processing')`, tenantID); err != nil {
		return BookinajaWithdrawal{}, err
	}
	if amount > ledger-reserved {
		return BookinajaWithdrawal{}, errors.New("saldo tersedia tidak mencukupi")
	}
	w := BookinajaWithdrawal{ID: uuid.New(), TenantID: tenantID, Amount: amount, Status: "pending", BankName: bank, AccountName: account, AccountNumber: number, TenantNote: strings.TrimSpace(note), RequestedBy: &actorID, RequestedAt: time.Now().UTC(), CreatedAt: time.Now().UTC(), UpdatedAt: time.Now().UTC()}
	if err = r.insertWithdrawalWithAllocation(ctx, tx, w, "tenant_owner", actorID.String()); err != nil {
		return BookinajaWithdrawal{}, err
	}
	if err = tx.Commit(); err != nil {
		return BookinajaWithdrawal{}, err
	}
	return w, nil
}

// insertWithdrawalWithAllocation menyimpan baris withdrawal, mengalokasikan
// saldo dari rekonsiliasi terverifikasi secara FIFO (tertua dulu), lalu
// mencatat audit. Dipakai baik oleh pengajuan manual tenant maupun auto-tarik
// sistem. Pemanggil bertanggung jawab atas advisory-lock + cek saldo.
func (r *Repository) insertWithdrawalWithAllocation(ctx context.Context, tx *sqlx.Tx, w BookinajaWithdrawal, auditActorType, auditActorID string) error {
	if _, err := tx.NamedExecContext(ctx, `INSERT INTO tenant_balance_withdrawals(id,tenant_id,amount,status,bank_name,account_name,account_number,tenant_note,requested_by,requested_at,created_at,updated_at) VALUES(:id,:tenant_id,:amount,:status,:bank_name,:account_name,:account_number,:tenant_note,:requested_by,:requested_at,:created_at,:updated_at)`, w); err != nil {
		return err
	}
	remaining := w.Amount
	type availableReconciliation struct {
		ID        uuid.UUID `db:"id"`
		Available int64     `db:"available"`
	}
	var credits []availableReconciliation
	if err := tx.SelectContext(ctx, &credits, `SELECT r.id,
		r.net_amount-COALESCE(SUM(CASE WHEN aw.status IN ('pending','processing','paid_out') THEN a.amount ELSE 0 END),0) available
		FROM platform_payment_reconciliations r
		LEFT JOIN tenant_balance_withdrawal_allocations a ON a.reconciliation_id=r.id
		LEFT JOIN tenant_balance_withdrawals aw ON aw.id=a.withdrawal_id
		WHERE r.tenant_id=$1 AND r.status='verified'
		GROUP BY r.id,r.net_amount HAVING r.net_amount-COALESCE(SUM(CASE WHEN aw.status IN ('pending','processing','paid_out') THEN a.amount ELSE 0 END),0)>0
		ORDER BY MIN(r.reviewed_at) ASC,MIN(r.created_at) ASC`, w.TenantID); err != nil {
		return err
	}
	for _, credit := range credits {
		if remaining == 0 {
			break
		}
		allocated := credit.Available
		if allocated > remaining {
			allocated = remaining
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO tenant_balance_withdrawal_allocations(withdrawal_id,reconciliation_id,amount) VALUES($1,$2,$3)`, w.ID, credit.ID, allocated); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE platform_payment_reconciliations SET settlement_status='held_for_withdrawal',updated_at=NOW() WHERE id=$1`, credit.ID); err != nil {
			return err
		}
		remaining -= allocated
	}
	if remaining != 0 {
		return errors.New("alokasi saldo rekonsiliasi tidak mencukupi")
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO qris_financial_audit_events(id,tenant_id,actor_type,actor_id,event_type,resource_type,resource_id,metadata)
		VALUES($1,$2,$3,$4,'balance.withdrawal_requested','withdrawal',$5,jsonb_build_object('amount',$6::bigint))`,
		uuid.New(), w.TenantID, auditActorType, auditActorID, w.ID, w.Amount); err != nil {
		return err
	}
	return nil
}

func (r *Repository) CancelBookinajaWithdrawal(ctx context.Context, tenantID, id uuid.UUID) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var amount int64
	err = tx.GetContext(ctx, &amount, `UPDATE tenant_balance_withdrawals SET status='cancelled',updated_at=NOW() WHERE id=$1 AND tenant_id=$2 AND status='pending' RETURNING amount`, id, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return errors.New("withdrawal tidak dapat dibatalkan")
	}
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE platform_payment_reconciliations r SET settlement_status=CASE
		WHEN EXISTS(SELECT 1 FROM tenant_balance_withdrawal_allocations a JOIN tenant_balance_withdrawals w ON w.id=a.withdrawal_id WHERE a.reconciliation_id=r.id AND w.status IN ('pending','processing')) THEN 'held_for_withdrawal'
		WHEN EXISTS(SELECT 1 FROM tenant_balance_withdrawal_allocations a JOIN tenant_balance_withdrawals w ON w.id=a.withdrawal_id WHERE a.reconciliation_id=r.id AND w.status='paid_out') THEN 'paid_out'
		ELSE 'available' END,updated_at=NOW()
		WHERE r.id IN (SELECT reconciliation_id FROM tenant_balance_withdrawal_allocations WHERE withdrawal_id=$1)`, id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO qris_financial_audit_events(id,tenant_id,actor_type,actor_id,event_type,resource_type,resource_id,metadata)
		VALUES($1,$2,'tenant_owner','','balance.withdrawal_cancelled','withdrawal',$3,jsonb_build_object('amount',$4::bigint))`,
		uuid.New(), tenantID, id, amount); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *Repository) GetActiveQRISTerms(ctx context.Context, tenantID uuid.UUID) (*QRISServiceTerms, error) {
	var item QRISServiceTerms
	err := r.db.GetContext(ctx, &item, `SELECT q.id,q.version,q.title,q.content_url,q.content_text,q.content_hash,q.effective_at,(c.id IS NOT NULL AND c.revoked_at IS NULL) accepted,c.accepted_at FROM qris_service_terms q LEFT JOIN tenant_qris_service_consents c ON c.terms_id=q.id AND c.tenant_id=$1 WHERE q.is_active=TRUE LIMIT 1`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &item, err
}

func (r *Repository) AcceptActiveQRISTerms(ctx context.Context, tenantID, actorID uuid.UUID, acceptance, ip, userAgent string) (*QRISServiceTerms, error) {
	terms, err := r.GetActiveQRISTerms(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if terms == nil {
		return nil, errors.New("Terms & Conditions QRIS Bookinaja belum diterbitkan")
	}
	if strings.TrimSpace(acceptance) == "" {
		return nil, errors.New("persetujuan wajib diberikan")
	}
	_, err = r.db.ExecContext(ctx, `INSERT INTO tenant_qris_service_consents(id,tenant_id,terms_id,accepted_by,accepted_at,ip_address,user_agent,acceptance_text) VALUES($1,$2,$3,$4,NOW(),$5,$6,$7) ON CONFLICT(tenant_id,terms_id) DO UPDATE SET accepted_by=EXCLUDED.accepted_by,accepted_at=NOW(),ip_address=EXCLUDED.ip_address,user_agent=EXCLUDED.user_agent,acceptance_text=EXCLUDED.acceptance_text,revoked_at=NULL`, uuid.New(), tenantID, terms.ID, actorID, ip, userAgent, strings.TrimSpace(acceptance))
	if err != nil {
		return nil, err
	}
	return r.GetActiveQRISTerms(ctx, tenantID)
}

func (r *Repository) HasActiveQRISConsent(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	var ok bool
	err := r.db.GetContext(ctx, &ok, `SELECT EXISTS(SELECT 1 FROM qris_service_terms q JOIN tenant_qris_service_consents c ON c.terms_id=q.id AND c.tenant_id=$1 AND c.revoked_at IS NULL WHERE q.is_active=TRUE)`, tenantID)
	return ok, err
}

func (r *Repository) HasPayoutAccount(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	var ok bool
	err := r.db.GetContext(ctx, &ok, `SELECT COALESCE(payout_bank_name,'')<>'' AND COALESCE(payout_account_name,'')<>'' AND COALESCE(payout_account_number,'')<>'' FROM tenants WHERE id=$1`, tenantID)
	return ok, err
}

func (r *Repository) HasBookinajaQRISAsset(ctx context.Context) (bool, error) {
	setting, err := qrissettings.Get(ctx, r.db)
	return strings.TrimSpace(setting.ImageURL) != "", err
}

func (r *Repository) GetBookinajaPayoutAccount(ctx context.Context, tenantID uuid.UUID) (TenantReferralPayoutSettings, error) {
	var out TenantReferralPayoutSettings
	err := r.db.GetContext(ctx, &out, `SELECT COALESCE(referral_code,'') referral_code,COALESCE(payout_bank_name,'') payout_bank_name,COALESCE(payout_account_name,'') payout_account_name,COALESCE(payout_account_number,'') payout_account_number,COALESCE(payout_whatsapp,'') payout_whatsapp FROM tenants WHERE id=$1`, tenantID)
	return out, err
}

func (r *Repository) UpdateBookinajaPayoutAccount(ctx context.Context, tenantID, actorID uuid.UUID, bank, name, number string) (TenantReferralPayoutSettings, error) {
	bank, name, number = strings.TrimSpace(bank), strings.TrimSpace(name), strings.TrimSpace(number)
	if bank == "" || name == "" || number == "" {
		return TenantReferralPayoutSettings{}, errors.New("bank, nama pemilik, dan nomor rekening wajib diisi")
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return TenantReferralPayoutSettings{}, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `UPDATE tenants SET payout_bank_name=$2,payout_account_name=$3,payout_account_number=$4,updated_at=NOW() WHERE id=$1`, tenantID, bank, name, number); err != nil {
		return TenantReferralPayoutSettings{}, err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO qris_financial_audit_events(id,tenant_id,actor_type,actor_id,event_type,resource_type,resource_id,metadata) VALUES($1,$2,'tenant_owner',$3,'payout_account.updated','tenant',$2,jsonb_build_object('bank_name',$4::text,'account_name',$5::text))`, uuid.New(), tenantID, actorID.String(), bank, name)
	if err != nil {
		return TenantReferralPayoutSettings{}, err
	}
	if err = tx.Commit(); err != nil {
		return TenantReferralPayoutSettings{}, err
	}
	return r.GetBookinajaPayoutAccount(ctx, tenantID)
}

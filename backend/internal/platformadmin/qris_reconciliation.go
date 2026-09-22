package platformadmin

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

type PaymentReconciliation struct {
	ID                 uuid.UUID  `db:"id" json:"id"`
	TenantID           uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	TenantName         string     `db:"tenant_name" json:"tenant_name"`
	TenantSlug         string     `db:"tenant_slug" json:"tenant_slug"`
	SourceType         string     `db:"source_type" json:"source_type"`
	SourceID           uuid.UUID  `db:"source_id" json:"source_id"`
	PaymentAttemptID   uuid.UUID  `db:"payment_attempt_id" json:"payment_attempt_id"`
	Provider           string     `db:"provider" json:"provider"`
	ReferenceCode      string     `db:"reference_code" json:"reference_code"`
	GrossAmount        int64      `db:"gross_amount" json:"gross_amount"`
	ProviderFee        int64      `db:"provider_fee" json:"provider_fee"`
	ProviderFeeRateBPS int        `db:"provider_fee_rate_bps" json:"provider_fee_rate_bps"`
	PlatformFee        int64      `db:"platform_fee" json:"platform_fee"`
	NetAmount          int64      `db:"net_amount" json:"net_amount"`
	Currency           string     `db:"currency" json:"currency"`
	Status             string     `db:"status" json:"status"`
	SettlementStatus   string     `db:"settlement_status" json:"settlement_status"`
	ProofURL           string     `db:"proof_url" json:"proof_url"`
	PayerNote          string     `db:"payer_note" json:"payer_note"`
	ReviewNote         string     `db:"review_note" json:"review_note"`
	ReviewedBy         string     `db:"reviewed_by" json:"reviewed_by"`
	ReviewedAt         *time.Time `db:"reviewed_at" json:"reviewed_at,omitempty"`
	CreatedAt          time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt          time.Time  `db:"updated_at" json:"updated_at"`
}

type BalanceWithdrawal struct {
	ID              uuid.UUID  `db:"id" json:"id"`
	TenantID        uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	TenantName      string     `db:"tenant_name" json:"tenant_name"`
	TenantSlug      string     `db:"tenant_slug" json:"tenant_slug"`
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

type ReconciliationPage struct {
	Items    []PaymentReconciliation `json:"items"`
	Page     int                     `json:"page"`
	PageSize int                     `json:"page_size"`
	Total    int64                   `json:"total"`
}

type WithdrawalPage struct {
	Items    []BalanceWithdrawal `json:"items"`
	Page     int                 `json:"page"`
	PageSize int                 `json:"page_size"`
	Total    int64               `json:"total"`
}

func normalizePlatformPage(page, pageSize int) (int, int, int) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 25
	}
	if pageSize > 200 {
		pageSize = 200
	}
	return page, pageSize, (page - 1) * pageSize
}

type QRISTermsVersion struct {
	ID          uuid.UUID `db:"id" json:"id"`
	Version     string    `db:"version" json:"version"`
	Title       string    `db:"title" json:"title"`
	ContentURL  string    `db:"content_url" json:"content_url"`
	ContentText string    `db:"content_text" json:"content_text"`
	ContentHash string    `db:"content_hash" json:"content_hash"`
	IsActive    bool      `db:"is_active" json:"is_active"`
	EffectiveAt time.Time `db:"effective_at" json:"effective_at"`
	CreatedAt   time.Time `db:"created_at" json:"created_at"`
}

func (r *Repository) ListQRISTerms(ctx context.Context) ([]QRISTermsVersion, error) {
	var out []QRISTermsVersion
	err := r.db.SelectContext(ctx, &out, `SELECT * FROM qris_service_terms ORDER BY effective_at DESC`)
	return out, err
}

// PublishQRISTerms menerbitkan versi T&C baru. Isi berupa teks (content_text)
// yang diedit di admin; content_url opsional (dokumen pendukung). content_hash
// diturunkan dari teks agar integritas versi terjaga.
func (r *Repository) PublishQRISTerms(ctx context.Context, version, title, url, text string, effectiveAt time.Time) (QRISTermsVersion, error) {
	version, title, url, text = strings.TrimSpace(version), strings.TrimSpace(title), strings.TrimSpace(url), strings.TrimSpace(text)
	if version == "" || title == "" || text == "" {
		return QRISTermsVersion{}, errors.New("version, title, dan isi Terms & Conditions wajib diisi")
	}
	sum := sha256.Sum256([]byte(text))
	hash := hex.EncodeToString(sum[:])
	if effectiveAt.IsZero() {
		effectiveAt = time.Now().UTC()
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return QRISTermsVersion{}, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `UPDATE qris_service_terms SET is_active=FALSE WHERE is_active=TRUE`); err != nil {
		return QRISTermsVersion{}, err
	}
	item := QRISTermsVersion{ID: uuid.New(), Version: version, Title: title, ContentURL: url, ContentText: text, ContentHash: hash, IsActive: true, EffectiveAt: effectiveAt, CreatedAt: time.Now().UTC()}
	_, err = tx.NamedExecContext(ctx, `INSERT INTO qris_service_terms(id,version,title,content_url,content_text,content_hash,is_active,effective_at,created_at) VALUES(:id,:version,:title,:content_url,:content_text,:content_hash,:is_active,:effective_at,:created_at)`, item)
	if err != nil {
		return QRISTermsVersion{}, err
	}
	// Versi legal baru memerlukan persetujuan ulang. Nonaktifkan metode agar
	// tidak tetap tampil kepada customer dengan consent versi lama.
	if _, err = tx.ExecContext(ctx, `UPDATE tenant_payment_methods SET is_active=FALSE,updated_at=NOW() WHERE code='bookinaja_qris_static' AND is_active=TRUE`); err != nil {
		return QRISTermsVersion{}, err
	}
	if err = tx.Commit(); err != nil {
		return QRISTermsVersion{}, err
	}
	return item, nil
}

func (r *Repository) ListPaymentReconciliations(ctx context.Context, status, settlementStatus, tenantID string, page, pageSize int) (ReconciliationPage, error) {
	page, pageSize, offset := normalizePlatformPage(page, pageSize)
	where := []string{"1=1"}
	args := []any{}
	add := func(value any) string { args = append(args, value); return fmt.Sprintf("$%d", len(args)) }
	if v := strings.TrimSpace(status); v != "" {
		where = append(where, "r.status = "+add(v))
	}
	if v := strings.TrimSpace(settlementStatus); v != "" {
		where = append(where, "r.settlement_status = "+add(v))
	}
	if v := strings.TrimSpace(tenantID); v != "" {
		where = append(where, "r.tenant_id::text = "+add(v))
	}
	clause := strings.Join(where, " AND ")
	var total int64
	if err := r.db.GetContext(ctx, &total, "SELECT COUNT(*) FROM platform_payment_reconciliations r WHERE "+clause, args...); err != nil {
		return ReconciliationPage{}, err
	}
	limitArg, offsetArg := add(pageSize), add(offset)
	var items []PaymentReconciliation
	query := `SELECT r.*, t.name AS tenant_name, t.slug AS tenant_slug
		FROM platform_payment_reconciliations r JOIN tenants t ON t.id=r.tenant_id
		WHERE ` + clause + ` ORDER BY r.created_at DESC LIMIT ` + limitArg + ` OFFSET ` + offsetArg
	if err := r.db.SelectContext(ctx, &items, query, args...); err != nil {
		return ReconciliationPage{}, err
	}
	return ReconciliationPage{Items: items, Page: page, PageSize: pageSize, Total: total}, nil
}

func (r *Repository) GetPaymentReconciliation(ctx context.Context, id uuid.UUID) (PaymentReconciliation, error) {
	var item PaymentReconciliation
	err := r.db.GetContext(ctx, &item, `SELECT r.*, t.name tenant_name, t.slug tenant_slug
		FROM platform_payment_reconciliations r JOIN tenants t ON t.id=r.tenant_id WHERE r.id=$1`, id)
	return item, err
}

func (r *Repository) GetPaymentReconciliationForUpdate(ctx context.Context, tx *sqlx.Tx, id uuid.UUID) (PaymentReconciliation, error) {
	var item PaymentReconciliation
	err := tx.GetContext(ctx, &item, `SELECT r.*, '' tenant_name, '' tenant_slug
		FROM platform_payment_reconciliations r WHERE r.id=$1 FOR UPDATE`, id)
	return item, err
}

func (r *Repository) FinalizePaymentReconciliation(ctx context.Context, id uuid.UUID, approve bool, actor, note string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	item, err := r.GetPaymentReconciliationForUpdate(ctx, tx, id)
	if err != nil {
		return err
	}
	if err = r.FinalizePaymentReconciliationTx(ctx, tx, item, approve, actor, note); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *Repository) FinalizePaymentReconciliationTx(ctx context.Context, tx *sqlx.Tx, item PaymentReconciliation, approve bool, actor, note string) error {
	if item.Status != "awaiting_platform_verification" && item.Status != "needs_review" {
		return errors.New("rekonsiliasi sudah diproses")
	}
	status, settlement := "rejected", "cancelled"
	if approve {
		status, settlement = "verified", "available"
		if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, item.TenantID.String()); err != nil {
			return err
		}
		var balance int64
		if err := tx.GetContext(ctx, &balance, `SELECT COALESCE(SUM(CASE WHEN direction='credit' THEN net_amount ELSE -net_amount END),0) FROM tenant_ledger_entries WHERE tenant_id=$1 AND status='settled' AND (payment_type='bookinaja_qris_static' OR dedupe_key LIKE 'bookinaja-qris-payout:%')`, item.TenantID); err != nil {
			return err
		}
		balance += item.NetAmount
		dedupe := "bookinaja-qris-credit:" + item.PaymentAttemptID.String()
		if _, err := tx.ExecContext(ctx, `INSERT INTO tenant_ledger_entries (
			id,tenant_id,source_type,source_id,source_ref,transaction_status,payment_type,direction,
			gross_amount,provider_fee,platform_fee,net_amount,balance_after,status,dedupe_key,raw_payload,created_at,updated_at
		) VALUES ($1,$2,$3,$4,$5,'settlement','bookinaja_qris_static','credit',$6,$7,$8,$9,$10,'settled',$11,
			jsonb_build_object('reconciliation_id',$12::text,'fee_rate_bps',$13::int),NOW(),NOW()) ON CONFLICT (dedupe_key) DO NOTHING`,
			uuid.New(), item.TenantID, map[bool]string{true: "booking_payment", false: "sales_order_payment"}[item.SourceType == "booking"], item.SourceID,
			item.ReferenceCode, item.GrossAmount, item.ProviderFee, item.PlatformFee, item.NetAmount, balance, dedupe, item.ID, item.ProviderFeeRateBPS); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `UPDATE platform_payment_reconciliations SET status=$2, settlement_status=$3,
		review_note=$4, reviewed_by=$5, reviewed_at=NOW(), updated_at=NOW() WHERE id=$1`, item.ID, status, settlement, strings.TrimSpace(note), strings.TrimSpace(actor))
	if err != nil {
		return err
	}
	eventType := "reconciliation.rejected"
	if approve {
		eventType = "reconciliation.verified"
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO qris_financial_audit_events(id,tenant_id,actor_type,actor_id,event_type,resource_type,resource_id,metadata)
		VALUES($1,$2,'platform_admin',$3,$4,'reconciliation',$5,jsonb_build_object('net_amount',$6::bigint,'note',$7::text))`,
		uuid.New(), item.TenantID, reconciliationActor(actor), eventType, item.ID, item.NetAmount, strings.TrimSpace(note)); err != nil {
		return err
	}
	return nil
}

func (r *Repository) MarkReconciliationNeedsReview(ctx context.Context, id uuid.UUID, actor, note string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var tenantID uuid.UUID
	err = tx.GetContext(ctx, &tenantID, `UPDATE platform_payment_reconciliations SET status='needs_review', review_note=$2, reviewed_by=$3, reviewed_at=NOW(), updated_at=NOW()
		WHERE id=$1 AND status='awaiting_platform_verification' RETURNING tenant_id`, id, strings.TrimSpace(note), strings.TrimSpace(actor))
	if errors.Is(err, sql.ErrNoRows) {
		return errors.New("rekonsiliasi sudah diproses")
	}
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO qris_financial_audit_events(id,tenant_id,actor_type,actor_id,event_type,resource_type,resource_id,metadata)
		VALUES($1,$2,'platform_admin',$3,'reconciliation.needs_review','reconciliation',$4,jsonb_build_object('note',$5::text))`,
		uuid.New(), tenantID, reconciliationActor(actor), id, strings.TrimSpace(note)); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *Repository) ListBalanceWithdrawals(ctx context.Context, status string, page, pageSize int) (WithdrawalPage, error) {
	page, pageSize, offset := normalizePlatformPage(page, pageSize)
	where, args := "1=1", []any{}
	if strings.TrimSpace(status) != "" {
		where = "w.status=$1"
		args = append(args, strings.TrimSpace(status))
	}
	var total int64
	if err := r.db.GetContext(ctx, &total, "SELECT COUNT(*) FROM tenant_balance_withdrawals w WHERE "+where, args...); err != nil {
		return WithdrawalPage{}, err
	}
	args = append(args, pageSize, offset)
	li, oi := len(args)-1, len(args)
	var items []BalanceWithdrawal
	q := fmt.Sprintf(`SELECT w.*,t.name tenant_name,t.slug tenant_slug FROM tenant_balance_withdrawals w JOIN tenants t ON t.id=w.tenant_id WHERE %s ORDER BY w.requested_at ASC LIMIT $%d OFFSET $%d`, where, li, oi)
	if err := r.db.SelectContext(ctx, &items, q, args...); err != nil {
		return WithdrawalPage{}, err
	}
	return WithdrawalPage{Items: items, Page: page, PageSize: pageSize, Total: total}, nil
}

func (r *Repository) GetBalanceWithdrawal(ctx context.Context, id uuid.UUID) (BalanceWithdrawal, error) {
	var item BalanceWithdrawal
	err := r.db.GetContext(ctx, &item, `SELECT w.*,t.name tenant_name,t.slug tenant_slug FROM tenant_balance_withdrawals w JOIN tenants t ON t.id=w.tenant_id WHERE w.id=$1`, id)
	return item, err
}

func (r *Repository) UpdateBalanceWithdrawal(ctx context.Context, id uuid.UUID, action, actor, note, reference, proofURL string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var w BalanceWithdrawal
	if err := tx.GetContext(ctx, &w, `SELECT w.*,'' tenant_name,'' tenant_slug FROM tenant_balance_withdrawals w WHERE id=$1 FOR UPDATE`, id); err != nil {
		return err
	}
	switch action {
	case "process":
		if w.Status != "pending" {
			return errors.New("withdrawal tidak lagi pending")
		}
		_, err = tx.ExecContext(ctx, `UPDATE tenant_balance_withdrawals SET status='processing',admin_note=$2,reviewed_by=$3,reviewed_at=NOW(),updated_at=NOW() WHERE id=$1`, id, note, actor)
	case "reject":
		if w.Status != "pending" && w.Status != "processing" {
			return errors.New("withdrawal sudah diproses")
		}
		_, err = tx.ExecContext(ctx, `UPDATE tenant_balance_withdrawals SET status='rejected',admin_note=$2,reviewed_by=$3,reviewed_at=NOW(),updated_at=NOW() WHERE id=$1`, id, note, actor)
	case "payout":
		if w.Status != "processing" {
			return errors.New("withdrawal harus berstatus processing")
		}
		if strings.TrimSpace(proofURL) == "" {
			return errors.New("bukti transfer wajib diunggah")
		}
		// Referensi opsional; bila kosong pakai referensi sistem agar ledger
		// dan riwayat payout tetap punya penanda yang bisa dilacak.
		if strings.TrimSpace(reference) == "" {
			reference = "PAYOUT-" + strings.ToUpper(w.ID.String()[:8])
		}
		if _, err = tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, w.TenantID.String()); err != nil {
			return err
		}
		var balance int64
		if err = tx.GetContext(ctx, &balance, `SELECT COALESCE(SUM(CASE WHEN direction='credit' THEN net_amount ELSE -net_amount END),0) FROM tenant_ledger_entries WHERE tenant_id=$1 AND status='settled' AND (payment_type='bookinaja_qris_static' OR dedupe_key LIKE 'bookinaja-qris-payout:%')`, w.TenantID); err != nil {
			return err
		}
		if balance < w.Amount {
			return errors.New("saldo tenant tidak mencukupi")
		}
		balance -= w.Amount
		dedupe := "bookinaja-qris-payout:" + w.ID.String()
		_, err = tx.ExecContext(ctx, `INSERT INTO tenant_ledger_entries(id,tenant_id,source_type,source_id,source_ref,transaction_status,payment_type,direction,gross_amount,platform_fee,net_amount,balance_after,status,dedupe_key,raw_payload,created_at,updated_at)
			VALUES($1,$2,'payout',$3,$4,'settlement','bank_transfer','debit',$5,0,$5,$6,'settled',$7,jsonb_build_object('withdrawal_id',$8::text),NOW(),NOW()) ON CONFLICT(dedupe_key) DO NOTHING`, uuid.New(), w.TenantID, w.ID, reference, w.Amount, balance, dedupe, w.ID.String())
		if err == nil {
			_, err = tx.ExecContext(ctx, `UPDATE tenant_balance_withdrawals SET status='paid_out',admin_note=$2,reviewed_by=$3,payout_reference=$4,payout_proof_url=$5,reviewed_at=COALESCE(reviewed_at,NOW()),paid_out_at=NOW(),updated_at=NOW() WHERE id=$1`, id, note, actor, reference, proofURL)
		}
	default:
		return errors.New("aksi withdrawal tidak dikenal")
	}
	if err != nil {
		return err
	}
	if action == "reject" || action == "payout" {
		if _, err = tx.ExecContext(ctx, `UPDATE platform_payment_reconciliations r SET settlement_status=CASE
			WHEN EXISTS(SELECT 1 FROM tenant_balance_withdrawal_allocations a JOIN tenant_balance_withdrawals aw ON aw.id=a.withdrawal_id WHERE a.reconciliation_id=r.id AND aw.status IN ('pending','processing')) THEN 'held_for_withdrawal'
			WHEN EXISTS(SELECT 1 FROM tenant_balance_withdrawal_allocations a JOIN tenant_balance_withdrawals aw ON aw.id=a.withdrawal_id WHERE a.reconciliation_id=r.id AND aw.status='paid_out') THEN 'paid_out'
			ELSE 'available' END,updated_at=NOW()
			WHERE r.id IN (SELECT reconciliation_id FROM tenant_balance_withdrawal_allocations WHERE withdrawal_id=$1)`, id); err != nil {
			return err
		}
	}
	auditEvent := map[string]string{"reject": "balance.withdrawal_rejected", "payout": "balance.withdrawal_paid_out"}[action]
	if auditEvent != "" {
		if _, err = tx.ExecContext(ctx, `INSERT INTO qris_financial_audit_events(id,tenant_id,actor_type,actor_id,event_type,resource_type,resource_id,metadata)
			VALUES($1,$2,'platform_admin',$3,$4,'withdrawal',$5,jsonb_build_object('amount',$6::bigint,'reference',$7::text))`,
			uuid.New(), w.TenantID, reconciliationActor(actor), auditEvent, id, w.Amount, strings.TrimSpace(reference)); err != nil {
			return err
		}
	}
	return tx.Commit()
}

type BookingPlatformVerifier interface {
	PlatformVerifyManualBookingPaymentTx(context.Context, *sqlx.Tx, uuid.UUID, uuid.UUID, bool, string, string) (func(), error)
}
type SalesPlatformVerifier interface {
	PlatformVerifyManualPaymentTx(context.Context, *sqlx.Tx, uuid.UUID, uuid.UUID, bool, string, string) (func(), error)
}

func reconciliationActor(v string) string {
	if strings.TrimSpace(v) == "" {
		return "platform-admin"
	}
	return strings.TrimSpace(v)
}

package tenant

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/google/uuid"
)

// AutoWithdrawSettings = setelan auto-tarik saldo QRIS Bookinaja per tenant.
// Cron membuat pengajuan penarikan (pending) terjadwal; transfer & payout tetap
// manual oleh tim ops.
type AutoWithdrawSettings struct {
	Enabled      bool       `db:"enabled" json:"enabled"`
	IntervalDays int        `db:"interval_days" json:"interval_days"`
	MinAmount    int64      `db:"min_amount" json:"min_amount"`
	NextRunAt    *time.Time `db:"next_run_at" json:"next_run_at,omitempty"`
	LastRunAt    *time.Time `db:"last_run_at" json:"last_run_at,omitempty"`
}

// GetAutoWithdrawSettings mengembalikan setelan tenant (default bila belum ada).
func (r *Repository) GetAutoWithdrawSettings(ctx context.Context, tenantID uuid.UUID) (AutoWithdrawSettings, error) {
	var s AutoWithdrawSettings
	err := r.db.GetContext(ctx, &s, `SELECT enabled,interval_days,min_amount,next_run_at,last_run_at FROM tenant_qris_autowithdraw WHERE tenant_id=$1`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return AutoWithdrawSettings{Enabled: false, IntervalDays: 3, MinAmount: 50000}, nil
	}
	return s, err
}

// UpsertAutoWithdrawSettings menyimpan setelan. next_run_at diset saat diaktifkan
// (interval hari dari sekarang) dan dikosongkan saat dinonaktifkan.
func (r *Repository) UpsertAutoWithdrawSettings(ctx context.Context, tenantID, actorID uuid.UUID, enabled bool, intervalDays int, minAmount int64) (AutoWithdrawSettings, error) {
	if intervalDays < 1 {
		intervalDays = 1
	}
	// Lantai Rp50.000: penarikan bernominal terlalu kecil (apalagi 0) tak
	// masuk akal dan memboroskan proses transfer manual.
	if minAmount < 50000 {
		minAmount = 50000
	}
	var nextRun *time.Time
	if enabled {
		t := time.Now().UTC().Add(time.Duration(intervalDays) * 24 * time.Hour)
		nextRun = &t
	}
	_, err := r.db.ExecContext(ctx, `INSERT INTO tenant_qris_autowithdraw(tenant_id,enabled,interval_days,min_amount,next_run_at,updated_at)
		VALUES($1,$2,$3,$4,$5,NOW())
		ON CONFLICT(tenant_id) DO UPDATE SET enabled=EXCLUDED.enabled,interval_days=EXCLUDED.interval_days,min_amount=EXCLUDED.min_amount,
			next_run_at=CASE WHEN EXCLUDED.enabled THEN COALESCE(tenant_qris_autowithdraw.next_run_at,EXCLUDED.next_run_at) ELSE NULL END,
			updated_at=NOW()`,
		tenantID, enabled, intervalDays, minAmount, nextRun)
	if err != nil {
		return AutoWithdrawSettings{}, err
	}
	_, _ = r.db.ExecContext(ctx, `INSERT INTO qris_financial_audit_events(id,tenant_id,actor_type,actor_id,event_type,resource_type,resource_id,metadata)
		VALUES($1,$2,'tenant_owner',$3,'autowithdraw.updated','tenant',$2,jsonb_build_object('enabled',$4::bool,'interval_days',$5::int,'min_amount',$6::bigint))`,
		uuid.New(), tenantID, actorID.String(), enabled, intervalDays, minAmount)
	return r.GetAutoWithdrawSettings(ctx, tenantID)
}

// DueAutoWithdraw = kandidat tenant yang jatuh tempo auto-tarik.
type DueAutoWithdraw struct {
	TenantID     uuid.UUID `db:"tenant_id"`
	TenantName   string    `db:"tenant_name"`
	IntervalDays int       `db:"interval_days"`
	MinAmount    int64     `db:"min_amount"`
}

// ListDueAutoWithdraw mengambil tenant aktif yang next_run_at-nya sudah lewat.
func (r *Repository) ListDueAutoWithdraw(ctx context.Context) ([]DueAutoWithdraw, error) {
	var out []DueAutoWithdraw
	err := r.db.SelectContext(ctx, &out, `SELECT a.tenant_id,t.name tenant_name,a.interval_days,a.min_amount
		FROM tenant_qris_autowithdraw a JOIN tenants t ON t.id=a.tenant_id
		WHERE a.enabled=TRUE AND (a.next_run_at IS NULL OR a.next_run_at<=NOW())
		ORDER BY a.next_run_at ASC NULLS FIRST`)
	return out, err
}

// AdvanceAutoWithdrawSchedule menjadwalkan run berikutnya (interval hari) dan
// menandai last_run_at=NOW(). Dipanggil baik saat berhasil membuat pengajuan
// maupun saat dilewati (saldo < ambang) agar tidak looping tiap tick.
func (r *Repository) AdvanceAutoWithdrawSchedule(ctx context.Context, tenantID uuid.UUID, intervalDays int) error {
	if intervalDays < 1 {
		intervalDays = 1
	}
	_, err := r.db.ExecContext(ctx, `UPDATE tenant_qris_autowithdraw
		SET next_run_at=NOW()+($2::int * INTERVAL '1 day'),last_run_at=NOW(),updated_at=NOW()
		WHERE tenant_id=$1`, tenantID, intervalDays)
	return err
}

// AutoCreatedWithdrawal = hasil auto-tarik untuk rekap WA ops.
type AutoCreatedWithdrawal struct {
	Withdrawal BookinajaWithdrawal
	TenantName string
}

// TryAutoWithdraw membuat pengajuan penarikan otomatis untuk satu tenant bila
// syarat terpenuhi (saldo tersedia >= ambang, rekening payout lengkap, consent
// aktif). Mengembalikan (nil,nil) bila dilewati. Selalu memakai advisory-lock
// per tenant, konsisten dengan pengajuan manual.
func (r *Repository) TryAutoWithdraw(ctx context.Context, tenantID uuid.UUID, minAmount int64) (*BookinajaWithdrawal, error) {
	consented, err := r.HasActiveQRISConsent(ctx, tenantID)
	if err != nil || !consented {
		return nil, err
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, tenantID.String()); err != nil {
		return nil, err
	}
	var bank, account, number string
	if err = tx.QueryRowContext(ctx, `SELECT COALESCE(payout_bank_name,''),COALESCE(payout_account_name,''),COALESCE(payout_account_number,'') FROM tenants WHERE id=$1`, tenantID).Scan(&bank, &account, &number); err != nil {
		return nil, err
	}
	if bank == "" || account == "" || number == "" {
		return nil, nil // rekening belum lengkap → lewati diam-diam
	}
	var ledger, reserved int64
	if err = tx.GetContext(ctx, &ledger, `SELECT COALESCE(SUM(CASE WHEN direction='credit' THEN net_amount ELSE -net_amount END),0) FROM tenant_ledger_entries WHERE tenant_id=$1 AND status='settled' AND (payment_type='bookinaja_qris_static' OR dedupe_key LIKE 'bookinaja-qris-payout:%')`, tenantID); err != nil {
		return nil, err
	}
	if err = tx.GetContext(ctx, &reserved, `SELECT COALESCE(SUM(amount),0) FROM tenant_balance_withdrawals WHERE tenant_id=$1 AND status IN ('pending','processing')`, tenantID); err != nil {
		return nil, err
	}
	available := ledger - reserved
	if available < minAmount || available <= 0 {
		return nil, nil // saldo belum cukup → lewati
	}
	now := time.Now().UTC()
	w := BookinajaWithdrawal{ID: uuid.New(), TenantID: tenantID, Amount: available, Status: "pending", BankName: bank, AccountName: account, AccountNumber: number, TenantNote: "Auto-tarik terjadwal", RequestedBy: nil, RequestedAt: now, CreatedAt: now, UpdatedAt: now}
	if err = r.insertWithdrawalWithAllocation(ctx, tx, w, "system", ""); err != nil {
		return nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return &w, nil
}

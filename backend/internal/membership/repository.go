package membership

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"

	"github.com/helwiza/backend/internal/platform/access"
)

// tenantMembershipEnabledTx = plan tenant saat ini mengizinkan membership?
// Otoritatif via access.HasFeature (matrix plan runtime). Dipakai agar earn &
// tampilan kartu OTOMATIS berhenti saat tenant turun plan (di bawah Pro), tanpa
// bergantung menangkap event perubahan plan. Data/progres tetap disimpan.
func tenantMembershipEnabledTx(ctx context.Context, q sqlx.QueryerContext, tenantID uuid.UUID) (bool, error) {
	var snap struct {
		Plan      string     `db:"plan"`
		Status    string     `db:"subscription_status"`
		PeriodEnd *time.Time `db:"subscription_current_period_end"`
	}
	err := sqlx.GetContext(ctx, q, &snap, `
		SELECT plan, subscription_status, subscription_current_period_end
		FROM tenants WHERE id = $1 LIMIT 1`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return access.HasFeature(snap.Plan, snap.Status, access.FeatureMembershipEnabled, snap.PeriodEnd), nil
}

// Repository mengakses skema membership (programs/memberships/wallets/ledger).
type Repository struct {
	db *sqlx.DB
}

func NewRepository(db *sqlx.DB) *Repository { return &Repository{db: db} }

// ---------------------------------------------------------------------------
// Program (settings per tenant)
// ---------------------------------------------------------------------------

// GetProgram mengembalikan program tenant (nil bila belum ada).
func (r *Repository) GetProgram(ctx context.Context, tenantID uuid.UUID) (*Program, error) {
	var p Program
	err := r.db.GetContext(ctx, &p, `
		SELECT * FROM tenant_membership_programs WHERE tenant_id = $1`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// UpsertProgram membuat/memperbarui program tenant (v1: satu program/tenant).
func (r *Repository) UpsertProgram(ctx context.Context, p *Program) (*Program, error) {
	var out Program
	err := r.db.GetContext(ctx, &out, `
		INSERT INTO tenant_membership_programs (
			tenant_id, name, status, join_mode, reward_mode, threshold,
			count_mode, item_scope, reward_type, reward_value, max_discount_amount, is_active
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
		ON CONFLICT (tenant_id) DO UPDATE SET
			name = EXCLUDED.name,
			status = EXCLUDED.status,
			threshold = EXCLUDED.threshold,
			count_mode = EXCLUDED.count_mode,
			item_scope = EXCLUDED.item_scope,
			reward_type = EXCLUDED.reward_type,
			reward_value = EXCLUDED.reward_value,
			max_discount_amount = EXCLUDED.max_discount_amount,
			is_active = EXCLUDED.is_active,
			updated_at = NOW()
		RETURNING *`,
		p.TenantID, p.Name, p.Status, p.JoinMode, p.RewardMode, p.Threshold,
		p.CountMode, nullBytes(p.ItemScope), p.RewardType, nullBytes(p.RewardValue),
		p.MaxDiscountAmount, p.IsActive)
	if err != nil {
		return nil, err
	}
	return &out, nil
}

// SetProgramStatus dipakai sinkronisasi plan (suspend saat downgrade, aktif saat
// upgrade). Tidak menghapus data membership/wallet apa pun.
func (r *Repository) SetProgramStatus(ctx context.Context, tenantID uuid.UUID, status string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE tenant_membership_programs SET status = $2, updated_at = NOW()
		WHERE tenant_id = $1`, tenantID, status)
	return err
}

// ---------------------------------------------------------------------------
// Hook accrual dari settle POS (dipanggil di tx yang sama dgn stok & CRM stats).
// Diimplement agar cocok dgn sales.MembershipHook. Best-effort & idempoten.
// ---------------------------------------------------------------------------

// EarnOrderTx menambah progress stempel dari sebuah sales_order yang baru lunas.
// No-op bila: order tanpa pelanggan, tenant tak punya program aktif, atau order
// sudah pernah di-earn (idempoten via unique ledger). Auto-join keanggotaan bila
// belum ada. Saat progress mencapai threshold → issue 1 reward credit.
func (r *Repository) EarnOrderTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	var ord struct {
		CustomerID   *uuid.UUID `db:"customer_id"`
		TenantID     uuid.UUID  `db:"tenant_id"`
		MembershipID *uuid.UUID `db:"membership_id"`
	}
	err := tx.GetContext(ctx, &ord, `
		SELECT customer_id, tenant_id, membership_id FROM sales_orders WHERE id = $1 FOR UPDATE`, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if ord.CustomerID == nil || *ord.CustomerID == uuid.Nil {
		return nil // tanpa pelanggan → tak accrue
	}
	if ord.MembershipID != nil && *ord.MembershipID != uuid.Nil {
		// Transaksi yang dibayar dgn reward membership tidak menghasilkan stempel
		// baru (per spec: "bukan transaksi yang dibayar reward").
		return nil
	}
	return r.earn(ctx, tx, ord.TenantID, *ord.CustomerID, nil, &orderID)
}

// ReverseOrderTx membalik progress bila order yang sudah earn dibatalkan/dihapus.
// Idempoten via ledger purchase_reversed. Reward yang sudah dipakai (reserved/
// redeemed) tidak diklaim balik (aman, tercatat di deskripsi).
func (r *Repository) ReverseOrderTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	var ord struct {
		CustomerID *uuid.UUID `db:"customer_id"`
		TenantID   uuid.UUID  `db:"tenant_id"`
	}
	err := tx.GetContext(ctx, &ord, `
		SELECT customer_id, tenant_id FROM sales_orders WHERE id = $1 FOR UPDATE`, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if ord.CustomerID == nil || *ord.CustomerID == uuid.Nil {
		return nil
	}
	return r.reverse(ctx, tx, ord.TenantID, *ord.CustomerID, nil, &orderID)
}

// EarnBookingTx menambah progress stempel dari booking yang eligible. Eligible =
// status 'completed' DAN payment 'settled'/'paid' (per spec D6). Dipanggil dari
// dua titik (saat completed & saat settle) — idempoten, urutan apa pun aman.
// No-op bila tanpa pelanggan / belum eligible / sudah earn.
func (r *Repository) EarnBookingTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error {
	var bk struct {
		CustomerID    *uuid.UUID `db:"customer_id"`
		TenantID      uuid.UUID  `db:"tenant_id"`
		Status        string     `db:"status"`
		PaymentStatus string     `db:"payment_status"`
	}
	err := tx.GetContext(ctx, &bk, `
		SELECT customer_id, tenant_id, status, COALESCE(payment_status,'') AS payment_status
		FROM bookings WHERE id = $1 FOR UPDATE`, bookingID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if bk.CustomerID == nil || *bk.CustomerID == uuid.Nil {
		return nil
	}
	if bk.Status != "completed" || (bk.PaymentStatus != "settled" && bk.PaymentStatus != "paid") {
		return nil // belum eligible
	}
	return r.earn(ctx, tx, bk.TenantID, *bk.CustomerID, &bookingID, nil)
}

// ReverseBookingTx membalik progress bila booking yang sudah earn dibatalkan/no-show.
func (r *Repository) ReverseBookingTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error {
	var bk struct {
		CustomerID *uuid.UUID `db:"customer_id"`
		TenantID   uuid.UUID  `db:"tenant_id"`
	}
	err := tx.GetContext(ctx, &bk, `
		SELECT customer_id, tenant_id FROM bookings WHERE id = $1 FOR UPDATE`, bookingID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if bk.CustomerID == nil || *bk.CustomerID == uuid.Nil {
		return nil
	}
	return r.reverse(ctx, tx, bk.TenantID, *bk.CustomerID, &bookingID, nil)
}

// earn adalah inti accrual (dipakai jalur order maupun booking). bookingID/orderID
// salah satu terisi (dipakai untuk idempotensi & jejak ledger).
func (r *Repository) earn(ctx context.Context, tx *sqlx.Tx, tenantID, customerID uuid.UUID, bookingID, orderID *uuid.UUID) error {
	prog, err := r.activeProgramTx(ctx, tx, tenantID)
	if err != nil || prog == nil {
		return err // no-op bila tak ada program aktif
	}
	// count_mode='item' (POS): hanya beri stempel bila transaksi mengandung item
	// yang disyaratkan (item_scope). Booking mengabaikan mode ini (tetap per-visit).
	if prog.CountMode == CountModeItem && orderID != nil {
		ok, err := r.orderHasScopedItemTx(ctx, tx, *orderID, prog.ItemScope)
		if err != nil {
			return err
		}
		if !ok {
			return nil // tak ada item yang disyaratkan → tak dapat stempel
		}
	}
	memID, err := r.ensureMembershipTx(ctx, tx, prog, customerID)
	if err != nil {
		return err
	}
	// Catat purchase_earned (idempoten). 0 baris = sudah pernah → berhenti.
	inserted, err := r.insertLedgerTx(ctx, tx, memID, tenantID, customerID, bookingID, orderID, EventPurchaseEarned, 1, "Stempel dari transaksi", nil)
	if err != nil {
		return err
	}
	if !inserted {
		return nil
	}
	// Naikkan progress + lifetime, baca progress baru.
	var progress, threshold int
	err = tx.QueryRowxContext(ctx, `
		UPDATE tenant_membership_wallets SET
			current_cycle_progress = current_cycle_progress + 1,
			lifetime_eligible_purchases = lifetime_eligible_purchases + 1,
			last_earned_at = NOW(),
			updated_at = NOW()
		WHERE membership_id = $1
		RETURNING current_cycle_progress`, memID).Scan(&progress)
	if err != nil {
		return err
	}
	threshold = prog.Threshold
	// Touch last_activity_at membership.
	if _, err := tx.ExecContext(ctx, `
		UPDATE tenant_customer_memberships SET last_activity_at = NOW(), updated_at = NOW()
		WHERE id = $1`, memID); err != nil {
		return err
	}
	// Threshold tercapai → issue reward credit (bisa >1 bila carry, walau v1 qty=1).
	for progress >= threshold {
		if _, err := tx.ExecContext(ctx, `
			UPDATE tenant_membership_wallets SET
				current_cycle_progress = current_cycle_progress - $2,
				reward_credits_available = reward_credits_available + 1,
				lifetime_reward_issued = lifetime_reward_issued + 1,
				updated_at = NOW()
			WHERE membership_id = $1`, memID, threshold); err != nil {
			return err
		}
		if _, err := r.insertLedgerTx(ctx, tx, memID, tenantID, customerID, bookingID, orderID, EventRewardIssued, 1, "Reward stempel diterbitkan", nil); err != nil {
			return err
		}
		progress -= threshold
	}
	return nil
}

// reverse membalik satu purchase_earned (idempoten via purchase_reversed).
func (r *Repository) reverse(ctx context.Context, tx *sqlx.Tx, tenantID, customerID uuid.UUID, bookingID, orderID *uuid.UUID) error {
	memID, err := r.membershipIDTx(ctx, tx, tenantID, customerID)
	if err != nil || memID == uuid.Nil {
		return err
	}
	// Hanya balik bila memang pernah earn dari sumber ini.
	earned, err := r.hasLedgerTx(ctx, tx, memID, bookingID, orderID, EventPurchaseEarned)
	if err != nil || !earned {
		return err
	}
	inserted, err := r.insertLedgerTx(ctx, tx, memID, tenantID, customerID, bookingID, orderID, EventPurchaseReversed, -1, "Pembatalan transaksi — stempel dibalik", nil)
	if err != nil || !inserted {
		return err
	}
	// Bila reward diterbitkan dari sumber ini & masih tersedia (belum dipakai),
	// klaim balik: kembalikan progress ke pra-reward & kurangi credit.
	rewardIssued, err := r.hasLedgerTx(ctx, tx, memID, bookingID, orderID, EventRewardIssued)
	if err != nil {
		return err
	}
	if rewardIssued {
		// Klaim balik hanya credit yang belum di-reserve.
		res, err := tx.ExecContext(ctx, `
			UPDATE tenant_membership_wallets SET
				reward_credits_available = reward_credits_available - 1,
				lifetime_reward_issued = GREATEST(lifetime_reward_issued - 1, 0),
				current_cycle_progress = GREATEST(current_cycle_progress - 1, 0),
				lifetime_eligible_purchases = GREATEST(lifetime_eligible_purchases - 1, 0),
				updated_at = NOW()
			WHERE membership_id = $1 AND reward_credits_available > reward_credits_reserved`, memID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			// Reward sudah dipakai → jangan minus. Hanya kurangi progress cycle.
			if _, err := tx.ExecContext(ctx, `
				UPDATE tenant_membership_wallets SET
					current_cycle_progress = GREATEST(current_cycle_progress - 1, 0),
					lifetime_eligible_purchases = GREATEST(lifetime_eligible_purchases - 1, 0),
					updated_at = NOW()
				WHERE membership_id = $1`, memID); err != nil {
				return err
			}
		}
		return nil
	}
	// Tak ada reward → cukup turunkan progress.
	_, err = tx.ExecContext(ctx, `
		UPDATE tenant_membership_wallets SET
			current_cycle_progress = GREATEST(current_cycle_progress - 1, 0),
			lifetime_eligible_purchases = GREATEST(lifetime_eligible_purchases - 1, 0),
			updated_at = NOW()
		WHERE membership_id = $1`, memID)
	return err
}

// ---------------------------------------------------------------------------
// Helper tx
// ---------------------------------------------------------------------------

func (r *Repository) activeProgramTx(ctx context.Context, tx *sqlx.Tx, tenantID uuid.UUID) (*Program, error) {
	// Gate plan: tenant yang turun di bawah Pro → membership nonaktif otomatis
	// (earn berhenti), tanpa mengubah status program (progres tetap tersimpan).
	enabled, err := tenantMembershipEnabledTx(ctx, tx, tenantID)
	if err != nil {
		return nil, err
	}
	if !enabled {
		return nil, nil
	}
	var p Program
	err = tx.GetContext(ctx, &p, `
		SELECT * FROM tenant_membership_programs
		WHERE tenant_id = $1 AND status = 'active' AND is_active = TRUE`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// ensureMembershipTx mengembalikan membership_id, auto-join bila belum ada
// (membuat membership + wallet + ledger auto_joined).
func (r *Repository) ensureMembershipTx(ctx context.Context, tx *sqlx.Tx, prog *Program, customerID uuid.UUID) (uuid.UUID, error) {
	id, err := r.membershipIDTx(ctx, tx, prog.TenantID, customerID)
	if err != nil {
		return uuid.Nil, err
	}
	if id != uuid.Nil {
		return id, nil
	}
	err = tx.QueryRowxContext(ctx, `
		INSERT INTO tenant_customer_memberships (tenant_id, customer_id, program_id, enrollment_source, approved_at)
		VALUES ($1,$2,$3,'auto_join', NOW())
		ON CONFLICT (tenant_id, customer_id) DO UPDATE SET updated_at = NOW()
		RETURNING id`, prog.TenantID, customerID, prog.ID).Scan(&id)
	if err != nil {
		return uuid.Nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO tenant_membership_wallets (membership_id, tenant_id, customer_id)
		VALUES ($1,$2,$3) ON CONFLICT (membership_id) DO NOTHING`, id, prog.TenantID, customerID); err != nil {
		return uuid.Nil, err
	}
	if _, err := r.insertLedgerTx(ctx, tx, id, prog.TenantID, customerID, nil, nil, EventAutoJoined, 0, "Bergabung otomatis", nil); err != nil {
		return uuid.Nil, err
	}
	return id, nil
}

func (r *Repository) membershipIDTx(ctx context.Context, tx *sqlx.Tx, tenantID, customerID uuid.UUID) (uuid.UUID, error) {
	var id uuid.UUID
	err := tx.GetContext(ctx, &id, `
		SELECT id FROM tenant_customer_memberships WHERE tenant_id = $1 AND customer_id = $2`, tenantID, customerID)
	if errors.Is(err, sql.ErrNoRows) {
		return uuid.Nil, nil
	}
	return id, err
}

// insertLedgerTx menyisipkan satu event. Mengembalikan false bila bentrok unique
// (idempoten: event sudah ada untuk sumber transaksi ini).
func (r *Repository) insertLedgerTx(ctx context.Context, tx *sqlx.Tx, memID, tenantID, customerID uuid.UUID, bookingID, orderID *uuid.UUID, event string, qty int, desc string, metadata []byte) (bool, error) {
	res, err := tx.ExecContext(ctx, `
		INSERT INTO tenant_membership_ledger
			(membership_id, tenant_id, customer_id, booking_id, sales_order_id, event_type, quantity, description, metadata)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
		ON CONFLICT DO NOTHING`,
		memID, tenantID, customerID, bookingID, orderID, event, qty, desc, nullBytes(metadata))
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func (r *Repository) hasLedgerTx(ctx context.Context, tx *sqlx.Tx, memID uuid.UUID, bookingID, orderID *uuid.UUID, event string) (bool, error) {
	var exists bool
	err := tx.GetContext(ctx, &exists, `
		SELECT EXISTS(
			SELECT 1 FROM tenant_membership_ledger
			WHERE membership_id = $1 AND event_type = $2
			  AND ($3::uuid IS NULL OR sales_order_id = $3)
			  AND ($4::uuid IS NULL OR booking_id = $4))`,
		memID, event, orderID, bookingID)
	return exists, err
}

// ---------------------------------------------------------------------------
// Read APIs (admin & customer)
// ---------------------------------------------------------------------------

// GetSummary mengembalikan status membership + wallet + program untuk satu
// (tenant, customer). Membership nil bila customer belum jadi member.
func (r *Repository) GetSummary(ctx context.Context, tenantID, customerID uuid.UUID) (*Summary, error) {
	prog, err := r.GetProgram(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	out := &Summary{Program: prog}
	var m Membership
	err = r.db.GetContext(ctx, &m, `
		SELECT * FROM tenant_customer_memberships WHERE tenant_id = $1 AND customer_id = $2`, tenantID, customerID)
	if errors.Is(err, sql.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return nil, err
	}
	out.Membership = &m
	var w Wallet
	if err := r.db.GetContext(ctx, &w, `SELECT * FROM tenant_membership_wallets WHERE membership_id = $1`, m.ID); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	} else if err == nil {
		out.Wallet = &w
	}
	return out, nil
}

// MemberRow = baris ringkas untuk daftar member admin.
type MemberRow struct {
	Membership
	CustomerName           string `db:"customer_name" json:"customer_name"`
	CustomerPhone          string `db:"customer_phone" json:"customer_phone"`
	CurrentCycleProgress   int    `db:"current_cycle_progress" json:"current_cycle_progress"`
	RewardCreditsAvailable int    `db:"reward_credits_available" json:"reward_credits_available"`
}

// ListMembers mengembalikan member tenant (terbaru aktif dulu).
func (r *Repository) ListMembers(ctx context.Context, tenantID uuid.UUID, limit, offset int) ([]MemberRow, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows := []MemberRow{}
	err := r.db.SelectContext(ctx, &rows, `
		SELECT m.*, c.name AS customer_name, c.phone AS customer_phone,
			COALESCE(w.current_cycle_progress, 0) AS current_cycle_progress,
			COALESCE(w.reward_credits_available, 0) AS reward_credits_available
		FROM tenant_customer_memberships m
		JOIN customers c ON c.id = m.customer_id
		LEFT JOIN tenant_membership_wallets w ON w.membership_id = m.id
		WHERE m.tenant_id = $1
		ORDER BY COALESCE(m.last_activity_at, m.joined_at) DESC
		LIMIT $2 OFFSET $3`, tenantID, limit, offset)
	return rows, err
}

// LedgerForCustomer mengembalikan histori stempel satu membership MILIK customer
// tsb (guard kepemilikan via customer_id) — untuk detail kartu di app pelanggan.
func (r *Repository) LedgerForCustomer(ctx context.Context, membershipID, customerID uuid.UUID, limit int) ([]LedgerEntry, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows := []LedgerEntry{}
	err := r.db.SelectContext(ctx, &rows, `
		SELECT * FROM tenant_membership_ledger
		WHERE membership_id = $1 AND customer_id = $2
		ORDER BY created_at DESC LIMIT $3`, membershipID, customerID, limit)
	return rows, err
}

// CustomerMembershipRow = kartu stempel satu tenant untuk app pelanggan.
type CustomerMembershipRow struct {
	MembershipID           uuid.UUID `db:"membership_id" json:"membership_id"`
	TenantID               uuid.UUID `db:"tenant_id" json:"tenant_id"`
	TenantName             string    `db:"tenant_name" json:"tenant_name"`
	ProgramName            string    `db:"program_name" json:"program_name"`
	Threshold              int       `db:"threshold" json:"threshold"`
	CurrentCycleProgress   int       `db:"current_cycle_progress" json:"current_cycle_progress"`
	RewardCreditsAvailable int        `db:"reward_credits_available" json:"reward_credits_available"`
	RewardType             string     `db:"reward_type" json:"reward_type"`
	LastActivityAt         *time.Time `db:"last_activity_at" json:"last_activity_at,omitempty"`
	// Snapshot plan tenant (untuk gate fitur; tak diserialisasi ke customer).
	Plan      string     `db:"plan" json:"-"`
	PlanStat  string     `db:"subscription_status" json:"-"`
	PlanUntil *time.Time `db:"subscription_current_period_end" json:"-"`
}

// ListByCustomer mengembalikan kartu stempel pelanggan di semua tenant (hanya
// program yang masih aktif), progress tertinggi/terbaru dulu.
func (r *Repository) ListByCustomer(ctx context.Context, customerID uuid.UUID) ([]CustomerMembershipRow, error) {
	all := []CustomerMembershipRow{}
	err := r.db.SelectContext(ctx, &all, `
		SELECT m.id AS membership_id, m.tenant_id, t.name AS tenant_name,
			p.name AS program_name, p.threshold, p.reward_type,
			COALESCE(w.current_cycle_progress, 0) AS current_cycle_progress,
			COALESCE(w.reward_credits_available, 0) AS reward_credits_available,
			COALESCE(m.last_activity_at, m.joined_at) AS last_activity_at,
			t.plan, t.subscription_status, t.subscription_current_period_end
		FROM tenant_customer_memberships m
		JOIN tenant_membership_programs p ON p.id = m.program_id
		JOIN tenants t ON t.id = m.tenant_id
		LEFT JOIN tenant_membership_wallets w ON w.membership_id = m.id
		WHERE m.customer_id = $1 AND p.status = 'active'
		ORDER BY COALESCE(w.reward_credits_available, 0) DESC,
			COALESCE(m.last_activity_at, m.joined_at) DESC`, customerID)
	if err != nil {
		return nil, err
	}
	// Gate plan: sembunyikan kartu tenant yang plan-nya tak lagi mengizinkan
	// membership (mis. turun ke Starter). Data tetap ada, hanya tak ditampilkan.
	rows := make([]CustomerMembershipRow, 0, len(all))
	for _, row := range all {
		if access.HasFeature(row.Plan, row.PlanStat, access.FeatureMembershipEnabled, row.PlanUntil) {
			rows = append(rows, row)
		}
	}
	return rows, nil
}

// ListLedger mengembalikan histori event satu membership (terbaru dulu).
func (r *Repository) ListLedger(ctx context.Context, membershipID uuid.UUID, limit int) ([]LedgerEntry, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows := []LedgerEntry{}
	err := r.db.SelectContext(ctx, &rows, `
		SELECT * FROM tenant_membership_ledger WHERE membership_id = $1
		ORDER BY created_at DESC LIMIT $2`, membershipID, limit)
	return rows, err
}

// ---------------------------------------------------------------------------
// Reward redeem (tebus reward credit di checkout POS). Reward XOR promo (D9);
// nilai reward berbagi kolom sales_orders.discount_amount (di-set oleh sales).
// ---------------------------------------------------------------------------

var (
	// ErrNoActiveProgram = tenant tak punya program membership aktif.
	ErrNoActiveProgram = errors.New("program membership tidak aktif")
	// ErrNoReward = pelanggan belum punya reward credit yang bisa ditebus.
	ErrNoReward = errors.New("tidak ada reward yang bisa dipakai")
)

// PrepareRewardForOrder memvalidasi kelayakan tebus reward untuk (tenant, customer)
// dan menghitung nilai diskon reward (dibatasi max_discount_amount & subtotal
// efektif). Tidak mengubah wallet — reserve dilakukan terpisah dalam tx.
func (r *Repository) PrepareRewardForOrder(ctx context.Context, tenantID, customerID uuid.UUID, effectiveSubtotal int64) (amount int64, membershipID uuid.UUID, err error) {
	prog, err := r.GetProgram(ctx, tenantID)
	if err != nil {
		return 0, uuid.Nil, err
	}
	if prog == nil || prog.Status != ProgramStatusActive || !prog.IsActive {
		return 0, uuid.Nil, ErrNoActiveProgram
	}
	var row struct {
		MembershipID uuid.UUID `db:"membership_id"`
		Available    int       `db:"reward_credits_available"`
	}
	err = r.db.GetContext(ctx, &row, `
		SELECT m.id AS membership_id, COALESCE(w.reward_credits_available, 0) AS reward_credits_available
		FROM tenant_customer_memberships m
		LEFT JOIN tenant_membership_wallets w ON w.membership_id = m.id
		WHERE m.tenant_id = $1 AND m.customer_id = $2`, tenantID, customerID)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, uuid.Nil, ErrNoReward
	}
	if err != nil {
		return 0, uuid.Nil, err
	}
	if row.Available <= 0 {
		return 0, uuid.Nil, ErrNoReward
	}
	amount = rewardValueAmount(prog.RewardValue)
	if amount <= 0 {
		return 0, uuid.Nil, errors.New("nilai reward belum diatur di program")
	}
	if prog.MaxDiscountAmount != nil && amount > *prog.MaxDiscountAmount {
		amount = *prog.MaxDiscountAmount
	}
	if effectiveSubtotal > 0 && amount > effectiveSubtotal {
		amount = effectiveSubtotal
	}
	return amount, row.MembershipID, nil
}

// ReserveRewardTx memindahkan 1 credit available→reserved (guard available>0)
// & mencatat ledger reward_reserved untuk order. Idempoten via ledger unik.
func (r *Repository) ReserveRewardTx(ctx context.Context, tx *sqlx.Tx, membershipID, orderID uuid.UUID) error {
	var tenantID, customerID uuid.UUID
	if err := tx.QueryRowxContext(ctx, `
		SELECT tenant_id, customer_id FROM tenant_customer_memberships WHERE id = $1`, membershipID).Scan(&tenantID, &customerID); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE tenant_membership_wallets SET
			reward_credits_available = reward_credits_available - 1,
			reward_credits_reserved = reward_credits_reserved + 1,
			updated_at = NOW()
		WHERE membership_id = $1 AND reward_credits_available > 0`, membershipID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNoReward
	}
	_, err = r.insertLedgerTx(ctx, tx, membershipID, tenantID, customerID, nil, &orderID, EventRewardReserved, -1, "Reward di-reserve untuk order", nil)
	return err
}

// RedeemOrderTx (dipanggil saat order lunas) memindahkan reserved→redeemed &
// menandai reward_redeemed_at. No-op bila order tak pakai reward / sudah redeemed.
func (r *Repository) RedeemOrderTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	var row struct {
		MembershipID *uuid.UUID `db:"membership_id"`
		Redeemed     *string    `db:"reward_redeemed_at"`
		TenantID     uuid.UUID  `db:"tenant_id"`
		CustomerID   *uuid.UUID `db:"customer_id"`
	}
	err := tx.GetContext(ctx, &row, `
		SELECT membership_id, reward_redeemed_at::text, tenant_id, customer_id
		FROM sales_orders WHERE id = $1 FOR UPDATE`, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if row.MembershipID == nil || *row.MembershipID == uuid.Nil || row.Redeemed != nil {
		return nil
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE tenant_membership_wallets SET
			reward_credits_reserved = GREATEST(reward_credits_reserved - 1, 0),
			reward_credits_redeemed = reward_credits_redeemed + 1,
			updated_at = NOW()
		WHERE membership_id = $1`, *row.MembershipID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders SET reward_redeemed_at = NOW() WHERE id = $1`, orderID); err != nil {
		return err
	}
	cust := uuid.Nil
	if row.CustomerID != nil {
		cust = *row.CustomerID
	}
	_, err = r.insertLedgerTx(ctx, tx, *row.MembershipID, row.TenantID, cust, nil, &orderID, EventRewardRedeemed, -1, "Reward ditebus", nil)
	return err
}

// ReleaseRewardTx mengembalikan credit bila order yang mereserve/menebus reward
// dibatalkan atau reward dilepas. reserved→available, atau redeemed→available.
func (r *Repository) ReleaseRewardTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	var row struct {
		MembershipID *uuid.UUID `db:"membership_id"`
		Redeemed     *string    `db:"reward_redeemed_at"`
		TenantID     uuid.UUID  `db:"tenant_id"`
		CustomerID   *uuid.UUID `db:"customer_id"`
	}
	err := tx.GetContext(ctx, &row, `
		SELECT membership_id, reward_redeemed_at::text, tenant_id, customer_id
		FROM sales_orders WHERE id = $1 FOR UPDATE`, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if row.MembershipID == nil || *row.MembershipID == uuid.Nil {
		return nil
	}
	if row.Redeemed != nil {
		if _, err := tx.ExecContext(ctx, `
			UPDATE tenant_membership_wallets SET
				reward_credits_redeemed = GREATEST(reward_credits_redeemed - 1, 0),
				reward_credits_available = reward_credits_available + 1,
				updated_at = NOW()
			WHERE membership_id = $1`, *row.MembershipID); err != nil {
			return err
		}
	} else {
		if _, err := tx.ExecContext(ctx, `
			UPDATE tenant_membership_wallets SET
				reward_credits_reserved = GREATEST(reward_credits_reserved - 1, 0),
				reward_credits_available = reward_credits_available + 1,
				updated_at = NOW()
			WHERE membership_id = $1`, *row.MembershipID); err != nil {
			return err
		}
	}
	cust := uuid.Nil
	if row.CustomerID != nil {
		cust = *row.CustomerID
	}
	// event reward_released tak diberi unique (bisa terjadi >1x sepanjang siklus
	// order berbeda); untuk order sama, ledger reserve/redeem sudah membatasi.
	_, err = r.insertLedgerTx(ctx, tx, *row.MembershipID, row.TenantID, cust, nil, &orderID, EventRewardReleased, 1, "Reward dikembalikan", nil)
	return err
}

// orderHasScopedItemTx = apakah order kasir mengandung ≥1 item fnb dalam
// item_scope program (count_mode='item'). Scope kosong → tak ada yang cocok.
func (r *Repository) orderHasScopedItemTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID, scope []byte) (bool, error) {
	ids := scopedFnbIDs(scope)
	if len(ids) == 0 {
		return false, nil
	}
	var exists bool
	err := tx.GetContext(ctx, &exists, `
		SELECT EXISTS(
			SELECT 1 FROM sales_order_items
			WHERE sales_order_id = $1 AND fnb_item_id = ANY($2::uuid[]))`,
		orderID, pq.Array(ids))
	return exists, err
}

// scopedFnbIDs membaca {"fnb_item_ids": ["uuid", ...]} dari item_scope.
func scopedFnbIDs(raw []byte) []string {
	if len(raw) == 0 {
		return nil
	}
	var v struct {
		FnbItemIDs []string `json:"fnb_item_ids"`
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		return nil
	}
	out := v.FnbItemIDs[:0]
	for _, id := range v.FnbItemIDs {
		if id != "" {
			out = append(out, id)
		}
	}
	return out
}

// rewardValueAmount membaca {"amount": N} dari kolom reward_value program.
func rewardValueAmount(raw []byte) int64 {
	if len(raw) == 0 {
		return 0
	}
	var v struct {
		Amount int64 `json:"amount"`
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		return 0
	}
	return v.Amount
}

func nullBytes(b []byte) interface{} {
	if len(b) == 0 {
		return nil
	}
	return b
}

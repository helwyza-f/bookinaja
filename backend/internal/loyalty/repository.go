package loyalty

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"

	"github.com/helwiza/backend/internal/platform/access"
)

// Repository mengakses skema loyalty (programs/cards/ledger).
type Repository struct {
	db *sqlx.DB
}

func NewRepository(db *sqlx.DB) *Repository { return &Repository{db: db} }

var (
	// ErrNoActiveProgram = tenant tak punya program loyalti aktif.
	ErrNoActiveProgram = errors.New("program loyalti tidak aktif")
	// ErrCardNotFound = token kartu tidak dikenal untuk tenant ini.
	ErrCardNotFound = errors.New("kartu tidak ditemukan")
	// ErrNotRedeemable = kartu belum memenuhi syarat tebus hadiah.
	ErrNotRedeemable = errors.New("hadiah belum bisa ditebus")
)

// loyaltyEnabledTx = plan tenant saat ini mengizinkan loyalti? Otoritatif via
// matrix plan runtime; earn & kartu otomatis berhenti saat tenant turun plan.
// (Berbagi flag dengan stempel lama: membership_enabled, Pro+.)
func loyaltyEnabledTx(ctx context.Context, q sqlx.QueryerContext, tenantID uuid.UUID) (bool, error) {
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

// ---------------------------------------------------------------------------
// Program (settings per tenant)
// ---------------------------------------------------------------------------

// GetProgram mengembalikan program tenant (nil bila belum ada).
func (r *Repository) GetProgram(ctx context.Context, tenantID uuid.UUID) (*Program, error) {
	var p Program
	err := r.db.GetContext(ctx, &p, `SELECT * FROM loyalty_programs WHERE tenant_id = $1`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// UpsertProgram membuat/memperbarui program tenant. Mengganti kind → reset
// state semua kartu (counter/target/tier/status) tapi menyimpan ledger sbg riwayat.
func (r *Repository) UpsertProgram(ctx context.Context, p *Program) (*Program, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback() //nolint:errcheck

	var prevKind string
	err = tx.GetContext(ctx, &prevKind, `SELECT kind FROM loyalty_programs WHERE tenant_id = $1`, p.TenantID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	var out Program
	err = tx.GetContext(ctx, &out, `
		INSERT INTO loyalty_programs (tenant_id, kind, active, name, brand_color, config)
		VALUES ($1,$2,$3,$4,$5,$6)
		ON CONFLICT (tenant_id) DO UPDATE SET
			kind = EXCLUDED.kind,
			active = EXCLUDED.active,
			name = EXCLUDED.name,
			brand_color = EXCLUDED.brand_color,
			config = EXCLUDED.config,
			updated_at = NOW()
		RETURNING *`,
		p.TenantID, p.Kind, p.Active, p.Name, p.BrandColor, p.Config)
	if err != nil {
		return nil, err
	}

	// Ganti tipe → reset progress kartu (riwayat ledger tetap, tapi disembunyikan
	// dari aktivitas via kind_changed_at).
	if prevKind != "" && prevKind != p.Kind {
		if err := tx.GetContext(ctx, &out, `
			UPDATE loyalty_programs SET kind_changed_at = NOW() WHERE id = $1 RETURNING *`, out.ID); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE loyalty_cards
			SET counter = 0, target = NULL, tier_label = NULL, status = NULL, valid_until = NULL, updated_at = NOW()
			WHERE program_id = $1`, out.ID); err != nil {
			return nil, err
		}
		// Bungkam awareness earn lama yang belum dinotifikasi: progres sudah
		// di-reset & unit-nya beda dari kind baru, jadi mengumumkannya dengan
		// konteks kind baru akan menyesatkan (mis. "dapat 1 poin, Total: 0").
		if _, err := tx.ExecContext(ctx, `
			UPDATE loyalty_ledger SET notified_at = NOW()
			WHERE tenant_id = $1 AND notified_at IS NULL`, p.TenantID); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &out, nil
}

// activeProgramTx mengembalikan program aktif yang plan-nya mengizinkan (nil bila
// tak ada / nonaktif / plan tak mengizinkan / kind belum diimplementasikan).
func (r *Repository) activeProgramTx(ctx context.Context, tx *sqlx.Tx, tenantID uuid.UUID) (*Program, error) {
	enabled, err := loyaltyEnabledTx(ctx, tx, tenantID)
	if err != nil || !enabled {
		return nil, err
	}
	var p Program
	err = tx.GetContext(ctx, &p, `
		SELECT * FROM loyalty_programs WHERE tenant_id = $1 AND active = TRUE`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if !IsImplemented(p.Kind) {
		return nil, nil
	}
	return &p, nil
}

// ---------------------------------------------------------------------------
// Card (lazy ensure)
// ---------------------------------------------------------------------------

// ensureCardTx mengembalikan kartu (tenant, customer), membuat bila belum ada.
func (r *Repository) ensureCardTx(ctx context.Context, tx *sqlx.Tx, prog *Program, customerID uuid.UUID) (*Card, error) {
	var card Card
	err := tx.GetContext(ctx, &card, `
		SELECT * FROM loyalty_cards WHERE tenant_id = $1 AND customer_id = $2`, prog.TenantID, customerID)
	if err == nil {
		return &card, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	token := newCardToken()
	err = tx.GetContext(ctx, &card, `
		INSERT INTO loyalty_cards (tenant_id, customer_id, program_id, card_token)
		VALUES ($1,$2,$3,$4)
		ON CONFLICT (tenant_id, customer_id) DO UPDATE SET updated_at = NOW()
		RETURNING *`, prog.TenantID, customerID, prog.ID, token)
	if err != nil {
		return nil, err
	}
	return &card, nil
}

// CardFor mengembalikan kartu (tenant, customer) + membuat bila belum ada,
// hanya bila tenant punya program aktif.
func (r *Repository) CardFor(ctx context.Context, tenantID, customerID uuid.UUID) (*Program, *Card, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback() //nolint:errcheck
	prog, err := r.activeProgramTx(ctx, tx, tenantID)
	if err != nil {
		return nil, nil, err
	}
	if prog == nil {
		return nil, nil, nil
	}
	card, err := r.ensureCardTx(ctx, tx, prog, customerID)
	if err != nil {
		return nil, nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, nil, err
	}
	return prog, card, nil
}

// ---------------------------------------------------------------------------
// Earn hook (dipanggil dlm tx settle booking/sale). Idempoten via ledger key.
// ---------------------------------------------------------------------------

// EarnBookingTx memenuhi reservation.MembershipHook: earn dari booking eligible.
func (r *Repository) EarnBookingTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error {
	var bk struct {
		CustomerID    *uuid.UUID `db:"customer_id"`
		TenantID      uuid.UUID  `db:"tenant_id"`
		Status        string     `db:"status"`
		PaymentStatus string     `db:"payment_status"`
		GrandTotal    int64      `db:"grand_total"`
	}
	err := tx.GetContext(ctx, &bk, `
		SELECT customer_id, tenant_id, status, COALESCE(payment_status,'') AS payment_status,
			COALESCE(grand_total,0) AS grand_total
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
		return nil
	}
	return r.earnTx(ctx, tx, bk.TenantID, *bk.CustomerID, EarnEvent{Source: "booking", Amount: bk.GrandTotal}, ReasonEarnBooking, "booking", &bookingID)
}

// ReverseBookingTx membalik accrual bila booking yang sudah earn dibatalkan.
func (r *Repository) ReverseBookingTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error {
	var tenantID uuid.UUID
	err := tx.GetContext(ctx, &tenantID, `SELECT tenant_id FROM bookings WHERE id = $1`, bookingID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return r.reverseTx(ctx, tx, tenantID, "booking", bookingID)
}

// EarnOrderTx memenuhi sales.MembershipHook: earn dari sales order lunas.
func (r *Repository) EarnOrderTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	var ord struct {
		CustomerID *uuid.UUID `db:"customer_id"`
		TenantID   uuid.UUID  `db:"tenant_id"`
		Total      float64    `db:"grand_total"`
	}
	err := tx.GetContext(ctx, &ord, `
		SELECT customer_id, tenant_id, COALESCE(grand_total,0) AS grand_total
		FROM sales_orders WHERE id = $1 FOR UPDATE`, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if ord.CustomerID == nil || *ord.CustomerID == uuid.Nil {
		return nil
	}
	return r.earnTx(ctx, tx, ord.TenantID, *ord.CustomerID, EarnEvent{Source: "sale", Amount: int64(ord.Total)}, ReasonEarnSale, "sale", &orderID)
}

// ReverseOrderTx membalik accrual bila order yang sudah earn dibatalkan/dihapus.
func (r *Repository) ReverseOrderTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	var ord struct {
		TenantID uuid.UUID `db:"tenant_id"`
	}
	err := tx.GetContext(ctx, &ord, `SELECT tenant_id FROM sales_orders WHERE id = $1`, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return r.reverseTx(ctx, tx, ord.TenantID, "sale", orderID)
}

// earnTx = inti accrual. No-op bila tak ada program aktif / event tak memenuhi.
// Idempoten via idempotency_key = "<reason>:<refID>".
func (r *Repository) earnTx(ctx context.Context, tx *sqlx.Tx, tenantID, customerID uuid.UUID, ev EarnEvent, reason, refType string, refID *uuid.UUID) error {
	prog, err := r.activeProgramTx(ctx, tx, tenantID)
	if err != nil || prog == nil {
		return err
	}
	delta, unit, ok := Accrue(prog, ev)
	if !ok || delta == 0 {
		return nil
	}
	if prog.Kind == KindStamp && ParseStampConfig(prog.Config).MembersOnly {
		var member bool
		if err := tx.GetContext(ctx, &member, `
			SELECT EXISTS(SELECT 1 FROM tenant_members WHERE tenant_id = $1 AND customer_id = $2 AND is_active)`,
			tenantID, customerID); err != nil {
			return err
		}
		if !member {
			return nil
		}
	}
	card, err := r.ensureCardTx(ctx, tx, prog, customerID)
	if err != nil {
		return err
	}
	key := idemKey(reason, refID)
	actor := "system"
	inserted, err := r.insertLedgerTx(ctx, tx, card.ID, tenantID, customerID, delta, unit, reason, &refType, refID, &actor, &key)
	if err != nil || !inserted {
		return err
	}
	return r.bumpCounterTx(ctx, tx, card.ID, prog, delta)
}

// reverseTx membalik accrual earn dari sebuah sumber (idempoten via key reverse).
func (r *Repository) reverseTx(ctx context.Context, tx *sqlx.Tx, tenantID uuid.UUID, refType string, refID uuid.UUID) error {
	var earned struct {
		CardID     uuid.UUID `db:"card_id"`
		CustomerID uuid.UUID `db:"customer_id"`
		Delta      float64   `db:"delta"`
		Unit       string    `db:"unit"`
	}
	reason := earnReasonForRef(refType)
	err := tx.GetContext(ctx, &earned, `
		SELECT card_id, customer_id, delta, unit FROM loyalty_ledger
		WHERE tenant_id = $1 AND ref_type = $2 AND ref_id = $3 AND reason = $4`,
		tenantID, refType, refID, reason)
	if errors.Is(err, sql.ErrNoRows) {
		return nil // tak pernah earn → tak ada yang dibalik
	}
	if err != nil {
		return err
	}
	key := "reverse:" + refType + ":" + refID.String()
	actor := "system"
	rt := refType
	inserted, err := r.insertLedgerTx(ctx, tx, earned.CardID, tenantID, earned.CustomerID, -earned.Delta, earned.Unit, ReasonReverse, &rt, &refID, &actor, &key)
	if err != nil || !inserted {
		return err
	}
	_, err = tx.ExecContext(ctx, `
		UPDATE loyalty_cards SET counter = GREATEST(counter - $2, 0), updated_at = NOW() WHERE id = $1`,
		earned.CardID, earned.Delta)
	return err
}

// bumpCounterTx menambah counter kartu + set target (utk stamp tampilan x/target).
func (r *Repository) bumpCounterTx(ctx context.Context, tx *sqlx.Tx, cardID uuid.UUID, prog *Program, delta float64) error {
	var target *float64
	if prog.Kind == KindStamp {
		cfg := ParseStampConfig(prog.Config)
		t := float64(cfg.Target)
		target = &t
	}
	_, err := tx.ExecContext(ctx, `
		UPDATE loyalty_cards SET counter = counter + $2, target = COALESCE($3, target), updated_at = NOW()
		WHERE id = $1`, cardID, delta, target)
	return err
}

// ---------------------------------------------------------------------------
// Redeem (scan kasir)
// ---------------------------------------------------------------------------

// RedeemResult = hasil tebus hadiah (untuk toast kasir & notif customer).
type RedeemResult struct {
	Card        *Card    `json:"card"`
	Program     *Program `json:"program"`
	RewardLabel string   `json:"reward_label"`
}

// RedeemReward menebus hadiah pada kartu (scan kasir). Validasi kelayakan,
// potong counter, catat ledger. staffID untuk jejak actor.
func (r *Repository) RedeemReward(ctx context.Context, tenantID uuid.UUID, cardToken, staffID string) (*RedeemResult, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback() //nolint:errcheck

	var card Card
	err = tx.GetContext(ctx, &card, `
		SELECT * FROM loyalty_cards WHERE tenant_id = $1 AND card_token = $2 FOR UPDATE`, tenantID, cardToken)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrCardNotFound
	}
	if err != nil {
		return nil, err
	}
	prog, err := r.activeProgramTx(ctx, tx, tenantID)
	if err != nil {
		return nil, err
	}
	if prog == nil {
		return nil, ErrNoActiveProgram
	}
	delta, unit, ok := RedeemDelta(prog, &card)
	if !ok {
		return nil, ErrNotRedeemable
	}
	actor := "staff:" + staffID
	if _, err := r.insertLedgerTx(ctx, tx, card.ID, tenantID, card.CustomerID, delta, unit, ReasonRedeemReward, nil, nil, &actor, nil); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE loyalty_cards SET counter = counter + $2, updated_at = NOW() WHERE id = $1`, card.ID, delta); err != nil {
		return nil, err
	}
	card.Counter += delta
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	label := ""
	if prog.Kind == KindStamp {
		label = ParseStampConfig(prog.Config).RewardLabel
	}
	return &RedeemResult{Card: &card, Program: prog, RewardLabel: label}, nil
}

// EarnManual menambah accrual manual dari kasir (mis. tombol "+1 stempel").
func (r *Repository) EarnManual(ctx context.Context, tenantID uuid.UUID, cardToken, staffID string) (*Card, *Program, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback() //nolint:errcheck

	var card Card
	err = tx.GetContext(ctx, &card, `
		SELECT * FROM loyalty_cards WHERE tenant_id = $1 AND card_token = $2 FOR UPDATE`, tenantID, cardToken)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, ErrCardNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	prog, err := r.activeProgramTx(ctx, tx, tenantID)
	if err != nil {
		return nil, nil, err
	}
	if prog == nil {
		return nil, nil, ErrNoActiveProgram
	}
	// Scan "+1" manual hanya untuk stamp. Poin earn otomatis dari nilai transaksi.
	if prog.Kind != KindStamp {
		return nil, nil, errors.New("tambah manual hanya untuk tipe stempel")
	}
	unit := UnitStamp
	delta := 1.0
	actor := "staff:" + staffID
	if _, err := r.insertLedgerTx(ctx, tx, card.ID, tenantID, card.CustomerID, delta, unit, ReasonEarnManual, nil, nil, &actor, nil); err != nil {
		return nil, nil, err
	}
	if err := r.bumpCounterTx(ctx, tx, card.ID, prog, delta); err != nil {
		return nil, nil, err
	}
	card.Counter += delta
	if err := tx.Commit(); err != nil {
		return nil, nil, err
	}
	return &card, prog, nil
}

// SetStamps mengatur jumlah stempel kartu pelanggan ke nilai absolut (admin):
// migrasi catatan manual / koreksi. Selisihnya dicatat di ledger sbg
// adjust_manual (tanpa notif). ≥ target = hadiah siap tebus (counter kumulatif).
func (r *Repository) SetStamps(ctx context.Context, tenantID, customerID uuid.UUID, count int, staffID string) (*Card, *Program, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback() //nolint:errcheck
	prog, err := r.activeProgramTx(ctx, tx, tenantID)
	if err != nil {
		return nil, nil, err
	}
	if prog == nil {
		return nil, nil, ErrNoActiveProgram
	}
	if prog.Kind != KindStamp {
		return nil, nil, errors.New("atur manual hanya untuk tipe stempel")
	}
	var ok bool
	if err := tx.GetContext(ctx, &ok, `SELECT EXISTS(SELECT 1 FROM customers WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL))`, customerID, tenantID); err != nil {
		return nil, nil, err
	}
	if !ok {
		return nil, nil, errors.New("pelanggan tidak ditemukan")
	}
	card, err := r.ensureCardTx(ctx, tx, prog, customerID)
	if err != nil {
		return nil, nil, err
	}
	if err := tx.GetContext(ctx, card, `SELECT * FROM loyalty_cards WHERE id = $1 FOR UPDATE`, card.ID); err != nil {
		return nil, nil, err
	}
	delta := float64(count) - card.Counter
	if delta != 0 {
		actor := "staff:" + staffID
		if _, err := r.insertLedgerTx(ctx, tx, card.ID, tenantID, customerID, delta, UnitStamp, ReasonAdjustManual, nil, nil, &actor, nil); err != nil {
			return nil, nil, err
		}
		if err := r.bumpCounterTx(ctx, tx, card.ID, prog, delta); err != nil {
			return nil, nil, err
		}
		card.Counter = float64(count)
	}
	if err := tx.Commit(); err != nil {
		return nil, nil, err
	}
	return card, prog, nil
}

// ---------------------------------------------------------------------------
// sales.MembershipHook - reward redeem-at-checkout. Loyalty Fase 0 menebus
// hadiah lewat SCAN kasir (bukan di dalam order POS), jadi jalur checkout ini
// dinonaktifkan. Points-redeem-at-checkout menyusul (Fase 1b).
// ---------------------------------------------------------------------------

// PrepareRewardForOrder: tebus hadiah stempel sbg diskon in-order (nilai dari
// config reward_value), dipakai saat kartu stempel pelanggan sudah penuh. XOR
// promo/poin. Mengembalikan (diskon, cardID). err bila bukan stempel / belum
// penuh / nilai hadiah belum diset. Konsumsi stempel ditunda ke lunas
// (RedeemOrderTx) agar poin/stempel tak hangus bila order batal.
// PendingRewards = jumlah hadiah kartu ini yang SUDAH dipasang di booking /
// order yang belum selesai (stempel baru dipotong saat lunas). Wajib dikurangi
// dari hadiah tersedia agar 1 hadiah tak bisa diklaim di dua booking.
func (r *Repository) PendingRewards(ctx context.Context, q sqlx.QueryerContext, cardID uuid.UUID) (int, error) {
	var n int
	err := sqlx.GetContext(ctx, q, &n, `
		SELECT
			(SELECT COUNT(*) FROM bookings
			   WHERE loyalty_reward_card_id = $1 AND COALESCE(loyalty_reward_value, 0) > 0
			     AND loyalty_reward_redeemed_at IS NULL
			     AND status NOT IN ('cancelled', 'expired', 'rejected'))
			+ (SELECT COUNT(*) FROM sales_orders
			   WHERE membership_id = $1 AND reward_redeemed_at IS NULL
			     AND status <> 'cancelled' AND deleted_at IS NULL)`, cardID)
	return n, err
}

// ErrRewardInUse: hadiah sudah dipakai booking/order lain yang belum selesai.
var ErrRewardInUse = errors.New("hadiah sudah dipakai di booking/transaksi lain yang belum selesai, selesaikan atau batalkan dulu")

func (r *Repository) PrepareRewardForOrder(ctx context.Context, tenantID, customerID uuid.UUID, effectiveSubtotal int64) (int64, uuid.UUID, error) {
	prog, err := r.GetProgram(ctx, tenantID)
	if err != nil {
		return 0, uuid.Nil, err
	}
	if prog == nil || !prog.Active || prog.Kind != KindStamp {
		return 0, uuid.Nil, errors.New("program stempel tidak aktif")
	}
	cfg := ParseStampConfig(prog.Config)
	if cfg.RewardValue <= 0 {
		return 0, uuid.Nil, errors.New("nilai hadiah belum diset, atur di pengaturan loyalti")
	}
	card, err := r.GetCard(ctx, tenantID, customerID)
	if err != nil {
		return 0, uuid.Nil, err
	}
	if card == nil || card.Counter < float64(cfg.Target) {
		return 0, uuid.Nil, errors.New("stempel belum penuh untuk tebus hadiah")
	}
	pending, err := r.PendingRewards(ctx, r.db, card.ID)
	if err != nil {
		return 0, uuid.Nil, err
	}
	if card.Counter-float64(pending*cfg.Target) < float64(cfg.Target) {
		return 0, uuid.Nil, ErrRewardInUse
	}
	disc := cfg.RewardValue
	if effectiveSubtotal > 0 && disc > effectiveSubtotal {
		disc = effectiveSubtotal
	}
	return disc, card.ID, nil
}

// ReserveRewardTx: no-op. Konsumsi stempel ditunda ke RedeemOrderTx (saat lunas);
// penanda reward tersimpan di order (membership_id + discount_amount).
func (r *Repository) ReserveRewardTx(ctx context.Context, tx *sqlx.Tx, membershipID, orderID uuid.UUID) error {
	return nil
}

// RedeemOrderTx menebus hadiah stempel saat order lunas: potong `target` stempel
// dari kartu + tulis ledger redeem_reward. Idempoten via idempotency_key +
// reward_redeemed_at. No-op bila order tak pakai reward / sudah ditebus.
func (r *Repository) RedeemOrderTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	var ord struct {
		CustomerID   *uuid.UUID `db:"customer_id"`
		TenantID     uuid.UUID  `db:"tenant_id"`
		MembershipID *uuid.UUID `db:"membership_id"`
		RedeemedAt   *time.Time `db:"reward_redeemed_at"`
	}
	err := tx.GetContext(ctx, &ord, `
		SELECT customer_id, tenant_id, membership_id, reward_redeemed_at
		FROM sales_orders WHERE id = $1 FOR UPDATE`, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if ord.MembershipID == nil || ord.RedeemedAt != nil || ord.CustomerID == nil || *ord.CustomerID == uuid.Nil {
		return nil
	}
	prog, err := r.activeProgramTx(ctx, tx, ord.TenantID)
	if err != nil {
		return err
	}
	// Ganti tipe program antara apply & lunas → jangan potong stempel tipe lain.
	// Tandai selesai (diskon terlanjur diberi) agar tak retry.
	if prog == nil || prog.Kind != KindStamp {
		_, err = tx.ExecContext(ctx, `UPDATE sales_orders SET reward_redeemed_at = NOW() WHERE id = $1`, orderID)
		return err
	}
	cfg := ParseStampConfig(prog.Config)
	card, err := r.ensureCardTx(ctx, tx, prog, *ord.CustomerID)
	if err != nil {
		return err
	}
	delta := -float64(cfg.Target)
	key := idemKey(ReasonRedeemReward, &orderID)
	refType := "sale"
	actor := "system"
	inserted, err := r.insertLedgerTx(ctx, tx, card.ID, ord.TenantID, *ord.CustomerID, delta, UnitStamp, ReasonRedeemReward, &refType, &orderID, &actor, &key)
	if err != nil {
		return err
	}
	if inserted {
		if _, err := tx.ExecContext(ctx, `
			UPDATE loyalty_cards SET counter = GREATEST(counter + $2, 0), updated_at = NOW() WHERE id = $1`,
			card.ID, delta); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, `UPDATE sales_orders SET reward_redeemed_at = NOW() WHERE id = $1`, orderID)
	return err
}

// ReleaseRewardTx mengembalikan stempel yang sudah ditebus bila order dibatalkan/
// dihapus setelah lunas. Idempoten via key reverse. No-op bila belum ditebus.
func (r *Repository) ReleaseRewardTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	var ord struct {
		CustomerID   *uuid.UUID `db:"customer_id"`
		TenantID     uuid.UUID  `db:"tenant_id"`
		MembershipID *uuid.UUID `db:"membership_id"`
		RedeemedAt   *time.Time `db:"reward_redeemed_at"`
	}
	err := tx.GetContext(ctx, &ord, `
		SELECT customer_id, tenant_id, membership_id, reward_redeemed_at
		FROM sales_orders WHERE id = $1 FOR UPDATE`, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if ord.MembershipID == nil || ord.RedeemedAt == nil || ord.CustomerID == nil || *ord.CustomerID == uuid.Nil {
		return nil
	}
	prog, err := r.activeProgramTx(ctx, tx, ord.TenantID)
	if err != nil || prog == nil || prog.Kind != KindStamp {
		return err
	}
	cfg := ParseStampConfig(prog.Config)
	card, err := r.GetCard(ctx, ord.TenantID, *ord.CustomerID)
	if err != nil || card == nil {
		return err
	}
	delta := float64(cfg.Target)
	key := "reverse:" + ReasonRedeemReward + ":" + orderID.String()
	refType := "sale"
	actor := "system"
	inserted, err := r.insertLedgerTx(ctx, tx, card.ID, ord.TenantID, *ord.CustomerID, delta, UnitStamp, ReasonReverse, &refType, &orderID, &actor, &key)
	if err != nil {
		return err
	}
	if inserted {
		if _, err := tx.ExecContext(ctx, `
			UPDATE loyalty_cards SET counter = counter + $2, updated_at = NOW() WHERE id = $1`,
			card.ID, delta); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, `UPDATE sales_orders SET reward_redeemed_at = NULL WHERE id = $1`, orderID)
	return err
}

// ---------------------------------------------------------------------------
// sales.PointsRedeemHook - tukar poin → diskon di order POS (Fase 1b).
// ---------------------------------------------------------------------------

// PreparePointsRedeem memvalidasi & menghitung tebus poin untuk order kasir:
// berapa poin dipakai dan nilai diskon rupiahnya. Tidak menulis apa pun (reserve
// hanya menyimpan kuantitas di order; ledger baru ditulis saat order lunas).
// err bila program bukan tipe poin / tak aktif / tak ada poin yang bisa ditukar.
func (r *Repository) PreparePointsRedeem(ctx context.Context, tenantID, customerID uuid.UUID, effectiveSubtotal, requestedPoints int64) (pointsUsed, rpDiscount int64, err error) {
	prog, err := r.GetProgram(ctx, tenantID)
	if err != nil {
		return 0, 0, err
	}
	if prog == nil || !prog.Active {
		return 0, 0, ErrNoActiveProgram
	}
	if prog.Kind != KindPoints {
		return 0, 0, errors.New("tukar poin hanya untuk program tipe poin")
	}
	card, err := r.GetCard(ctx, tenantID, customerID)
	if err != nil {
		return 0, 0, err
	}
	if card == nil || card.Counter <= 0 {
		return 0, 0, errors.New("pelanggan belum punya poin")
	}
	cfg := ParsePointsConfig(prog.Config)
	used, disc, ok := PointsRedeem(cfg, card.Counter, requestedPoints, effectiveSubtotal)
	if !ok {
		if cfg.MinRedeemPoints > 1 {
			return 0, 0, fmt.Errorf("minimal %d poin per penukaran", cfg.MinRedeemPoints)
		}
		return 0, 0, errors.New("poin tidak bisa ditukar untuk order ini")
	}
	return used, disc, nil
}

// RedeemPointsTx menebus poin yang di-reserve pada order (loyalty_points_used)
// saat order lunas: menulis satu ledger negatif & memotong saldo kartu. Idempoten
// via idempotency_key (reason:orderID) dan penanda loyalty_points_redeemed_at.
// No-op bila order tak pakai poin / sudah ditebus / pelanggan tak ada.
func (r *Repository) RedeemPointsTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	var ord struct {
		CustomerID *uuid.UUID `db:"customer_id"`
		TenantID   uuid.UUID  `db:"tenant_id"`
		Points     int        `db:"loyalty_points_used"`
		RedeemedAt *time.Time `db:"loyalty_points_redeemed_at"`
	}
	err := tx.GetContext(ctx, &ord, `
		SELECT customer_id, tenant_id, COALESCE(loyalty_points_used,0) AS loyalty_points_used,
		       loyalty_points_redeemed_at
		FROM sales_orders WHERE id = $1 FOR UPDATE`, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if ord.Points <= 0 || ord.RedeemedAt != nil || ord.CustomerID == nil || *ord.CustomerID == uuid.Nil {
		return nil
	}
	prog, err := r.activeProgramTx(ctx, tx, ord.TenantID)
	if err != nil {
		return err
	}
	// Program hilang/ganti tipe (bukan poin lagi) antara create & lunas → jangan
	// tulis baris poin ke kartu tipe lain. Tandai selesai agar tak retry
	// (diskon terlanjur diberi saat create; saldo poin sudah di-reset saat ganti).
	if prog == nil || prog.Kind != KindPoints {
		_, err = tx.ExecContext(ctx, `
			UPDATE sales_orders SET loyalty_points_redeemed_at = NOW() WHERE id = $1`, orderID)
		return err
	}
	card, err := r.ensureCardTx(ctx, tx, prog, *ord.CustomerID)
	if err != nil {
		return err
	}
	delta := -float64(ord.Points)
	key := idemKey(ReasonRedeemPoints, &orderID)
	refType := "sale"
	actor := "system"
	inserted, err := r.insertLedgerTx(ctx, tx, card.ID, ord.TenantID, *ord.CustomerID, delta, UnitPoint, ReasonRedeemPoints, &refType, &orderID, &actor, &key)
	if err != nil {
		return err
	}
	if inserted {
		if _, err := tx.ExecContext(ctx, `
			UPDATE loyalty_cards SET counter = GREATEST(counter + $2, 0), updated_at = NOW() WHERE id = $1`,
			card.ID, delta); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, `
		UPDATE sales_orders SET loyalty_points_redeemed_at = NOW() WHERE id = $1`, orderID)
	return err
}

// PointsDiscountValue menghitung nilai diskon rupiah untuk sejumlah poin pada
// sebuah subtotal - hanya baca config program (rp_per_point), TANPA cek saldo
// kartu. Dipakai untuk PRATINJAU (booking preview) agar DP yang ditampilkan
// akurat; nilai final tetap dibatasi saldo saat create via PreparePointsRedeem.
// Tak membocorkan saldo (tak menyentuh kartu customer). 0 bila bukan tipe poin.
func (r *Repository) PointsDiscountValue(ctx context.Context, tenantID uuid.UUID, points, effectiveSubtotal int64) (int64, error) {
	if points <= 0 || effectiveSubtotal <= 0 {
		return 0, nil
	}
	prog, err := r.GetProgram(ctx, tenantID)
	if err != nil {
		return 0, err
	}
	if prog == nil || !prog.Active || prog.Kind != KindPoints {
		return 0, nil
	}
	cfg := ParsePointsConfig(prog.Config)
	// balance=points → clamp hanya oleh yang diminta & subtotal (bukan saldo nyata).
	_, disc, ok := PointsRedeem(cfg, float64(points), points, effectiveSubtotal)
	if !ok {
		return 0, nil
	}
	return disc, nil
}

// RewardDiscountValue = nilai diskon tebus hadiah stempel (ber-cap reward_value,
// dibatasi subtotal) - hanya baca config, TANPA cek kepenuhan kartu. Dipakai
// pratinjau booking agar DP akurat; final tetap diverifikasi (kartu penuh) saat
// create via PrepareRewardForBooking. 0 bila bukan program stempel / nilai 0.
func (r *Repository) RewardDiscountValue(ctx context.Context, tenantID uuid.UUID, effectiveSubtotal int64) (int64, error) {
	if effectiveSubtotal <= 0 {
		return 0, nil
	}
	prog, err := r.GetProgram(ctx, tenantID)
	if err != nil {
		return 0, err
	}
	if prog == nil || !prog.Active || prog.Kind != KindStamp {
		return 0, nil
	}
	cfg := ParseStampConfig(prog.Config)
	if cfg.RewardValue <= 0 {
		return 0, nil
	}
	disc := cfg.RewardValue
	if disc > effectiveSubtotal {
		disc = effectiveSubtotal
	}
	return disc, nil
}

// RedeemBookingPointsTx menebus poin yang di-reserve pada booking (loyalty_points_used)
// saat booking completed + lunas (sejajar accrual stempel): tulis ledger negatif &
// potong saldo. Idempoten via idempotency_key + penanda loyalty_points_redeemed_at.
func (r *Repository) RedeemBookingPointsTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error {
	var bk struct {
		CustomerID    *uuid.UUID `db:"customer_id"`
		TenantID      uuid.UUID  `db:"tenant_id"`
		Status        string     `db:"status"`
		PaymentStatus string     `db:"payment_status"`
		Points        int        `db:"loyalty_points_used"`
		RedeemedAt    *time.Time `db:"loyalty_points_redeemed_at"`
	}
	err := tx.GetContext(ctx, &bk, `
		SELECT customer_id, tenant_id, status, COALESCE(payment_status,'') AS payment_status,
		       COALESCE(loyalty_points_used,0) AS loyalty_points_used, loyalty_points_redeemed_at
		FROM bookings WHERE id = $1 FOR UPDATE`, bookingID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if bk.Points <= 0 || bk.RedeemedAt != nil || bk.CustomerID == nil || *bk.CustomerID == uuid.Nil {
		return nil
	}
	if bk.Status != "completed" || (bk.PaymentStatus != "settled" && bk.PaymentStatus != "paid") {
		return nil
	}
	prog, err := r.activeProgramTx(ctx, tx, bk.TenantID)
	if err != nil {
		return err
	}
	// Program hilang/ganti tipe (bukan poin lagi) antara create & settle → jangan
	// tulis baris poin ke kartu tipe lain. Tandai selesai agar tak retry.
	if prog == nil || prog.Kind != KindPoints {
		_, err = tx.ExecContext(ctx, `
			UPDATE bookings SET loyalty_points_redeemed_at = NOW() WHERE id = $1`, bookingID)
		return err
	}
	card, err := r.ensureCardTx(ctx, tx, prog, *bk.CustomerID)
	if err != nil {
		return err
	}
	delta := -float64(bk.Points)
	key := idemKey(ReasonRedeemPoints, &bookingID)
	refType := "booking"
	actor := "system"
	inserted, err := r.insertLedgerTx(ctx, tx, card.ID, bk.TenantID, *bk.CustomerID, delta, UnitPoint, ReasonRedeemPoints, &refType, &bookingID, &actor, &key)
	if err != nil {
		return err
	}
	if inserted {
		if _, err := tx.ExecContext(ctx, `
			UPDATE loyalty_cards SET counter = GREATEST(counter + $2, 0), updated_at = NOW() WHERE id = $1`,
			card.ID, delta); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, `
		UPDATE bookings SET loyalty_points_redeemed_at = NOW() WHERE id = $1`, bookingID)
	return err
}

// ReleaseBookingPointsTx mengembalikan poin yang sudah ditebus bila booking
// dibatalkan/no-show setelah redeem. Idempoten. No-op bila belum pernah redeem.
func (r *Repository) ReleaseBookingPointsTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error {
	var bk struct {
		CustomerID *uuid.UUID `db:"customer_id"`
		TenantID   uuid.UUID  `db:"tenant_id"`
		Points     int        `db:"loyalty_points_used"`
		RedeemedAt *time.Time `db:"loyalty_points_redeemed_at"`
	}
	err := tx.GetContext(ctx, &bk, `
		SELECT customer_id, tenant_id, COALESCE(loyalty_points_used,0) AS loyalty_points_used,
		       loyalty_points_redeemed_at
		FROM bookings WHERE id = $1 FOR UPDATE`, bookingID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if bk.Points <= 0 || bk.RedeemedAt == nil || bk.CustomerID == nil || *bk.CustomerID == uuid.Nil {
		return nil
	}
	card, err := r.GetCard(ctx, bk.TenantID, *bk.CustomerID)
	if err != nil || card == nil {
		return err
	}
	delta := float64(bk.Points)
	key := "reverse:" + ReasonRedeemPoints + ":" + bookingID.String()
	refType := "booking"
	actor := "system"
	inserted, err := r.insertLedgerTx(ctx, tx, card.ID, bk.TenantID, *bk.CustomerID, delta, UnitPoint, ReasonReverse, &refType, &bookingID, &actor, &key)
	if err != nil {
		return err
	}
	if inserted {
		if _, err := tx.ExecContext(ctx, `
			UPDATE loyalty_cards SET counter = counter + $2, updated_at = NOW() WHERE id = $1`,
			card.ID, delta); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, `
		UPDATE bookings SET loyalty_points_redeemed_at = NULL WHERE id = $1`, bookingID)
	return err
}

// PrepareRewardForBooking: tebus hadiah stempel sbg diskon saat buat booking
// (nilai dari config reward_value, ber-cap ke subtotal). Sama dgn versi POS -
// mengembalikan (diskon, cardID). err bila bukan stempel / kartu belum penuh.
func (r *Repository) PrepareRewardForBooking(ctx context.Context, tenantID, customerID uuid.UUID, effectiveSubtotal int64) (int64, uuid.UUID, error) {
	return r.PrepareRewardForOrder(ctx, tenantID, customerID, effectiveSubtotal)
}

// RedeemBookingRewardTx memotong `target` stempel dari kartu saat booking
// completed+lunas (sejajar accrual) + tulis ledger redeem_reward. Idempoten via
// idempotency_key + loyalty_reward_redeemed_at. No-op bila booking tak pakai
// hadiah / sudah ditebus / belum lunas.
func (r *Repository) RedeemBookingRewardTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error {
	var bk struct {
		CustomerID    *uuid.UUID `db:"customer_id"`
		TenantID      uuid.UUID  `db:"tenant_id"`
		Status        string     `db:"status"`
		PaymentStatus string     `db:"payment_status"`
		RewardValue   int        `db:"loyalty_reward_value"`
		RedeemedAt    *time.Time `db:"loyalty_reward_redeemed_at"`
	}
	err := tx.GetContext(ctx, &bk, `
		SELECT customer_id, tenant_id, status, COALESCE(payment_status,'') AS payment_status,
		       COALESCE(loyalty_reward_value,0) AS loyalty_reward_value, loyalty_reward_redeemed_at
		FROM bookings WHERE id = $1 FOR UPDATE`, bookingID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if bk.RewardValue <= 0 || bk.RedeemedAt != nil || bk.CustomerID == nil || *bk.CustomerID == uuid.Nil {
		return nil
	}
	if bk.Status != "completed" || (bk.PaymentStatus != "settled" && bk.PaymentStatus != "paid") {
		return nil
	}
	prog, err := r.activeProgramTx(ctx, tx, bk.TenantID)
	if err != nil {
		return err
	}
	// Ganti tipe program antara apply & lunas → jangan potong stempel tipe lain.
	// Tandai selesai (diskon terlanjur diberi) agar tak retry.
	if prog == nil || prog.Kind != KindStamp {
		_, err = tx.ExecContext(ctx, `UPDATE bookings SET loyalty_reward_redeemed_at = NOW() WHERE id = $1`, bookingID)
		return err
	}
	cfg := ParseStampConfig(prog.Config)
	card, err := r.ensureCardTx(ctx, tx, prog, *bk.CustomerID)
	if err != nil {
		return err
	}
	delta := -float64(cfg.Target)
	key := idemKey(ReasonRedeemReward, &bookingID)
	refType := "booking"
	actor := "system"
	inserted, err := r.insertLedgerTx(ctx, tx, card.ID, bk.TenantID, *bk.CustomerID, delta, UnitStamp, ReasonRedeemReward, &refType, &bookingID, &actor, &key)
	if err != nil {
		return err
	}
	if inserted {
		if _, err := tx.ExecContext(ctx, `
			UPDATE loyalty_cards SET counter = GREATEST(counter + $2, 0), updated_at = NOW() WHERE id = $1`,
			card.ID, delta); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, `UPDATE bookings SET loyalty_reward_redeemed_at = NOW() WHERE id = $1`, bookingID)
	return err
}

// ReleaseBookingRewardTx mengembalikan stempel yang sudah ditebus bila booking
// dibatalkan/no-show setelah sempat ditebus. Idempoten. No-op bila belum ditebus.
func (r *Repository) ReleaseBookingRewardTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error {
	var bk struct {
		CustomerID  *uuid.UUID `db:"customer_id"`
		TenantID    uuid.UUID  `db:"tenant_id"`
		RewardValue int        `db:"loyalty_reward_value"`
		RedeemedAt  *time.Time `db:"loyalty_reward_redeemed_at"`
	}
	err := tx.GetContext(ctx, &bk, `
		SELECT customer_id, tenant_id, COALESCE(loyalty_reward_value,0) AS loyalty_reward_value,
		       loyalty_reward_redeemed_at
		FROM bookings WHERE id = $1 FOR UPDATE`, bookingID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if bk.RewardValue <= 0 || bk.RedeemedAt == nil || bk.CustomerID == nil || *bk.CustomerID == uuid.Nil {
		return nil
	}
	prog, err := r.activeProgramTx(ctx, tx, bk.TenantID)
	if err != nil || prog == nil || prog.Kind != KindStamp {
		return err
	}
	cfg := ParseStampConfig(prog.Config)
	card, err := r.GetCard(ctx, bk.TenantID, *bk.CustomerID)
	if err != nil || card == nil {
		return err
	}
	delta := float64(cfg.Target)
	key := "reverse:" + ReasonRedeemReward + ":" + bookingID.String()
	refType := "booking"
	actor := "system"
	inserted, err := r.insertLedgerTx(ctx, tx, card.ID, bk.TenantID, *bk.CustomerID, delta, UnitStamp, ReasonReverse, &refType, &bookingID, &actor, &key)
	if err != nil {
		return err
	}
	if inserted {
		if _, err := tx.ExecContext(ctx, `
			UPDATE loyalty_cards SET counter = counter + $2, updated_at = NOW() WHERE id = $1`,
			card.ID, delta); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, `UPDATE bookings SET loyalty_reward_redeemed_at = NULL WHERE id = $1`, bookingID)
	return err
}

// ReleasePointsTx mengembalikan poin yang sudah ditebus bila order dibatalkan/
// dihapus setelah lunas. Idempoten via idempotency_key reverse + penanda yang
// dibersihkan. No-op bila poin belum pernah ditebus.
func (r *Repository) ReleasePointsTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	var ord struct {
		CustomerID *uuid.UUID `db:"customer_id"`
		TenantID   uuid.UUID  `db:"tenant_id"`
		Points     int        `db:"loyalty_points_used"`
		RedeemedAt *time.Time `db:"loyalty_points_redeemed_at"`
	}
	err := tx.GetContext(ctx, &ord, `
		SELECT customer_id, tenant_id, COALESCE(loyalty_points_used,0) AS loyalty_points_used,
		       loyalty_points_redeemed_at
		FROM sales_orders WHERE id = $1 FOR UPDATE`, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if ord.Points <= 0 || ord.RedeemedAt == nil || ord.CustomerID == nil || *ord.CustomerID == uuid.Nil {
		return nil
	}
	card, err := r.GetCard(ctx, ord.TenantID, *ord.CustomerID)
	if err != nil || card == nil {
		return err
	}
	delta := float64(ord.Points)
	key := "reverse:" + ReasonRedeemPoints + ":" + orderID.String()
	refType := "sale"
	actor := "system"
	inserted, err := r.insertLedgerTx(ctx, tx, card.ID, ord.TenantID, *ord.CustomerID, delta, UnitPoint, ReasonReverse, &refType, &orderID, &actor, &key)
	if err != nil {
		return err
	}
	if inserted {
		if _, err := tx.ExecContext(ctx, `
			UPDATE loyalty_cards SET counter = counter + $2, updated_at = NOW() WHERE id = $1`,
			card.ID, delta); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, `
		UPDATE sales_orders SET loyalty_points_redeemed_at = NULL WHERE id = $1`, orderID)
	return err
}

// ---------------------------------------------------------------------------
// Ledger helper
// ---------------------------------------------------------------------------

// insertLedgerTx menyisipkan satu mutasi. Bila idempotency_key diisi & bentrok,
// mengembalikan false (sudah pernah dicatat). Key nil = selalu insert.
func (r *Repository) insertLedgerTx(ctx context.Context, tx *sqlx.Tx, cardID, tenantID, customerID uuid.UUID, delta float64, unit, reason string, refType *string, refID *uuid.UUID, actor, idemKey *string) (bool, error) {
	res, err := tx.ExecContext(ctx, `
		INSERT INTO loyalty_ledger (tenant_id, card_id, customer_id, delta, unit, reason, ref_type, ref_id, actor, idempotency_key)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
		ON CONFLICT (idempotency_key) DO NOTHING`,
		tenantID, cardID, customerID, delta, unit, reason, refType, refID, actor, idemKey)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// ---------------------------------------------------------------------------
// Read APIs
// ---------------------------------------------------------------------------

// CardRow = kartu + nama pelanggan untuk daftar admin.
type CardRow struct {
	Card
	CustomerName  string `db:"customer_name" json:"customer_name"`
	CustomerPhone string `db:"customer_phone" json:"customer_phone"`
}

// ListCards mengembalikan pemegang kartu tenant (terbaru dulu).
func (r *Repository) ListCards(ctx context.Context, tenantID uuid.UUID, limit, offset int) ([]CardRow, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows := []CardRow{}
	err := r.db.SelectContext(ctx, &rows, `
		SELECT lc.*, c.name AS customer_name, c.phone AS customer_phone
		FROM loyalty_cards lc
		JOIN customers c ON c.id = lc.customer_id
		WHERE lc.tenant_id = $1
		ORDER BY lc.updated_at DESC
		LIMIT $2 OFFSET $3`, tenantID, limit, offset)
	return rows, err
}

// Stats = ringkasan metrik program untuk dashboard admin.
type Stats struct {
	Cardholders   int `db:"cardholders" json:"cardholders"`
	StampsMonth   int `db:"stamps_month" json:"stamps_month"`
	RedeemedTotal int `db:"redeemed_total" json:"redeemed_total"`
}

// Summary mengembalikan metrik ringkas tenant (pemegang kartu, accrual bulan
// berjalan, total tebus) - DIFILTER ke unit tipe program saat ini agar angka tak
// tercampur saat tenant pernah ganti tipe (mis. stempel lama + poin baru).
// `unit` = UnitStamp/UnitPoint sesuai kind aktif.
func (r *Repository) Summary(ctx context.Context, tenantID uuid.UUID, unit string) (*Stats, error) {
	var s Stats
	err := r.db.GetContext(ctx, &s, `
		SELECT
			(SELECT COUNT(*) FROM loyalty_cards k WHERE k.tenant_id = $1
			   AND (k.counter <> 0 OR EXISTS (SELECT 1 FROM loyalty_ledger l JOIN loyalty_programs p ON p.tenant_id = l.tenant_id
			        WHERE l.card_id = k.id AND l.unit = (CASE p.kind WHEN 'points' THEN 'point' WHEN 'balance' THEN 'balance' WHEN 'visit_pack' THEN 'visit' ELSE 'stamp' END)
					  AND l.created_at >= COALESCE(p.kind_changed_at, '-infinity')))) AS cardholders,
			(SELECT COALESCE(SUM(delta),0) FROM loyalty_ledger
			   WHERE tenant_id = $1 AND unit = $2 AND delta > 0
			     AND created_at >= COALESCE((SELECT kind_changed_at FROM loyalty_programs WHERE tenant_id = $1), '-infinity')
			     AND reason IN ('earn_booking','earn_sale','earn_manual')
			     AND created_at >= date_trunc('month', now())) AS stamps_month,
			(SELECT COALESCE(SUM(CASE
			          WHEN reason = 'redeem_reward' THEN 1      -- stempel: jumlah hadiah ditebus
			          WHEN reason = 'redeem_points' THEN -delta -- poin: total poin ditukar
			          ELSE 0 END), 0) FROM loyalty_ledger
			   WHERE tenant_id = $1 AND unit = $2
			     AND created_at >= COALESCE((SELECT kind_changed_at FROM loyalty_programs WHERE tenant_id = $1), '-infinity')
			     AND reason IN ('redeem_reward','redeem_points')) AS redeemed_total`,
		tenantID, unit)
	if err != nil {
		return nil, err
	}
	return &s, nil
}

// ActivityRow = satu baris aktivitas terbaru (ledger + nama pelanggan).
type ActivityRow struct {
	LedgerEntry
	CustomerName string `db:"customer_name" json:"customer_name"`
}

// RecentActivity mengembalikan mutasi terbaru tenant (lintas kartu) + nama.
func (r *Repository) RecentActivity(ctx context.Context, tenantID uuid.UUID, limit int) ([]ActivityRow, error) {
	if limit <= 0 || limit > 50 {
		limit = 8
	}
	rows := []ActivityRow{}
	err := r.db.SelectContext(ctx, &rows, `
		SELECT l.*, COALESCE(c.name,'') AS customer_name
		FROM loyalty_ledger l
		JOIN customers c ON c.id = l.customer_id
		JOIN loyalty_programs p ON p.tenant_id = l.tenant_id
		WHERE l.tenant_id = $1 AND l.unit = (CASE p.kind WHEN 'points' THEN 'point' WHEN 'balance' THEN 'balance' WHEN 'visit_pack' THEN 'visit' ELSE 'stamp' END)
		  AND l.created_at >= COALESCE(p.kind_changed_at, '-infinity')
		ORDER BY l.created_at DESC LIMIT $2`, tenantID, limit)
	return rows, err
}

// HistoryRow = mutasi kartu + nama staf (actor "staff:<uuid>") + saldo setelahnya.
type HistoryRow struct {
	LedgerEntry
	ActorName    string  `db:"actor_name" json:"actor_name"`
	BalanceAfter float64 `db:"-" json:"balance_after"`
	// RefLabel: konteks sumber (mis. "Studio A · 3 Des 2026" / "INV-0012").
	RefLabel string `db:"ref_label" json:"ref_label"`
	// RewardValue: potongan rupiah yg diberikan saat tebus hadiah via booking.
	RewardValue int64 `db:"reward_value" json:"reward_value"`
}

// CustomerHistory = riwayat stempel/poin pelanggan (tipe program sekarang),
// terbaru dulu, dgn saldo berjalan dihitung mundur dari counter kartu.
func (r *Repository) CustomerHistory(ctx context.Context, tenantID, customerID uuid.UUID, limit int) ([]HistoryRow, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	var counter float64
	err := r.db.GetContext(ctx, &counter, `SELECT counter FROM loyalty_cards WHERE tenant_id = $1 AND customer_id = $2`, tenantID, customerID)
	if errors.Is(err, sql.ErrNoRows) {
		return []HistoryRow{}, nil
	}
	if err != nil {
		return nil, err
	}
	rows := []HistoryRow{}
	err = r.db.SelectContext(ctx, &rows, `
		SELECT l.*, COALESCE(u.name, '') AS actor_name,
			COALESCE(CASE
				WHEN l.ref_type = 'booking' THEN concat_ws(' · ', rs.name, to_char(b.start_time AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY HH24:MI'))
				WHEN l.ref_type IN ('sale', 'order', 'sales_order') THEN so.order_number
			END, '') AS ref_label,
			CASE WHEN l.reason = 'redeem_reward' AND l.ref_type = 'booking' THEN COALESCE(b.loyalty_reward_value, 0)::bigint ELSE 0 END AS reward_value
		FROM loyalty_ledger l
		JOIN loyalty_programs p ON p.tenant_id = l.tenant_id
		LEFT JOIN users u ON l.actor LIKE 'staff:%' AND u.id::text = substring(l.actor from 7)
		LEFT JOIN bookings b ON l.ref_type = 'booking' AND b.id = l.ref_id
		LEFT JOIN resources rs ON rs.id = b.resource_id
		LEFT JOIN sales_orders so ON l.ref_type IN ('sale', 'order', 'sales_order') AND so.id = l.ref_id
		WHERE l.tenant_id = $1 AND l.customer_id = $2`+ledgerEraSQL+`
		ORDER BY l.created_at DESC LIMIT $3`, tenantID, customerID, limit)
	if err != nil {
		return nil, err
	}
	bal := counter
	for i := range rows {
		rows[i].BalanceAfter = bal
		bal -= rows[i].Delta
	}
	return rows, nil
}

const ledgerEraSQL = ` AND l.unit = (CASE p.kind WHEN 'points' THEN 'point' WHEN 'balance' THEN 'balance' WHEN 'visit_pack' THEN 'visit' ELSE 'stamp' END)
		  AND l.created_at >= COALESCE(p.kind_changed_at, '-infinity')`

// LedgerForCard mengembalikan riwayat mutasi satu kartu (terbaru dulu).
func (r *Repository) LedgerForCard(ctx context.Context, cardID uuid.UUID, limit int) ([]LedgerEntry, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows := []LedgerEntry{}
	err := r.db.SelectContext(ctx, &rows, `
		SELECT l.* FROM loyalty_ledger l
		JOIN loyalty_programs p ON p.tenant_id = l.tenant_id
		WHERE l.card_id = $1 AND l.unit = (CASE p.kind WHEN 'points' THEN 'point' WHEN 'balance' THEN 'balance' WHEN 'visit_pack' THEN 'visit' ELSE 'stamp' END)
		  AND l.created_at >= COALESCE(p.kind_changed_at, '-infinity')
		ORDER BY l.created_at DESC LIMIT $2`, cardID, limit)
	return rows, err
}

// CustomerCardRow = kartu + konteks tenant/program utk app pelanggan (lintas tenant).
type CustomerCardRow struct {
	Card
	Kind       string  `db:"kind"`
	BrandColor string  `db:"brand_color"`
	ProgramCfg JSONRaw `db:"config"`
	TenantName string  `db:"tenant_name"`
	// snapshot plan (gate, tak diserialisasi).
	Plan      string     `db:"plan"`
	PlanStat  string     `db:"subscription_status"`
	PlanUntil *time.Time `db:"subscription_current_period_end"`
}

// ListByCustomer mengembalikan kartu loyalti pelanggan di semua tenant (program
// aktif & plan mengizinkan).
func (r *Repository) ListByCustomer(ctx context.Context, customerID uuid.UUID) ([]CustomerCardRow, error) {
	all := []CustomerCardRow{}
	err := r.db.SelectContext(ctx, &all, `
		SELECT lc.*, p.kind, p.brand_color, p.config, t.name AS tenant_name,
			t.plan, t.subscription_status, t.subscription_current_period_end
		FROM loyalty_cards lc
		JOIN loyalty_programs p ON p.id = lc.program_id
		JOIN tenants t ON t.id = lc.tenant_id
		WHERE lc.customer_id = $1 AND p.active = TRUE
		ORDER BY lc.updated_at DESC`, customerID)
	if err != nil {
		return nil, err
	}
	rows := make([]CustomerCardRow, 0, len(all))
	for _, row := range all {
		if !IsImplemented(row.Kind) {
			continue
		}
		if access.HasFeature(row.Plan, row.PlanStat, access.FeatureMembershipEnabled, row.PlanUntil) {
			rows = append(rows, row)
		}
	}
	return rows, nil
}

// CardByTenant mengembalikan kartu pelanggan di satu tenant + program (utk DTO).
func (r *Repository) CardByTenant(ctx context.Context, tenantID, customerID uuid.UUID) (*Program, *Card, error) {
	return r.CardFor(ctx, tenantID, customerID)
}

// GetCard mengembalikan kartu (tenant, customer) read-only (nil bila belum ada).
func (r *Repository) GetCard(ctx context.Context, tenantID, customerID uuid.UUID) (*Card, error) {
	var card Card
	err := r.db.GetContext(ctx, &card, `
		SELECT * FROM loyalty_cards WHERE tenant_id = $1 AND customer_id = $2`, tenantID, customerID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &card, nil
}

// MarkNotified mengambil & menandai (notified_at) baris ledger earn/redeem yang
// belum dinotifikasi untuk (tenant, customer). Idempoten: baris yang sudah
// ditandai tak terambil lagi. Mengembalikan total stempel earn & jumlah redeem.
func (r *Repository) MarkNotified(ctx context.Context, tenantID, customerID uuid.UUID) (earnDelta float64, redeemed int, err error) {
	rows := []struct {
		Delta  float64 `db:"delta"`
		Reason string  `db:"reason"`
	}{}
	err = r.db.SelectContext(ctx, &rows, `
		UPDATE loyalty_ledger SET notified_at = now()
		WHERE tenant_id = $1 AND customer_id = $2 AND notified_at IS NULL
		  AND reason IN ($3,$4,$5,$6)
		RETURNING delta, reason`,
		tenantID, customerID,
		ReasonEarnBooking, ReasonEarnSale, ReasonEarnManual, ReasonRedeemReward)
	if err != nil {
		return 0, 0, err
	}
	for _, row := range rows {
		switch row.Reason {
		case ReasonRedeemReward:
			redeemed++
		default:
			if row.Delta > 0 {
				earnDelta += row.Delta
			}
		}
	}
	return earnDelta, redeemed, nil
}

// CardByToken mencari kartu via token QR di satu tenant (read-only, untuk
// pratinjau kasir sebelum aksi). Mengembalikan program aktif + kartu.
func (r *Repository) CardByToken(ctx context.Context, tenantID uuid.UUID, cardToken string) (*Program, *Card, error) {
	var card Card
	err := r.db.GetContext(ctx, &card, `
		SELECT * FROM loyalty_cards WHERE tenant_id = $1 AND card_token = $2`, tenantID, cardToken)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, ErrCardNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	prog, err := r.GetProgram(ctx, tenantID)
	if err != nil {
		return nil, nil, err
	}
	if prog == nil {
		return nil, nil, ErrNoActiveProgram
	}
	return prog, &card, nil
}

// TenantName mengembalikan nama tenant (untuk render kartu).
func (r *Repository) TenantName(ctx context.Context, tenantID uuid.UUID) (string, error) {
	var name string
	err := r.db.GetContext(ctx, &name, `SELECT name FROM tenants WHERE id = $1`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return name, err
}

// CustomerName mengembalikan nama pelanggan (untuk render kartu).
func (r *Repository) CustomerName(ctx context.Context, customerID uuid.UUID) (string, error) {
	var name string
	err := r.db.GetContext(ctx, &name, `SELECT COALESCE(name,'') FROM customers WHERE id = $1`, customerID)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return name, err
}

// ---------------------------------------------------------------------------
// util
// ---------------------------------------------------------------------------

func newCardToken() string {
	return "lc_" + strings.ReplaceAll(uuid.NewString(), "-", "")
}

func idemKey(reason string, refID *uuid.UUID) string {
	if refID == nil {
		return ""
	}
	return fmt.Sprintf("%s:%s", reason, refID.String())
}

func earnReasonForRef(refType string) string {
	switch refType {
	case "booking":
		return ReasonEarnBooking
	case "sale":
		return ReasonEarnSale
	}
	return ""
}

// customerIDByPhone mencari customer dari nomor HP (format apa pun: +62/62/08).
func (r *Repository) customerIDByPhone(ctx context.Context, phone string) (uuid.UUID, bool) {
	d := ""
	for _, ch := range phone {
		if ch >= '0' && ch <= '9' {
			d += string(ch)
		}
	}
	d = strings.TrimPrefix(d, "62")
	d = strings.TrimPrefix(d, "0")
	if len(d) < 8 {
		return uuid.Nil, false
	}
	var id uuid.UUID
	err := r.db.GetContext(ctx, &id, `
		SELECT id FROM customers
		WHERE regexp_replace(regexp_replace(regexp_replace(COALESCE(phone, ''), '\D', '', 'g'), '^62', ''), '^0', '') = $1
		ORDER BY created_at ASC
		LIMIT 1`, d)
	if err != nil {
		return uuid.Nil, false
	}
	return id, true
}

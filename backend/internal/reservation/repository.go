package reservation

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/helwiza/backend/internal/fnboption"
	"github.com/helwiza/backend/internal/platform/phonenum"

	"github.com/helwiza/backend/internal/bookingform"
	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/helwiza/backend/internal/platform/paymethods"
	"github.com/lib/pq"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/redis/go-redis/v9"

	"github.com/helwiza/backend/internal/platform/audit"
	"github.com/helwiza/backend/internal/platform/bookingslot"
	"github.com/helwiza/backend/internal/tenant"
)

// holdMinutes = lama booking 'pending' memegang slot sebelum kedaluwarsa.
const holdMinutes = 15

// occupiedSlotSQL = predikat "booking ini mengunci slot": committed, ATAU
// pending yang masih dalam masa hold / sedang menunggu verifikasi pembayaran /
// sudah di-"Jalankan tanpa DP" admin (deposit_override_active - tak ikut
// auto-batal, jadi wajib tetap mengunci agar slot tak dobel).
// Dipakai bare (tanpa alias) pada query single-table bookings.
const occupiedSlotSQL = `(
	status IN ('confirmed','active','ongoing','completed','no_show')
	OR (status = 'pending' AND (
		hold_until > NOW()
		OR payment_status = 'awaiting_verification'
		OR COALESCE(deposit_override_active, false)
	))
)`

// StockHook = kait inventory (opsional) untuk potong/kembali stok F&B booking.
// Diimplement oleh inventory.Repository; nil = modul tak terpasang.
type StockHook interface {
	ApplyBookingItemSaleTx(ctx context.Context, tx *sqlx.Tx, tenantID, orderItemID, fnbItemID uuid.UUID, qty float64, actorID *uuid.UUID) error
	ReturnBookingSaleTx(ctx context.Context, tx *sqlx.Tx, tenantID, bookingID uuid.UUID, actorID *uuid.UUID) error
	// ReturnBookingItemTx mengembalikan `fraction` (0..1) dari stok bersih yang
	// terpotong untuk satu baris order_item (kurangi/hapus pesanan).
	ReturnBookingItemTx(ctx context.Context, tx *sqlx.Tx, tenantID, orderItemID uuid.UUID, fraction float64, actorID *uuid.UUID) error
	CheckAvailable(ctx context.Context, tenantID, fnbItemID uuid.UUID, qty float64) error
}

// MembershipHook = kait kartu stempel/membership (opsional, Fase 2). Menambah
// progress stempel saat booking eligible (completed + paid) & membalik saat
// batal/no-show. Diimplement oleh membership.Repository; nil = no-op.
type MembershipHook interface {
	EarnBookingTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error
	ReverseBookingTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error
}

// PointsRedeemHook = kait tukar poin loyalti → diskon booking (Fase 1b). Diimplement
// oleh loyalty.Repository; nil = no-op. PreparePointsRedeem menghitung poin & diskon
// saat buat booking (disimpan sbg kuantitas); RedeemBookingPointsTx menulis ledger
// negatif saat booking completed+lunas; ReleaseBookingPointsTx mengembalikan poin
// saat booking dibatalkan/no-show setelah redeem.
type PointsRedeemHook interface {
	PreparePointsRedeem(ctx context.Context, tenantID, customerID uuid.UUID, effectiveSubtotal, requestedPoints int64) (pointsUsed, rpDiscount int64, err error)
	PointsDiscountValue(ctx context.Context, tenantID uuid.UUID, points, effectiveSubtotal int64) (int64, error)
	RedeemBookingPointsTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error
	ReleaseBookingPointsTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error
	// Tebus hadiah stempel saat booking (kartu penuh → diskon ber-cap reward_value).
	PrepareRewardForBooking(ctx context.Context, tenantID, customerID uuid.UUID, effectiveSubtotal int64) (discount int64, cardID uuid.UUID, err error)
	RewardDiscountValue(ctx context.Context, tenantID uuid.UUID, effectiveSubtotal int64) (int64, error)
	RedeemBookingRewardTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error
	ReleaseBookingRewardTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID) error
}

type Repository struct {
	db         *sqlx.DB
	rdb        *redis.Client
	stock      StockHook
	membership MembershipHook
	points     PointsRedeemHook
}

// SetStockHook memasang kait inventory (dipanggil dari wiring main bila modul ada).
func (r *Repository) SetStockHook(h StockHook) { r.stock = h }

// SetMembershipHook memasang kait kartu stempel/membership (Fase 2).
func (r *Repository) SetMembershipHook(h MembershipHook) { r.membership = h }

// SetPointsRedeemHook memasang kait tukar poin loyalti di booking (Fase 1b).
func (r *Repository) SetPointsRedeemHook(h PointsRedeemHook) { r.points = h }

// PreparePointsRedeem meneruskan ke hook loyalti (dipakai service saat buat booking).
// Mengembalikan 0,0 tanpa error bila hook tak terpasang.
func (r *Repository) PreparePointsRedeem(ctx context.Context, tenantID, customerID uuid.UUID, effectiveSubtotal, requestedPoints int64) (int64, int64, error) {
	if r.points == nil {
		return 0, 0, nil
	}
	return r.points.PreparePointsRedeem(ctx, tenantID, customerID, effectiveSubtotal, requestedPoints)
}

// PrepareRewardForBooking meneruskan ke hook loyalti (tebus hadiah stempel saat
// buat booking). Mengembalikan 0,Nil tanpa error bila hook tak terpasang.
func (r *Repository) PrepareRewardForBooking(ctx context.Context, tenantID, customerID uuid.UUID, effectiveSubtotal int64) (int64, uuid.UUID, error) {
	if r.points == nil {
		return 0, uuid.Nil, nil
	}
	return r.points.PrepareRewardForBooking(ctx, tenantID, customerID, effectiveSubtotal)
}

// PointsDiscountValue meneruskan ke hook loyalti (dipakai PreviewBooking untuk DP
// akurat). 0 tanpa error bila hook tak terpasang.
func (r *Repository) PointsDiscountValue(ctx context.Context, tenantID uuid.UUID, points, effectiveSubtotal int64) (int64, error) {
	if r.points == nil {
		return 0, nil
	}
	return r.points.PointsDiscountValue(ctx, tenantID, points, effectiveSubtotal)
}

// RewardDiscountValue meneruskan ke hook loyalti (pratinjau diskon tebus hadiah
// stempel utk DP akurat). 0 tanpa error bila hook tak terpasang.
func (r *Repository) RewardDiscountValue(ctx context.Context, tenantID uuid.UUID, effectiveSubtotal int64) (int64, error) {
	if r.points == nil {
		return 0, nil
	}
	return r.points.RewardDiscountValue(ctx, tenantID, effectiveSubtotal)
}

// AccrueBookingRewards = entrypoint publik accrual loyalti booking (earn kartu +
// tukar poin). Idempoten & self-gating: hanya berefek saat booking completed &
// lunas (settled/paid), dedupe via ledger. Dirancang untuk dipanggil dari JALUR
// PEMBAYARAN MANA PUN yang bisa membuat booking lunas - reservation (cash settle,
// status→completed), billing (verifikasi/checkout manual), gateway (midtrans) -
// supaya earn & redeem tak bergantung pada satu jalur saja. Aman dipanggil
// berulang / terlalu sering (no-op bila belum completed+lunas atau sudah tercatat).
func (r *Repository) AccrueBookingRewards(ctx context.Context, bookingID uuid.UUID) {
	r.earnBookingBestEffort(ctx, bookingID)
}

// earnBookingBestEffort menjalankan accrual membership booking di tx terpisah
// (best-effort: kegagalan tak menggagalkan perubahan status/pembayaran booking).
// Idempoten via ledger - aman dipanggil dari beberapa titik (completed/settle).
func (r *Repository) earnBookingBestEffort(ctx context.Context, bookingID uuid.UUID) {
	if r.membership == nil && r.points == nil {
		return
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	if r.membership != nil {
		if err := r.membership.EarnBookingTx(ctx, tx, bookingID); err != nil {
			return
		}
	}
	// Tukar poin: potong saldo (ledger negatif) saat booking completed+lunas.
	if r.points != nil {
		if err := r.points.RedeemBookingPointsTx(ctx, tx, bookingID); err != nil {
			return
		}
		// Tebus hadiah stempel: potong `target` stempel saat booking completed+lunas.
		if err := r.points.RedeemBookingRewardTx(ctx, tx, bookingID); err != nil {
			return
		}
	}
	_ = tx.Commit()
}

// reverseBookingBestEffort membalik progress stempel booking (best-effort).
func (r *Repository) reverseBookingBestEffort(ctx context.Context, bookingID uuid.UUID) {
	if r.membership == nil && r.points == nil {
		return
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	if r.membership != nil {
		if err := r.membership.ReverseBookingTx(ctx, tx, bookingID); err != nil {
			return
		}
	}
	// Tukar poin: kembalikan poin yang sudah ditebus bila booking batal/no-show.
	if r.points != nil {
		if err := r.points.ReleaseBookingPointsTx(ctx, tx, bookingID); err != nil {
			return
		}
		// Tebus hadiah stempel: kembalikan stempel bila booking batal/no-show.
		if err := r.points.ReleaseBookingRewardTx(ctx, tx, bookingID); err != nil {
			return
		}
	}
	_ = tx.Commit()
}

// LogAudit menulis entri log aktivitas terpusat (best-effort).
func (r *Repository) LogAudit(ctx context.Context, tenantID uuid.UUID, actorUserID *uuid.UUID, action, resourceType string, resourceID *uuid.UUID, metadata map[string]any) {
	audit.Log(ctx, r.db, tenantID, actorUserID, action, resourceType, resourceID, metadata)
}

func NewRepository(db *sqlx.DB, rdb ...*redis.Client) *Repository {
	var client *redis.Client
	if len(rdb) > 0 {
		client = rdb[0]
	}
	return &Repository{db: db, rdb: client}
}

func (r *Repository) cacheGet(ctx context.Context, key string, dest any) bool {
	if r.rdb == nil {
		return false
	}
	val, err := r.rdb.Get(ctx, key).Result()
	if err != nil {
		return false
	}
	return json.Unmarshal([]byte(val), dest) == nil
}

func (r *Repository) cacheSet(ctx context.Context, key string, value any, ttl time.Duration) {
	if r.rdb == nil {
		return
	}
	if raw, err := json.Marshal(value); err == nil {
		_ = r.rdb.Set(ctx, key, raw, ttl).Err()
	}
}

func reservationPublicBookingCacheKey(token uuid.UUID) string {
	return fmt.Sprintf("reservation:booking:public:%s", token.String())
}

func reservationCustomerBookingCacheKey(bookingID, customerID uuid.UUID) string {
	return fmt.Sprintf("reservation:booking:customer:%s:%s", bookingID.String(), customerID.String())
}

func reservationAdminBookingCacheKey(bookingID, tenantID uuid.UUID) string {
	return fmt.Sprintf("reservation:booking:admin:%s:%s", bookingID.String(), tenantID.String())
}

func reservationActiveSessionsCacheKey(tenantID uuid.UUID) string {
	return fmt.Sprintf("reservation:booking:active:%s", tenantID.String())
}

func reservationTenantPaymentMethodsCacheKey(tenantID uuid.UUID) string {
	return fmt.Sprintf("reservation:payment-methods:%s", tenantID.String())
}

func reservationTenantBookingsCacheKey(tenantID uuid.UUID, status string) string {
	status = strings.ToLower(strings.TrimSpace(status))
	if status == "" {
		status = "all"
	}
	return fmt.Sprintf("reservation:booking:list:%s:%s", tenantID.String(), status)
}

func bookingAnalyticsWindowStart(now time.Time, days int) time.Time {
	start, _ := bookingAnalyticsWindow(now, days)
	return start
}

// bookingAnalyticsWindow: [00:00 hari (days-1) lalu, 00:00 besok) di zona waktu
// `now`. Batas atas wajib: booking mendatang (start_time > hari ini) bukan
// omzet hari ini - omzet booking dicatat di tanggal main.
func bookingAnalyticsWindow(now time.Time, days int) (time.Time, time.Time) {
	if days <= 0 {
		days = 30
	}
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	return today.AddDate(0, 0, -(days - 1)), today.AddDate(0, 0, 1)
}

// tenantNow: waktu sekarang di timezone tenant (default Asia/Jakarta).
func (r *Repository) tenantNow(ctx context.Context, tenantID uuid.UUID) time.Time {
	var tz string
	_ = r.db.GetContext(ctx, &tz, `SELECT COALESCE(NULLIF(BTRIM(timezone), ''), 'Asia/Jakarta') FROM tenants WHERE id = $1`, tenantID)
	loc, err := time.LoadLocation(tz)
	if err != nil {
		loc, err = time.LoadLocation("Asia/Jakarta")
		if err != nil {
			loc = time.FixedZone("WIB", 7*3600)
		}
	}
	return time.Now().In(loc)
}

func (r *Repository) InvalidateBookingCache(ctx context.Context, booking Booking) {
	if r.rdb == nil {
		return
	}
	keys := []string{
		reservationActiveSessionsCacheKey(booking.TenantID),
		reservationTenantBookingsCacheKey(booking.TenantID, ""),
		reservationTenantBookingsCacheKey(booking.TenantID, booking.Status),
	}
	if booking.AccessToken != uuid.Nil {
		keys = append(keys, reservationPublicBookingCacheKey(booking.AccessToken))
	}
	if booking.CustomerID != uuid.Nil {
		keys = append(keys, reservationCustomerBookingCacheKey(booking.ID, booking.CustomerID))
	}
	keys = append(keys, reservationAdminBookingCacheKey(booking.ID, booking.TenantID))
	_ = r.rdb.Del(ctx, keys...).Err()
}

func (r *Repository) InvalidateBookingCacheByID(ctx context.Context, bookingID uuid.UUID) {
	if r.rdb == nil {
		return
	}
	var booking Booking
	if err := r.db.GetContext(ctx, &booking, `
		SELECT *
		FROM bookings
		WHERE id = $1
		LIMIT 1`, bookingID); err != nil {
		return
	}
	r.InvalidateBookingCache(ctx, booking)
}

type BookingEventInput struct {
	BookingID   uuid.UUID
	TenantID    uuid.UUID
	CustomerID  *uuid.UUID
	ActorUserID *uuid.UUID
	ActorType   string
	ActorName   string
	ActorEmail  string
	ActorRole   string
	EventType   string
	Title       string
	Description string
	Metadata    map[string]any
}

func (r *Repository) CreateBookingEvent(ctx context.Context, exec sqlx.ExtContext, input BookingEventInput) error {
	if input.ActorType == "" {
		input.ActorType = "system"
	}
	if input.Title == "" {
		input.Title = input.EventType
	}
	metadata, _ := json.Marshal(input.Metadata)
	if len(metadata) == 0 {
		metadata = []byte(`{}`)
	}
	_, err := exec.ExecContext(ctx, `
		INSERT INTO booking_events (
			id, booking_id, tenant_id, customer_id, actor_user_id, actor_type, actor_name, actor_email, actor_role, event_type, title, description, metadata, created_at
		) VALUES (
			$1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW()
		)`,
		uuid.New(),
		input.BookingID,
		input.TenantID,
		input.CustomerID,
		input.ActorUserID,
		input.ActorType,
		input.ActorName,
		input.ActorEmail,
		input.ActorRole,
		input.EventType,
		input.Title,
		input.Description,
		metadata,
	)
	return err
}

func (r *Repository) GetTenantSlug(ctx context.Context, tenantID uuid.UUID) (string, error) {
	var slug string
	err := r.db.GetContext(ctx, &slug, `SELECT slug FROM tenants WHERE id = $1 LIMIT 1`, tenantID)
	if err != nil {
		return "", err
	}
	return slug, nil
}

func (r *Repository) GetTenantTimezone(ctx context.Context, tenantID uuid.UUID) (string, error) {
	var timezone string
	err := r.db.GetContext(ctx, &timezone, `
		SELECT COALESCE(NULLIF(BTRIM(timezone), ''), 'Asia/Jakarta')
		FROM tenants
		WHERE id = $1
		LIMIT 1`, tenantID)
	return timezone, err
}

func (r *Repository) GetTenantOperatingHours(ctx context.Context, tenantID uuid.UUID) (string, string, bool, error) {
	var row struct {
		OpenTime  string `db:"open_time"`
		CloseTime string `db:"close_time"`
		Is24h     bool   `db:"is_24h"`
	}
	err := r.db.GetContext(ctx, &row, `
		SELECT
			COALESCE(NULLIF(BTRIM(open_time), ''), '09:00') AS open_time,
			COALESCE(NULLIF(BTRIM(close_time), ''), '22:00') AS close_time,
			COALESCE(is_24h, FALSE) AS is_24h
		FROM tenants
		WHERE id = $1
		LIMIT 1`, tenantID)
	return row.OpenTime, row.CloseTime, row.Is24h, err
}

// GetOperatingWindowForDate mengembalikan jam operasional EFEKTIF untuk satu
// tanggal lokal tenant. Prioritas resolusi: tenant_date_overrides (tanggal
// spesifik) > tenant_weekly_hours (per hari) > kolom lama tenants (fallback).
// weekday: 0=Minggu .. 6=Sabtu (ikut time.Weekday). isClosed=true berarti
// tutup pada tanggal itu (open/close diabaikan).
func (r *Repository) GetOperatingWindowForDate(ctx context.Context, tenantID uuid.UUID, localDate time.Time) (openTime, closeTime string, is24h, isClosed bool, err error) {
	weekday := int(localDate.Weekday())
	onDate := localDate.Format("2006-01-02")
	var row struct {
		OpenTime  string `db:"open_time"`
		CloseTime string `db:"close_time"`
		Is24h     bool   `db:"is_24h"`
		IsClosed  bool   `db:"is_closed"`
	}
	queryErr := r.db.GetContext(ctx, &row, `
		WITH base AS (
			SELECT
				COALESCE(NULLIF(BTRIM(open_time), ''), '09:00') AS open_time,
				COALESCE(NULLIF(BTRIM(close_time), ''), '22:00') AS close_time,
				COALESCE(is_24h, FALSE) AS is_24h
			FROM tenants WHERE id = $1 LIMIT 1
		),
		wk AS (
			SELECT is_closed, is_24h,
				to_char(open_time, 'HH24:MI') AS open_time,
				to_char(close_time, 'HH24:MI') AS close_time
			FROM tenant_weekly_hours WHERE tenant_id = $1 AND weekday = $2 LIMIT 1
		),
		ov AS (
			SELECT is_closed, is_24h,
				to_char(open_time, 'HH24:MI') AS open_time,
				to_char(close_time, 'HH24:MI') AS close_time
			FROM tenant_date_overrides WHERE tenant_id = $1 AND on_date = $3 LIMIT 1
		)
		SELECT
			COALESCE(ov.is_closed, wk.is_closed, FALSE) AS is_closed,
			COALESCE(ov.is_24h, wk.is_24h, base.is_24h) AS is_24h,
			COALESCE(ov.open_time, wk.open_time, base.open_time) AS open_time,
			COALESCE(ov.close_time, wk.close_time, base.close_time) AS close_time
		FROM base
		LEFT JOIN wk ON TRUE
		LEFT JOIN ov ON TRUE`, tenantID, weekday, onDate)
	if queryErr != nil {
		return "", "", false, false, queryErr
	}
	return row.OpenTime, row.CloseTime, row.Is24h, row.IsClosed, nil
}

// IsMember melaporkan apakah customer adalah anggota aktif tenant (untuk harga
// member). Penanda per-tenant eksplisit di tenant_members (bukan kartu stempel).
// MemberInfo = status member + manfaat yang AKTIF di tenant (utk kartu Member
// di detail pelanggan: hanya tampilkan manfaat yang sungguh berlaku).
type MemberInfo struct {
	IsMember         bool       `db:"is_member" json:"is_member"`
	Since            *time.Time `db:"since" json:"since,omitempty"`
	MemberPriceRules int        `db:"member_price_rules" json:"member_price_rules"`
	StampMembersOnly bool       `db:"stamp_members_only" json:"stamp_members_only"`
}

func (r *Repository) MemberInfo(ctx context.Context, tenantID, customerID uuid.UUID) (*MemberInfo, error) {
	var m MemberInfo
	err := r.db.GetContext(ctx, &m, `
		SELECT
			EXISTS(SELECT 1 FROM tenant_members WHERE tenant_id = $1 AND customer_id = $2 AND is_active) AS is_member,
			(SELECT updated_at FROM tenant_members WHERE tenant_id = $1 AND customer_id = $2 AND is_active) AS since,
			(SELECT COUNT(*) FROM pricing_rules WHERE tenant_id = $1 AND active AND audience = 'member') AS member_price_rules,
			COALESCE((SELECT active AND kind = 'stamp' AND COALESCE((config->>'members_only')::boolean, false)
			          FROM loyalty_programs WHERE tenant_id = $1), false) AS stamp_members_only`,
		tenantID, customerID)
	if err != nil {
		return nil, err
	}
	return &m, nil
}

func (r *Repository) IsMember(ctx context.Context, tenantID, customerID uuid.UUID) bool {
	if customerID == uuid.Nil {
		return false
	}
	var ok bool
	err := r.db.GetContext(ctx, &ok,
		`SELECT EXISTS(SELECT 1 FROM tenant_members
		   WHERE tenant_id = $1 AND customer_id = $2 AND is_active = TRUE)`, tenantID, customerID)
	return err == nil && ok
}

// IsMemberByPhone sama dgn IsMember tapi via nomor HP (dipakai preview tanpa
// membuat customer). Mengembalikan false bila nomor kosong/tak dikenal.
func (r *Repository) IsMemberByPhone(ctx context.Context, tenantID uuid.UUID, phone string) bool {
	phone = strings.TrimSpace(phone)
	if phone == "" {
		return false
	}
	var ok bool
	err := r.db.GetContext(ctx, &ok,
		`SELECT EXISTS(SELECT 1 FROM tenant_members m
		   JOIN customers c ON c.id = m.customer_id
		   WHERE m.tenant_id = $1 AND c.phone = $2 AND m.is_active = TRUE)`, tenantID, phonenum.Canonical(phone))
	return err == nil && ok
}

func (r *Repository) GetTenantIDByBookingID(ctx context.Context, id uuid.UUID) (uuid.UUID, error) {
	var tID uuid.UUID
	err := r.db.GetContext(ctx, &tID, `SELECT tenant_id FROM bookings WHERE id = $1 LIMIT 1`, id)
	return tID, err
}

// GetOrCreateCustomer mengidentifikasi customer berdasarkan nomor HP (Silent Registration)
func (r *Repository) GetOrCreateCustomer(ctx context.Context, tenantID uuid.UUID, name, phone string) (uuid.UUID, error) {
	_ = tenantID
	var customerID uuid.UUID
	query := `
		INSERT INTO customers (
			id, name, phone, total_visits, total_spent,
			account_status, account_stage, registration_source, silent_registered_at,
			phone_verified_at, country_code, created_at, updated_at
		) VALUES (
			$1, $2, $3, 0, 0,
			'verified', 'provisioned', 'booking', NOW(),
			NOW(), 'ID', NOW(), NOW()
		)
		ON CONFLICT (phone)
		DO UPDATE SET
			name = CASE
				WHEN COALESCE(BTRIM(customers.name), '') = '' THEN EXCLUDED.name
				ELSE customers.name
			END,
			silent_registered_at = COALESCE(customers.silent_registered_at, NOW()),
			registration_source = COALESCE(NULLIF(customers.registration_source, ''), 'booking'),
			account_stage = CASE
				WHEN COALESCE(customers.account_stage, '') = '' THEN 'provisioned'
				ELSE customers.account_stage
			END,
			updated_at = NOW()
		RETURNING id`
	if err := r.db.GetContext(ctx, &customerID, query, uuid.New(), name, phone); err != nil {
		return uuid.Nil, err
	}
	return customerID, nil
}

// CheckAvailability memastikan tidak ada bentrokan waktu pada resource tertentu
func (r *Repository) CheckAvailability(ctx context.Context, resourceID uuid.UUID, start, end time.Time) (bool, error) {
	var count int
	// Slot dianggap terisi bila committed ATAU pending yang masih memegang hold.
	query := `
		SELECT COUNT(*)
		FROM bookings
		WHERE resource_id = $1
		AND ` + occupiedSlotSQL + `
		AND (start_time, end_time) OVERLAPS ($2, $3)`

	err := r.db.GetContext(ctx, &count, query, resourceID, start, end)
	return count == 0, err
}

// ExtendSessionWithValidation memperbarui Quantity durasi paket utama dan billing secara atomik
// ExtendItem = paket utama resource yang dipilih utk perpanjang sesi.
type ExtendItem struct {
	ID           uuid.UUID        `db:"id"`
	Name         string           `db:"name"`
	Price        float64          `db:"price"`
	UnitDuration int              `db:"unit_duration"`
	PriceUnit    string           `db:"price_unit"`
	Metadata     *json.RawMessage `db:"metadata"`
}

// GetBookingMainItem = paket utama booking (baris main dgn subtotal terbesar).
func (r *Repository) GetBookingMainItem(ctx context.Context, bookingID uuid.UUID) (*ExtendItem, error) {
	var it ExtendItem
	err := r.db.GetContext(ctx, &it, `
		SELECT ri.id, ri.name, COALESCE(ri.price, 0) AS price,
			COALESCE(NULLIF(ri.unit_duration, 0), 60) AS unit_duration,
			COALESCE(NULLIF(TRIM(ri.price_unit), ''), 'hour') AS price_unit, ri.metadata
		FROM booking_options bo
		JOIN resource_items ri ON ri.id = bo.resource_item_id
		WHERE bo.booking_id = $1 AND ri.item_type IN ('main_option', 'console_option', 'main')
		ORDER BY bo.price_at_booking DESC
		LIMIT 1`, bookingID)
	if err != nil {
		return nil, err
	}
	return &it, nil
}

func (r *Repository) GetExtendItem(ctx context.Context, resourceID, itemID uuid.UUID) (*ExtendItem, error) {
	var it ExtendItem
	err := r.db.GetContext(ctx, &it, `
		SELECT id, name, COALESCE(price, 0) AS price, COALESCE(NULLIF(unit_duration, 0), 60) AS unit_duration,
			COALESCE(NULLIF(TRIM(price_unit), ''), 'hour') AS price_unit, metadata
		FROM resource_items
		WHERE id = $1 AND resource_id = $2 AND item_type IN ('main_option', 'console_option', 'main')`, itemID, resourceID)
	if err != nil {
		return nil, err
	}
	return &it, nil
}

func (r *Repository) ExtendSessionWithValidation(ctx context.Context, bID uuid.UUID, resourceID uuid.UUID, currentEnd, newEnd time.Time, additionalDuration int, item *ExtendItem, actor ActorContext) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// 1. Validasi ketersediaan slot tambahan agar tidak menabrak booking lain
	var count int
	checkQuery := `
		SELECT COUNT(*) FROM bookings
		WHERE resource_id = $1 AND id != $2
		AND ` + occupiedSlotSQL + `
		AND start_time < $4 AND end_time > $3`

	err = tx.GetContext(ctx, &count, checkQuery, resourceID, bID, currentEnd, newEnd)
	if err != nil {
		return err
	}
	if count > 0 {
		return fmt.Errorf("SLOT WAKTU SUDAH TERISI")
	}

	// 2. Update jam selesai (END_TIME) pada tabel utama
	updateBookingQuery := `UPDATE bookings SET end_time = $1 WHERE id = $2`
	_, err = tx.ExecContext(ctx, updateBookingQuery, newEnd, bID)
	if err != nil {
		return err
	}

	// 3a. Perpanjang dgn paket lain (mis. +1 "Sesi 1 jam") → baris paket itu
	// ditambah (qty & subtotal), atau dibuat bila belum ada di booking.
	if item != nil {
		res, err := tx.ExecContext(ctx, `
			UPDATE booking_options SET quantity = quantity + $3, price_at_booking = price_at_booking + $4
			WHERE booking_id = $1 AND resource_item_id = $2`,
			bID, item.ID, additionalDuration, item.Price*float64(additionalDuration))
		if err != nil {
			return fmt.Errorf("gagal memperbarui durasi dan billing: %w", err)
		}
		if n, _ := res.RowsAffected(); n == 0 {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO booking_options (id, booking_id, resource_item_id, quantity, price_at_booking)
				VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
				bID, item.ID, additionalDuration, item.Price*float64(additionalDuration)); err != nil {
				return fmt.Errorf("gagal menambah paket perpanjangan: %w", err)
			}
		}
	}

	// 3. Update Quantity & Subtotal pada Paket Utama (Bukan Insert Baru)
	updateOptionQuery := `
		UPDATE booking_options 
		SET 
			quantity = quantity + $2,
			price_at_booking = price_at_booking + (ri.price * $2)
		FROM resource_items ri 
		WHERE booking_options.resource_item_id = ri.id 
		AND booking_options.booking_id = $1 
		AND (ri.item_type = 'main_option' OR ri.item_type = 'console_option' OR ri.item_type = 'main')`

	if item == nil {
		_, err = tx.ExecContext(ctx, updateOptionQuery, bID, additionalDuration)
		if err != nil {
			return fmt.Errorf("gagal memperbarui durasi dan billing: %w", err)
		}
	}

	if err := r.recalculateBookingTotalsTx(ctx, tx, bID); err != nil {
		return err
	}
	var booking Booking
	if err := tx.GetContext(ctx, &booking, `SELECT * FROM bookings WHERE id = $1 LIMIT 1`, bID); err != nil {
		return err
	}
	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   bID,
		TenantID:    booking.TenantID,
		CustomerID:  &booking.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "session.extended",
		Title:       "Sesi diperpanjang",
		Description: extendDescription(additionalDuration, item),
		Metadata:    extendMetadata(additionalDuration, item, currentEnd, newEnd),
	}); err != nil {
		return err
	}

	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, bID)
	return nil
}

// CreateWithItems menyimpan data booking beserta pilihan item dengan Quantity dinamis
func (r *Repository) CreateWithItems(ctx context.Context, b Booking, itemIDs []uuid.UUID, duration int, redemption *PromoRedemptionInput) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return fmt.Errorf("repo: gagal memulai transaksi: %w", err)
	}
	defer tx.Rollback()

	queryBooking := `
		INSERT INTO bookings (
			id, tenant_id, customer_id, resource_id, start_time, end_time, access_token,
			status, promo_id, promo_code, original_grand_total, discount_amount, promo_snapshot,
			base_subtotal, pricing_rule_discount, pricing_rule_snapshot, loyalty_points_used,
			loyalty_reward_value, loyalty_reward_card_id,
			grand_total, deposit_amount, paid_amount, balance_due, payment_status, payment_method, payment_mode,
			session_activated_at, last_status_changed_at, hold_until, form_answers, customer_note, created_at
		)
		VALUES (
			:id, :tenant_id, :customer_id, :resource_id, :start_time, :end_time, :access_token,
			:status, :promo_id, :promo_code, :original_grand_total, :discount_amount, :promo_snapshot,
			:base_subtotal, :pricing_rule_discount, :pricing_rule_snapshot, :loyalty_points_used,
			:loyalty_reward_value, :loyalty_reward_card_id,
			:grand_total, :deposit_amount, :paid_amount, :balance_due, :payment_status, :payment_method, :payment_mode,
			:session_activated_at, :last_status_changed_at, :hold_until, :form_answers, :customer_note, :created_at
		)`

	_, err = tx.NamedExecContext(ctx, queryBooking, b)
	if err != nil {
		return err
	}

	if len(itemIDs) > 0 {
		queryItem := `
			INSERT INTO booking_options (id, booking_id, resource_item_id, quantity, price_at_booking, base_quantity)
			SELECT gen_random_uuid(), $1, id,
				CASE
					WHEN item_type = 'add_on' THEN 1
					ELSE $4
				END,
				CASE
					WHEN item_type = 'add_on' THEN price
					ELSE (price * $4)
				END,
				-- Paket awal: unit ini tak boleh dikurangi (lihat ReduceBookingOption).
				CASE
					WHEN item_type IN ('main_option', 'console_option', 'main') THEN $4
					ELSE 0
				END
			FROM resource_items WHERE id = $2 AND resource_id = $3`

		for _, itemID := range itemIDs {
			_, err = tx.ExecContext(ctx, queryItem, b.ID, itemID, b.ResourceID, duration)
			if err != nil {
				return err
			}
		}
	}
	if redemption != nil {
		_, err = tx.ExecContext(ctx, `
				INSERT INTO tenant_promo_redemptions (
					id, promo_id, tenant_id, booking_id, customer_id, promo_code, discount_amount,
					original_amount, final_amount, snapshot, status, redeemed_at, created_at
				) VALUES (
					$1, $2, $3, $4, $5, $6, $7,
					$8, $9, $10, $11::varchar(20),
					NOW(),
					NOW()
				)`,
			uuid.New(),
			redemption.PromoID,
			b.TenantID,
			b.ID,
			redemption.CustomerID,
			redemption.PromoCode,
			redemption.DiscountAmount,
			redemption.OriginalAmount,
			redemption.FinalAmount,
			redemption.SnapshotPayload,
			initialPromoRedemptionStatus(b),
		)
		if err != nil {
			return err
		}
	}
	createTitle := "Booking dibuat"
	createDescription := "Booking tercatat dan menunggu pembayaran DP."
	if b.Status == "active" && b.DepositAmount == 0 {
		createTitle = "Sesi walk-in dimulai"
		createDescription = "Sesi langsung aktif tanpa DP dan siap dilanjutkan ke POS."
	}
	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   b.ID,
		TenantID:    b.TenantID,
		CustomerID:  &b.CustomerID,
		ActorType:   "customer",
		EventType:   "booking.created",
		Title:       createTitle,
		Description: createDescription,
		Metadata:    map[string]any{"grand_total": b.GrandTotal, "deposit_amount": b.DepositAmount, "start_time": b.StartTime, "end_time": b.EndTime},
	}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCache(ctx, b)
	return nil
}

// FindByID menarik detail lengkap booking untuk Dashboard Admin & POS
func (r *Repository) FindByID(ctx context.Context, id, tenantID uuid.UUID) (*BookingDetail, error) {
	cacheKey := reservationAdminBookingCacheKey(id, tenantID)
	if tenantID != uuid.Nil {
		var cached BookingDetail
		if r.cacheGet(ctx, cacheKey, &cached) {
			return &cached, nil
		}
	}

	var b BookingDetail
	// Kita pake versi asli lo yang stabil, tapi kita lock DISTINCT biar gak duplikat item
	query := `
		SELECT 
			b.*, t.name as tenant_name, t.slug as tenant_slug, COALESCE(t.google_place_id, '') as tenant_google_place_id,
			COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta') as timezone,
			COALESCE(t.booking_form_config, '{}'::jsonb) as booking_form_config,
			COALESCE((SELECT ctn.name FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = b.tenant_id), c.name) as customer_name, c.phone as customer_phone, res.name as resource_name,
			COALESCE(ri.price, 0) as unit_price, 
			COALESCE(ri.unit_duration, 60) as unit_duration,
			-- Subquery tetap yang paling akurat buat totalan biaya
			COALESCE((SELECT SUM(price_at_booking) FROM booking_options WHERE booking_id = b.id), 0) as total_resource,
			COALESCE((SELECT SUM(price_at_purchase * quantity) FROM order_items WHERE booking_id = b.id), 0) as total_fnb
		FROM bookings b
		JOIN tenants t ON t.id = b.tenant_id
		JOIN customers c ON b.customer_id = c.id
		JOIN resources res ON b.resource_id = res.id
		LEFT JOIN LATERAL (
			-- Paket utama saja, deterministik (LIMIT 1 tanpa urutan dulu bisa ambil add-on → unit_price 0)
			SELECT ri2.price, ri2.unit_duration
			FROM booking_options bo
			JOIN resource_items ri2 ON ri2.id = bo.resource_item_id
			WHERE bo.booking_id = b.id AND ri2.item_type IN ('main_option', 'console_option', 'main')
			ORDER BY bo.created_at ASC, bo.id ASC
			LIMIT 1
		) ri ON true
		WHERE b.id = $1 AND b.tenant_id = $2
		LIMIT 1`

	err := r.db.GetContext(ctx, &b, query, id, tenantID)
	if err != nil {
		return nil, err
	}

	normalizeDetailFinancials(&b)

	// Hydrate data relasi
	err = r.HydrateBooking(ctx, &b)
	if err == nil && tenantID != uuid.Nil {
		r.cacheSet(ctx, cacheKey, b, 2*time.Minute)
	}
	return &b, err
}

// HydrateBooking mengisi data relasi (options & orders) ke dalam objek BookingDetail
func (r *Repository) HydrateBooking(ctx context.Context, b *BookingDetail) error {
	paymentMethods, err := r.loadTenantPaymentMethods(ctx, b.TenantID)
	if err != nil {
		return err
	}
	if bpay.ReadyFor(ctx, r.db, b.TenantID, bpay.ChannelOnline) {
		paymentMethods = append([]BookingPaymentMethod{{
			Code: bpay.Method, DisplayName: bpay.MethodDisplayName, Category: "gateway",
			VerificationType: "auto", Channel: "online", Provider: "midtrans",
			Instructions: bpay.MethodInstructions, IsActive: true, SortOrder: -1,
		}}, paymentMethods...)
	}
	b.PaymentMethods = paymentMethods
	b.ControllerFeatures = resolveControllerFeatures(b.BookingFormConfig)

	b.PaymentAttempts = make([]BookingPaymentAttemptSummary, 0)
	if err := r.db.SelectContext(ctx, &b.PaymentAttempts, `
		SELECT id, method_code, method_label, verification_type, payment_scope, amount, status, reference_code, payer_note, admin_note, proof_url, created_at, submitted_at, verified_at, rejected_at
		FROM booking_payment_attempts
		WHERE booking_id = $1
		ORDER BY created_at DESC`, b.ID); err != nil {
		return err
	}

	// 1. Load Options (Layanan/Unit)
	b.Options = make([]BookingOptionDetail, 0)
	err = r.db.SelectContext(ctx, &b.Options, `
		SELECT
			bo.id, COALESCE(ri.name, bo.custom_label, 'Biaya lain') as item_name,
			COALESCE(ri.item_type, 'custom') as item_type,
			bo.price_at_booking, bo.quantity, COALESCE(ri.price, bo.price_at_booking) as unit_price,
			bo.post_session, bo.base_quantity, bo.resource_item_id
		FROM booking_options bo
		LEFT JOIN resource_items ri ON bo.resource_item_id = ri.id
		WHERE bo.booking_id = $1
		ORDER BY bo.post_session ASC,
			CASE
				WHEN ri.item_type IN ('main_option', 'console_option', 'main') THEN 0
				WHEN ri.item_type = 'add_on' THEN 1
				WHEN bo.resource_item_id IS NULL THEN 3
				ELSE 2
			END,
			bo.created_at ASC, bo.price_at_booking DESC, bo.id`, b.ID)
	if err != nil {
		return err
	}

	// 2. Load F&B Orders
	b.Orders = make([]OrderItem, 0)
	err = r.db.SelectContext(ctx, &b.Orders, `
		SELECT oi.id, oi.booking_id, oi.fnb_item_id, f.name as item_name, oi.quantity, oi.price_at_purchase,
		(oi.quantity * oi.price_at_purchase) as subtotal, oi.metadata
		FROM order_items oi
		JOIN fnb_items f ON oi.fnb_item_id = f.id
		WHERE oi.booking_id = $1
		ORDER BY oi.created_at ASC, oi.id`, b.ID)
	if err != nil {
		return err
	}

	// 3. Load Katalog Addons
	// Snapshot transaksi lama harus tetap tampil; yang dimatikan hanya kemampuan tambah add-on baru.
	b.ResourceAddons = make([]ResourceItemSimple, 0)
	err = r.db.SelectContext(ctx, &b.ResourceAddons, `
		SELECT id, name, price, item_type 
		FROM resource_items 
		WHERE resource_id = $1 AND item_type = 'add_on'
		ORDER BY name ASC`, b.ResourceID)
	if err != nil {
		return err
	}
	if !b.ControllerFeatures.EnableAddons {
		b.ResourceAddons = make([]ResourceItemSimple, 0)
	}

	b.ResourceExtendOptions = make([]ResourceExtendOption, 0)
	if err := r.db.SelectContext(ctx, &b.ResourceExtendOptions, `
		SELECT id, name, COALESCE(price, 0) AS price, COALESCE(NULLIF(unit_duration, 0), 60) AS unit_duration,
			COALESCE(price_unit, '') AS price_unit, metadata
		FROM resource_items
		WHERE resource_id = $1 AND item_type IN ('main_option', 'console_option', 'main')
		ORDER BY COALESCE(NULLIF(unit_duration, 0), 60) ASC, price ASC, name ASC`, b.ResourceID); err != nil {
		return err
	}
	for i := range b.ResourceExtendOptions {
		o := &b.ResourceExtendOptions[i]
		o.TimeFrom, o.TimeTo, o.Days = packageRules(o.Metadata)
	}
	if cur, err := r.GetBookingMainItem(ctx, b.ID); err == nil && cur != nil {
		b.CurrentExtendItemID = &cur.ID
	}

	b.Events = make([]BookingEvent, 0)
	if err := r.db.SelectContext(ctx, &b.Events, `
		SELECT id, booking_id, tenant_id, customer_id, actor_user_id,
			COALESCE(actor_type, 'system') AS actor_type,
			COALESCE(actor_name, '') AS actor_name,
			COALESCE(actor_email, '') AS actor_email,
			COALESCE(actor_role, '') AS actor_role,
			event_type, title, description, metadata, created_at
		FROM booking_events
		WHERE booking_id = $1
		ORDER BY created_at ASC`, b.ID); err != nil {
		return err
	}
	return nil
}

func (r *Repository) loadTenantPaymentMethods(ctx context.Context, tenantID uuid.UUID) ([]BookingPaymentMethod, error) {
	cacheKey := reservationTenantPaymentMethodsCacheKey(tenantID)
	var methods []BookingPaymentMethod
	if r.cacheGet(ctx, cacheKey, &methods) {
		return methods, nil
	}

	load := func() ([]BookingPaymentMethod, error) {
		methods = make([]BookingPaymentMethod, 0)
		err := r.db.SelectContext(ctx, &methods, `
			SELECT code, display_name, category, verification_type, channel, provider, instructions, is_active, sort_order, metadata
			FROM tenant_payment_methods
			WHERE tenant_id = $1 AND is_active = true
			ORDER BY sort_order ASC, created_at ASC`, tenantID)
		return methods, err
	}

	methods, err := load()
	if err != nil {
		return nil, err
	}
	if len(methods) == 0 {
		if err := r.seedDefaultTenantPaymentMethods(ctx, tenantID); err != nil {
			return nil, err
		}
		methods, err = load()
		if err != nil {
			return nil, err
		}
	}

	r.cacheSet(ctx, cacheKey, methods, 5*time.Minute)
	return methods, nil
}

func (r *Repository) seedDefaultTenantPaymentMethods(ctx context.Context, tenantID uuid.UUID) error {
	now := time.Now().UTC()
	defaults := []BookingPaymentMethod{}
	for _, d := range paymethods.Defaults() {
		defaults = append(defaults, BookingPaymentMethod{
			Code: d.Code, DisplayName: d.DisplayName, Category: d.Category, VerificationType: d.VerificationType,
			Channel: d.Channel, Provider: d.Provider, Instructions: d.Instructions,
			IsActive: d.IsActive, SortOrder: d.SortOrder, Metadata: JSONB(`{}`),
		})
	}
	for _, item := range defaults {
		if _, err := r.db.ExecContext(ctx, `
			INSERT INTO tenant_payment_methods (
				id, tenant_id, code, display_name, category, verification_type, channel, provider,
				instructions, is_active, sort_order, metadata, created_at, updated_at
			) VALUES (
				$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14
			)
			ON CONFLICT (tenant_id, code) DO NOTHING`,
			uuid.New(), tenantID, item.Code, item.DisplayName, item.Category, item.VerificationType, item.Channel, item.Provider,
			item.Instructions, item.IsActive, item.SortOrder, item.Metadata, now, now,
		); err != nil {
			return err
		}
	}
	return nil
}

// GetByToken menarik detail untuk pengecekan status tiket customer (Hydrated)
func (r *Repository) GetByToken(ctx context.Context, token uuid.UUID) (*BookingDetail, error) {
	cacheKey := reservationPublicBookingCacheKey(token)
	var cached BookingDetail
	if r.cacheGet(ctx, cacheKey, &cached) {
		return &cached, nil
	}

	var b BookingDetail
	query := `
		SELECT b.*, t.name as tenant_name, t.slug as tenant_slug, COALESCE(t.google_place_id, '') as tenant_google_place_id,
		COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta') as timezone,
		COALESCE(t.booking_form_config, '{}'::jsonb) as booking_form_config,
		c.name as customer_name, c.phone as customer_phone, res.name as resource_name,
		COALESCE((SELECT SUM(price_at_booking) FROM booking_options WHERE booking_id = b.id), 0) as total_resource,
		COALESCE((SELECT SUM(price_at_purchase * quantity) FROM order_items WHERE booking_id = b.id), 0) as total_fnb
		FROM bookings b
		JOIN tenants t ON t.id = b.tenant_id
		JOIN customers c ON b.customer_id = c.id
		JOIN resources res ON b.resource_id = res.id
		WHERE b.access_token = $1 LIMIT 1`

	err := r.db.GetContext(ctx, &b, query, token)
	if err != nil {
		return nil, err
	}

	normalizeDetailFinancials(&b)
	err = r.HydrateBooking(ctx, &b)
	if err == nil {
		b.Events = sanitizeEventsForCustomer(b.Events)
		r.cacheSet(ctx, cacheKey, b, 2*time.Minute)
	}
	return &b, err
}

func (r *Repository) FindByIDForCustomer(ctx context.Context, id, tenantID, customerID uuid.UUID) (*BookingDetail, error) {
	if tenantID == uuid.Nil {
		return r.FindByIDForCustomerGlobal(ctx, id, customerID)
	}

	cacheKey := reservationCustomerBookingCacheKey(id, customerID)
	var cached BookingDetail
	if r.cacheGet(ctx, cacheKey, &cached) {
		return &cached, nil
	}

	var b BookingDetail
	query := `
		SELECT 
			b.*, t.name as tenant_name, t.slug as tenant_slug, COALESCE(t.google_place_id, '') as tenant_google_place_id,
			COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta') as timezone,
			COALESCE(t.booking_form_config, '{}'::jsonb) as booking_form_config,
			c.name as customer_name, c.phone as customer_phone, res.name as resource_name,
			COALESCE(ri.price, 0) as unit_price, 
			COALESCE(ri.unit_duration, 60) as unit_duration,
			COALESCE((SELECT SUM(price_at_booking) FROM booking_options WHERE booking_id = b.id), 0) as total_resource,
			COALESCE((SELECT SUM(price_at_purchase * quantity) FROM order_items WHERE booking_id = b.id), 0) as total_fnb
		FROM bookings b
		JOIN tenants t ON t.id = b.tenant_id
		JOIN customers c ON b.customer_id = c.id
		JOIN resources res ON b.resource_id = res.id
		LEFT JOIN LATERAL (
			-- Paket utama saja, deterministik (LIMIT 1 tanpa urutan dulu bisa ambil add-on → unit_price 0)
			SELECT ri2.price, ri2.unit_duration
			FROM booking_options bo
			JOIN resource_items ri2 ON ri2.id = bo.resource_item_id
			WHERE bo.booking_id = b.id AND ri2.item_type IN ('main_option', 'console_option', 'main')
			ORDER BY bo.created_at ASC, bo.id ASC
			LIMIT 1
		) ri ON true
		WHERE b.id = $1 AND b.tenant_id = $2 AND b.customer_id = $3
		LIMIT 1`

	err := r.db.GetContext(ctx, &b, query, id, tenantID, customerID)
	if err != nil {
		return nil, err
	}

	normalizeDetailFinancials(&b)
	err = r.HydrateBooking(ctx, &b)
	if err == nil {
		b.Events = sanitizeEventsForCustomer(b.Events)
		r.cacheSet(ctx, cacheKey, b, 2*time.Minute)
	}
	return &b, err
}

func (r *Repository) FindByIDForCustomerGlobal(ctx context.Context, id, customerID uuid.UUID) (*BookingDetail, error) {
	cacheKey := reservationCustomerBookingCacheKey(id, customerID)
	var cached BookingDetail
	if r.cacheGet(ctx, cacheKey, &cached) {
		return &cached, nil
	}

	var b BookingDetail
	query := `
		SELECT 
			b.*, t.name as tenant_name, t.slug as tenant_slug, COALESCE(t.google_place_id, '') as tenant_google_place_id,
			COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta') as timezone,
			COALESCE(t.booking_form_config, '{}'::jsonb) as booking_form_config,
			c.name as customer_name, c.phone as customer_phone, res.name as resource_name,
			COALESCE(ri.price, 0) as unit_price, 
			COALESCE(ri.unit_duration, 60) as unit_duration,
			COALESCE((SELECT SUM(price_at_booking) FROM booking_options WHERE booking_id = b.id), 0) as total_resource,
			COALESCE((SELECT SUM(price_at_purchase * quantity) FROM order_items WHERE booking_id = b.id), 0) as total_fnb
		FROM bookings b
		JOIN tenants t ON t.id = b.tenant_id
		JOIN customers c ON b.customer_id = c.id
		JOIN resources res ON b.resource_id = res.id
		LEFT JOIN LATERAL (
			-- Paket utama saja, deterministik (LIMIT 1 tanpa urutan dulu bisa ambil add-on → unit_price 0)
			SELECT ri2.price, ri2.unit_duration
			FROM booking_options bo
			JOIN resource_items ri2 ON ri2.id = bo.resource_item_id
			WHERE bo.booking_id = b.id AND ri2.item_type IN ('main_option', 'console_option', 'main')
			ORDER BY bo.created_at ASC, bo.id ASC
			LIMIT 1
		) ri ON true
		WHERE b.id = $1 AND b.customer_id = $2
		LIMIT 1`

	err := r.db.GetContext(ctx, &b, query, id, customerID)
	if err != nil {
		return nil, err
	}

	normalizeDetailFinancials(&b)
	err = r.HydrateBooking(ctx, &b)
	if err == nil {
		b.Events = sanitizeEventsForCustomer(b.Events)
		r.cacheSet(ctx, cacheKey, b, 2*time.Minute)
	}
	return &b, err
}

func (r *Repository) AddFnbOrder(ctx context.Context, bookingID uuid.UUID, fnbItemID uuid.UUID, qty int, choiceIDs []string, actor ActorContext) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// Pre-check stok (blokir bila tenant larang stok minus). Resolve tenant dari
	// booking; no-op bila modul mati / item tak dilacak.
	if r.stock != nil {
		var tID uuid.UUID
		if err := tx.GetContext(ctx, &tID, `SELECT tenant_id FROM bookings WHERE id = $1`, bookingID); err == nil {
			if err := r.stock.CheckAvailable(ctx, tID, fnbItemID, float64(qty)); err != nil {
				return fmt.Errorf("stok tidak mencukupi")
			}
		}
	}

	// Opsi menu (Gelas/Cup …): validasi + tambahan harga + snapshot, sama dgn kasir.
	var optTenant uuid.UUID
	if err := tx.GetContext(ctx, &optTenant, `SELECT tenant_id FROM bookings WHERE id = $1`, bookingID); err != nil {
		return err
	}
	var optDelta float64
	var optMeta *string
	groups, err := fnboption.ForItem(ctx, tx, optTenant, fnbItemID)
	if err != nil {
		return err
	}
	if len(groups) > 0 || len(choiceIDs) > 0 {
		selected, delta, err := fnboption.Resolve(groups, choiceIDs)
		if err != nil {
			return err
		}
		if len(selected) > 0 {
			raw, err := json.Marshal(map[string]any{"options": selected})
			if err != nil {
				return err
			}
			m := string(raw)
			optMeta = &m
			optDelta = delta
		}
	}

	var newItemID uuid.UUID
	if err := tx.GetContext(ctx, &newItemID, `
		INSERT INTO order_items (id, booking_id, fnb_item_id, quantity, price_at_purchase, status, metadata)
		SELECT gen_random_uuid(), b.id, f.id, $3, f.price + $4, 'delivered', $5::jsonb
		FROM bookings b
		JOIN fnb_items f ON f.id = $2 AND f.tenant_id = b.tenant_id
		WHERE b.id = $1
		RETURNING id`, bookingID, fnbItemID, qty, optDelta, optMeta); err != nil {
		if err == sql.ErrNoRows {
			return fmt.Errorf("ITEM FNB TIDAK VALID UNTUK TENANT INI")
		}
		return err
	}
	if err := r.recalculateBookingTotalsTx(ctx, tx, bookingID); err != nil {
		return err
	}
	var booking Booking
	if err := tx.GetContext(ctx, &booking, `SELECT * FROM bookings WHERE id = $1 LIMIT 1`, bookingID); err != nil {
		return err
	}
	// Potong stok F&B booking (bila modul aktif & item dilacak) - per baris,
	// idempoten via ref order_item.
	if r.stock != nil {
		if err := r.stock.ApplyBookingItemSaleTx(ctx, tx, booking.TenantID, newItemID, fnbItemID, float64(qty), actor.UserID); err != nil {
			return err
		}
	}
	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   bookingID,
		TenantID:    booking.TenantID,
		CustomerID:  &booking.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "order.fnb_added",
		Title:       "Menu ditambahkan",
		Description: fmt.Sprintf("%d item menu masuk ke tagihan.", qty),
		Metadata:    map[string]any{"fnb_item_id": fnbItemID, "quantity": qty},
	}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, bookingID)
	return nil
}

func (r *Repository) AddAddonOrder(ctx context.Context, bookingID uuid.UUID, itemID uuid.UUID, actor ActorContext) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	query := `
		INSERT INTO booking_options (id, booking_id, resource_item_id, quantity, price_at_booking)
		SELECT gen_random_uuid(), b.id, ri.id, 1, ri.price
		FROM bookings b
		JOIN resource_items ri ON ri.id = $2 AND ri.resource_id = b.resource_id AND ri.item_type = 'add_on'
		WHERE b.id = $1`
	result, err := tx.ExecContext(ctx, query, bookingID, itemID)
	if err != nil {
		return err
	}
	rows, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if rows == 0 {
		return fmt.Errorf("ADD-ON TIDAK VALID UNTUK RESOURCE INI")
	}
	if err := r.recalculateBookingTotalsTx(ctx, tx, bookingID); err != nil {
		return err
	}
	var booking Booking
	if err := tx.GetContext(ctx, &booking, `SELECT * FROM bookings WHERE id = $1 LIMIT 1`, bookingID); err != nil {
		return err
	}
	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   bookingID,
		TenantID:    booking.TenantID,
		CustomerID:  &booking.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "addon.added",
		Title:       "Add-on ditambahkan",
		Description: "Layanan tambahan masuk ke tagihan.",
		Metadata:    map[string]any{"item_id": itemID},
	}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, bookingID)
	return nil
}

func (r *Repository) recalculateBookingTotalsTx(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID) error {
	var booking Booking
	if err := sqlx.GetContext(ctx, exec, &booking, `
		SELECT * FROM bookings WHERE id = $1 LIMIT 1`, bookingID); err != nil {
		return err
	}

	var originalTotal float64
	if err := sqlx.GetContext(ctx, exec, &originalTotal, `
		SELECT
			COALESCE((SELECT SUM(price_at_booking) FROM booking_options WHERE booking_id = $1), 0)
			+ COALESCE((SELECT SUM(price_at_purchase * quantity) FROM order_items WHERE booking_id = $1), 0)`, bookingID); err != nil {
		return err
	}

	discountAmount := booking.DiscountAmount
	if shouldFloatPromoDiscount(booking.PromoSnapshot) {
		discountAmount = calculatePromoDiscountFromSnapshot(booking.PromoSnapshot, originalTotal)
	}
	// PricingRuleDiscount (happy hour/peak/BOGO, negatif = turun) adalah snapshot
	// saat booking - WAJIB ikut, kalau tidak setiap tambah/hapus item membuat
	// booking berdiskon aturan kembali ke harga normal.
	grandTotal := math.Max(originalTotal+booking.PricingRuleDiscount-discountAmount, 0)
	paidAmount := booking.PaidAmount
	if booking.PaymentStatus == "partial_paid" || booking.PaymentStatus == "paid" || booking.PaymentStatus == "settled" {
		paidAmount = math.Max(booking.PaidAmount, booking.DepositAmount)
	}
	balanceDue := math.Max(grandTotal-paidAmount, 0)
	// Kalau total naik (mis. perpanjang durasi) sehingga muncul sisa tagihan,
	// booking yang tadinya lunas ('settled'/'paid') harus turun ke
	// 'partial_paid' - kalau tidak, guard "sudah lunas" akan memblokir
	// pelunasan (online maupun cash) untuk tagihan tambahan itu.
	paymentStatus := reopenPaymentStatus(booking.PaymentStatus, balanceDue)

	_, err := exec.ExecContext(ctx, `
		UPDATE bookings
		SET original_grand_total = $2,
			discount_amount = $3,
			grand_total = $4,
			paid_amount = $5,
			balance_due = $6,
			payment_status = $7
		WHERE id = $1`,
		bookingID, originalTotal, discountAmount, grandTotal, paidAmount, balanceDue, paymentStatus,
	)
	if err != nil {
		return err
	}

	if shouldFloatPromoDiscount(booking.PromoSnapshot) && booking.PromoID != nil {
		updatedSnapshot, err := updatePromoSnapshotAmounts(booking.PromoSnapshot, originalTotal, discountAmount, grandTotal)
		if err != nil {
			return err
		}
		if _, err := exec.ExecContext(ctx, `
			UPDATE bookings
			SET promo_snapshot = $2
			WHERE id = $1`,
			bookingID, updatedSnapshot,
		); err != nil {
			return err
		}
		if _, err := exec.ExecContext(ctx, `
			UPDATE tenant_promo_redemptions
			SET discount_amount = $2,
				original_amount = $3,
				final_amount = $4,
				snapshot = $5
			WHERE booking_id = $1 AND promo_id = $6`,
			bookingID, discountAmount, originalTotal, grandTotal, updatedSnapshot, *booking.PromoID,
		); err != nil {
			return err
		}
	}
	return nil
}

func normalizeBookingFinancials(booking *Booking, totalResource, totalFnb float64) {
	if booking == nil {
		return
	}

	originalTotal := totalResource + totalFnb
	if shouldFloatPromoDiscount(booking.PromoSnapshot) {
		booking.DiscountAmount = calculatePromoDiscountFromSnapshot(booking.PromoSnapshot, originalTotal)
	}
	if booking.OriginalGrandTotal == nil || *booking.OriginalGrandTotal <= 0 {
		booking.OriginalGrandTotal = &originalTotal
	}

	// PricingRuleDiscount (negatif = turun) menampung diskon aturan harga &
	// BOGO - HARUS ikut, kalau tidak rekompute menggelembungkan grand total
	// booking yang digratiskan/didiskon via aturan balik ke harga dasar
	// (mis. BOGO "beli 1 gratis 1" → grand 0 jadi tampil 30rb + sisa palsu).
	computedGrandTotal := math.Max(originalTotal+booking.PricingRuleDiscount-booking.DiscountAmount, 0)
	if booking.GrandTotal <= 0 || shouldFloatPromoDiscount(booking.PromoSnapshot) {
		booking.GrandTotal = computedGrandTotal
	}

	if booking.PaymentStatus == "partial_paid" || booking.PaymentStatus == "paid" || booking.PaymentStatus == "settled" {
		booking.PaidAmount = math.Max(booking.PaidAmount, booking.DepositAmount)
	}
	if booking.BalanceDue <= 0 && booking.GrandTotal > 0 {
		booking.BalanceDue = booking.GrandTotal - booking.PaidAmount
		if booking.BalanceDue < 0 {
			booking.BalanceDue = 0
		}
	}
}

// ResolveDepositPolicy mengembalikan mode pembayaran efektif ("partial",
// "none", "full") beserta persentase DP (relevan hanya untuk "partial").
// Override per-resource menang atas setting tenant, lalu default tenant.
func (r *Repository) ResolveDepositPolicy(ctx context.Context, tenantID, resourceID uuid.UUID) (string, float64, error) {
	type depositSetting struct {
		PaymentMode  string  `db:"payment_mode"`
		DPEnabled    bool    `db:"dp_enabled"`
		DPPercentage float64 `db:"dp_percentage"`
	}
	var resourceOverride struct {
		OverrideDP   bool    `db:"override_dp"`
		PaymentMode  string  `db:"payment_mode"`
		DPEnabled    bool    `db:"dp_enabled"`
		DPPercentage float64 `db:"dp_percentage"`
	}
	if err := r.db.GetContext(ctx, &resourceOverride, `
		SELECT override_dp, payment_mode, dp_enabled, dp_percentage
		FROM tenant_resource_deposit_overrides
		WHERE tenant_id = $1 AND resource_id = $2
		LIMIT 1`, tenantID, resourceID); err == nil {
		if resourceOverride.OverrideDP {
			mode, _, pct := tenant.NormalizePaymentMode(resourceOverride.PaymentMode, resourceOverride.DPEnabled, resourceOverride.DPPercentage)
			return mode, pct, nil
		}
	} else if err != sql.ErrNoRows {
		return "", 0, err
	}

	var tenantSetting depositSetting
	if err := r.db.GetContext(ctx, &tenantSetting, `
		SELECT payment_mode, dp_enabled, dp_percentage
		FROM tenant_deposit_settings
		WHERE tenant_id = $1
		LIMIT 1`, tenantID); err == nil {
		mode, _, pct := tenant.NormalizePaymentMode(tenantSetting.PaymentMode, tenantSetting.DPEnabled, tenantSetting.DPPercentage)
		return mode, pct, nil
	} else if err != sql.ErrNoRows {
		return "", 0, err
	}

	if _, err := r.db.ExecContext(ctx, `
		INSERT INTO tenant_deposit_settings (tenant_id, payment_mode, dp_enabled, dp_percentage, created_at, updated_at)
		VALUES ($1, 'partial', true, 40, NOW(), NOW())
		ON CONFLICT (tenant_id) DO NOTHING`, tenantID); err != nil {
		return "", 0, err
	}
	return tenant.PaymentModePartial, 40, nil
}

func updatePromoSnapshotAmounts(snapshot JSONB, originalTotal, discountAmount, finalAmount float64) (JSONB, error) {
	if len(snapshot) == 0 {
		return JSONB(`{}`), nil
	}
	var payload map[string]any
	if err := json.Unmarshal(snapshot, &payload); err != nil {
		return nil, err
	}
	payload["applied_discount_amount"] = discountAmount
	payload["original_amount"] = originalTotal
	payload["final_amount"] = finalAmount
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	return JSONB(raw), nil
}

func shouldFloatPromoDiscount(snapshot JSONB) bool {
	if len(snapshot) == 0 {
		return false
	}
	var payload map[string]any
	if err := json.Unmarshal(snapshot, &payload); err != nil {
		return false
	}
	return strings.EqualFold(toString(payload["discount_behavior"]), "floating")
}

func calculatePromoDiscountFromSnapshot(snapshot JSONB, originalTotal float64) float64 {
	if len(snapshot) == 0 || originalTotal <= 0 {
		return 0
	}
	var payload map[string]any
	if err := json.Unmarshal(snapshot, &payload); err != nil {
		return 0
	}
	discountType := strings.ToLower(toString(payload["discount_type"]))
	discountValue := toFloat(payload["discount_value"])
	maxDiscount := toFloat(payload["max_discount_amount"])

	var discount float64
	if discountType == "percentage" {
		discount = math.Round(originalTotal * discountValue / 100)
	} else {
		discount = math.Round(discountValue)
	}
	if maxDiscount > 0 && discount > maxDiscount {
		discount = maxDiscount
	}
	if discount > originalTotal {
		return originalTotal
	}
	return discount
}

func toFloat(value any) float64 {
	switch v := value.(type) {
	case float64:
		return v
	case int:
		return float64(v)
	case int64:
		return float64(v)
	case json.Number:
		f, _ := v.Float64()
		return f
	default:
		return 0
	}
}

func toString(value any) string {
	if text, ok := value.(string); ok {
		return strings.TrimSpace(text)
	}
	return ""
}

func (r *Repository) FindActiveSessions(ctx context.Context, tenantID uuid.UUID) ([]BookingDetail, error) {
	cacheKey := reservationActiveSessionsCacheKey(tenantID)
	var cached []BookingDetail
	if r.cacheGet(ctx, cacheKey, &cached) {
		return cached, nil
	}

	var res []BookingDetail
	query := `
		WITH option_totals AS (
			SELECT booking_id, COALESCE(SUM(price_at_booking), 0) AS total_resource
			FROM booking_options
			GROUP BY booking_id
		),
		order_totals AS (
			SELECT booking_id, COALESCE(SUM(price_at_purchase * quantity), 0) AS total_fnb
			FROM order_items
			GROUP BY booking_id
		)
		SELECT 
			b.*, t.name as tenant_name, t.slug as tenant_slug, COALESCE(t.google_place_id, '') as tenant_google_place_id,
			COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta') as timezone,
			COALESCE((SELECT ctn.name FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = b.tenant_id), c.name) as customer_name, c.phone as customer_phone, res.name as resource_name,
			COALESCE(ot.total_resource, 0) as total_resource,
			COALESCE(ft.total_fnb, 0) as total_fnb
		FROM bookings b
		JOIN tenants t ON t.id = b.tenant_id
		JOIN customers c ON b.customer_id = c.id
		JOIN resources res ON b.resource_id = res.id
		LEFT JOIN option_totals ot ON ot.booking_id = b.id
		LEFT JOIN order_totals ft ON ft.booking_id = b.id
		WHERE b.tenant_id = $1
			AND (
				b.status IN ('active', 'ongoing')
				OR (
					b.status = 'completed'
					AND (
						COALESCE(b.balance_due, 0) > 0
						OR COALESCE(b.payment_status, '') IN ('pending', 'partial_paid', 'unpaid', 'failed', 'expired')
					)
				)
			)
		ORDER BY
			CASE
				WHEN b.status IN ('active', 'ongoing') THEN 0
				ELSE 1
			END,
			b.start_time ASC`

	err := r.db.SelectContext(ctx, &res, query, tenantID)
	if err != nil {
		return nil, err
	}

	for i := range res {
		normalizeDetailFinancials(&res[i])
		// Catatan: Biasanya tidak perlu Hydrate penuh untuk view list agar hemat query
		res[i].Options = []BookingOptionDetail{}
		res[i].Orders = []OrderItem{}
	}
	r.cacheSet(ctx, cacheKey, res, 30*time.Second)
	return res, nil
}

func (r *Repository) UpdateStatus(ctx context.Context, id, tenantID uuid.UUID, status string, actor ActorContext) error {
	if status == "ongoing" {
		status = "active"
	}
	var before Booking
	if err := r.db.GetContext(ctx, &before, `SELECT * FROM bookings WHERE id = $1 AND tenant_id = $2 LIMIT 1`, id, tenantID); err != nil {
		return err
	}
	query := `
		UPDATE bookings
		SET
			status = $1::text,
			last_status_changed_at = NOW(),
			session_activated_at = CASE
				WHEN $1::text = 'active' AND session_activated_at IS NULL THEN NOW()
				ELSE session_activated_at
			END,
			completed_at = CASE
				WHEN $1::text = 'completed' AND completed_at IS NULL THEN NOW()
				ELSE completed_at
			END,
			cancelled_at = CASE
				WHEN $1::text = 'cancelled' AND cancelled_at IS NULL THEN NOW()
				ELSE cancelled_at
			END,
			no_show_at = CASE
				WHEN $1::text = 'no_show' AND no_show_at IS NULL THEN NOW()
				ELSE no_show_at
			END,
			-- Batal/tidak hadir & belum ada uang masuk → tagihan tak berlaku lagi
			-- (jangan tampil "Menunggu pembayaran"). Yg sudah bayar tetap (refund).
			payment_status = CASE
				WHEN $1::text IN ('cancelled', 'no_show') AND COALESCE(payment_status, '') IN ('', 'pending', 'unpaid', 'failed') THEN 'expired'
				ELSE payment_status
			END,
			-- Batal setelah ada uang masuk: kebijakan refund_mode tenant 'full' →
			-- wajib dikembalikan (masuk "Perlu refund"); 'forfeit' (default) →
			-- uang hangus jadi pendapatan bisnis (dihitung di laporan).
			needs_refund = CASE
				WHEN $1::text = 'cancelled' AND COALESCE(paid_amount, 0) > 0
					AND COALESCE((SELECT cs.refund_mode FROM tenant_cancellation_settings cs WHERE cs.tenant_id = bookings.tenant_id), 'forfeit') = 'full'
				THEN TRUE
				ELSE needs_refund
			END,
			needs_refund_reason = CASE
				WHEN $1::text = 'cancelled' AND COALESCE(paid_amount, 0) > 0
					AND COALESCE((SELECT cs.refund_mode FROM tenant_cancellation_settings cs WHERE cs.tenant_id = bookings.tenant_id), 'forfeit') = 'full'
				THEN 'Booking dibatalkan, dana dikembalikan sesuai kebijakan pembatalan.'
				ELSE needs_refund_reason
			END
		WHERE id = $2 AND tenant_id = $3`
	if _, err := r.db.ExecContext(ctx, query, status, id, tenantID); err != nil {
		return err
	}
	if redemptionStatus, ok := promoRedemptionStatusForBooking(status); ok {
		if err := r.updatePromoRedemptionStatus(ctx, r.db, id, redemptionStatus); err != nil {
			return err
		}
	}
	eventType := "booking.status_changed"
	title := "Status booking diperbarui"
	switch status {
	case "confirmed":
		eventType = "booking.confirmed"
		title = "Booking dikonfirmasi"
	case "active":
		eventType = "session.activated"
		title = "Sesi dimulai"
	case "completed":
		eventType = "session.completed"
		title = "Sesi selesai"
	case "cancelled":
		eventType = "booking.cancelled"
		title = "Booking dibatalkan"
	case "no_show":
		eventType = "booking.no_show"
		title = "Booking ditandai tidak hadir"
	}
	if err := r.CreateBookingEvent(ctx, r.db, BookingEventInput{
		BookingID:   id,
		TenantID:    tenantID,
		CustomerID:  &before.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   eventType,
		Title:       title,
		Description: fmt.Sprintf("Status berubah dari %s ke %s.", before.Status, status),
		Metadata:    map[string]any{"from_status": before.Status, "to_status": status},
	}); err != nil {
		return err
	}
	// Kartu stempel (Fase 2): booking selesai → coba earn (eligible bila sudah
	// lunas); dibatalkan/no-show → balik progres bila pernah earn. Best-effort.
	switch status {
	case "completed":
		r.earnBookingBestEffort(ctx, id)
	case "cancelled", "no_show":
		r.reverseBookingBestEffort(ctx, id)
	}
	r.InvalidateBookingCacheByID(ctx, id)
	return nil
}

// RescheduleBooking memindahkan jadwal booking (jam/tanggal) pada resource yang
// sama tanpa mengubah status/histori pembayaran. Durasi baru boleh berbeda dari
// durasi lama, tapi resource_id tetap sama (ganti resource dianggap kasus lain).
func (r *Repository) RescheduleBooking(ctx context.Context, id, tenantID uuid.UUID, newStart, newEnd time.Time, reason string, actor ActorContext) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var before Booking
	if err := tx.GetContext(ctx, &before, `SELECT * FROM bookings WHERE id = $1 AND tenant_id = $2 LIMIT 1 FOR UPDATE`, id, tenantID); err != nil {
		return err
	}

	var count int
	checkQuery := `
		SELECT COUNT(*) FROM bookings
		WHERE resource_id = $1 AND id != $2 AND tenant_id = $3
		AND ` + occupiedSlotSQL + `
		AND start_time < $5 AND end_time > $4`
	if err := tx.GetContext(ctx, &count, checkQuery, before.ResourceID, id, tenantID, newStart, newEnd); err != nil {
		return err
	}
	if count > 0 {
		return fmt.Errorf("SLOT WAKTU BARU SUDAH TERISI")
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE bookings
		SET start_time = $1,
			end_time = $2,
			rescheduled_at = NOW(),
			reschedule_count = reschedule_count + 1,
			last_status_changed_at = NOW()
		WHERE id = $3 AND tenant_id = $4`,
		newStart, newEnd, id, tenantID,
	); err != nil {
		return err
	}

	loc := r.tenantNow(ctx, tenantID).Location()
	desc := fmt.Sprintf("Jadwal dipindah dari %s ke %s.", formatEventTime(before.StartTime, before.EndTime, loc), formatEventTime(newStart, newEnd, loc))
	if strings.TrimSpace(reason) != "" {
		desc += " Alasan: " + strings.TrimSpace(reason)
	}
	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   id,
		TenantID:    tenantID,
		CustomerID:  &before.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "booking.rescheduled",
		Title:       "Jadwal booking dipindah",
		Description: desc,
		Metadata: map[string]any{
			"old_start_time": before.StartTime,
			"old_end_time":   before.EndTime,
			"new_start_time": newStart,
			"new_end_time":   newEnd,
			"reason":         reason,
		},
	}); err != nil {
		return err
	}

	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, id)
	return nil
}

// UpdateInternalNote menyimpan catatan bebas admin (tidak terlihat customer).
func (r *Repository) UpdateInternalNote(ctx context.Context, id, tenantID uuid.UUID, note string, actor ActorContext) error {
	var before Booking
	if err := r.db.GetContext(ctx, &before, `SELECT * FROM bookings WHERE id = $1 AND tenant_id = $2 LIMIT 1`, id, tenantID); err != nil {
		return err
	}
	if _, err := r.db.ExecContext(ctx, `UPDATE bookings SET internal_note = NULLIF($1, '') WHERE id = $2 AND tenant_id = $3`, strings.TrimSpace(note), id, tenantID); err != nil {
		return err
	}
	if err := r.CreateBookingEvent(ctx, r.db, BookingEventInput{
		BookingID:   id,
		TenantID:    tenantID,
		CustomerID:  &before.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "booking.note_updated",
		Title:       "Catatan booking diperbarui",
		Description: "Admin memperbarui catatan internal booking.",
		Metadata:    map[string]any{"note": note},
	}); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, id)
	return nil
}

func (r *Repository) Delete(ctx context.Context, id, tenantID uuid.UUID, reason string, actor ActorContext) (*Booking, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var booking Booking
	if err := tx.GetContext(ctx, &booking, `
		SELECT *
		FROM bookings
		WHERE id = $1 AND tenant_id = $2
		FOR UPDATE
	`, id, tenantID); err != nil {
		return nil, err
	}

	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   id,
		TenantID:    tenantID,
		CustomerID:  &booking.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "booking.deleted",
		Title:       "Booking dihapus",
		Description: "Booking dihapus dari laporan oleh admin.",
		Metadata: map[string]any{
			"status":         booking.Status,
			"payment_status": booking.PaymentStatus,
			"grand_total":    booking.GrandTotal,
			"deleted_by":     actor.Name,
			"reason":         reason,
		},
	}); err != nil {
		return nil, err
	}

	// Soft-delete: baris tetap ada (rekap kas konsisten, bisa dipulihkan, ada
	// jejak audit) tapi TERSARING dari semua laporan & daftar (deleted_at IS NULL).
	if _, err := tx.ExecContext(ctx, `
		UPDATE bookings
		SET deleted_at = now(), deleted_by = $3, deleted_reason = $4
		WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
	`, id, tenantID, actor.Name, reason); err != nil {
		return nil, err
	}

	// Kembalikan stok F&B yang sudah terpotong untuk booking ini (idempoten).
	if r.stock != nil {
		if err := r.stock.ReturnBookingSaleTx(ctx, tx, tenantID, id, actor.UserID); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	r.InvalidateBookingCache(ctx, booking)
	return &booking, nil
}

func (r *Repository) RecordDepositByAdmin(ctx context.Context, id, tenantID uuid.UUID, notes string, amount float64, actor ActorContext) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var before Booking
	if err := tx.GetContext(ctx, &before, `SELECT * FROM bookings WHERE id = $1 AND tenant_id = $2 LIMIT 1`, id, tenantID); err != nil {
		return err
	}

	// 'pending' tidak mengunci slot: pastikan slot belum diambil booking committed
	// lain sebelum admin mengonfirmasi lewat pencatatan DP.
	if err := bookingslot.Lock(ctx, tx, id); err != nil {
		return err
	}
	if strings.EqualFold(strings.TrimSpace(before.Status), "pending") {
		taken, err := bookingslot.Taken(ctx, tx, id)
		if err != nil {
			return err
		}
		if taken {
			return errors.New("SLOT SUDAH TERISI OLEH BOOKING LAIN")
		}
	}

	// Nominal DP: default sesuai booking; admin boleh override ke uang yg
	// benar-benar diterima → deposit_amount booking ikut disesuaikan.
	dp := before.DepositAmount
	if amount > 0 {
		dp = amount
	}

	now := time.Now().UTC()
	reference := fmt.Sprintf("ADMIN-DP-%d", now.UnixNano())
	actorName := strings.TrimSpace(actor.Name)
	if actorName == "" {
		actorName = "Admin"
	}
	adminNote := strings.TrimSpace(notes)
	if adminNote == "" {
		adminNote = "DP dicatat manual oleh admin tanpa menunggu upload customer."
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE bookings
		SET deposit_amount = $3,
			payment_status = CASE
				WHEN grand_total <= GREATEST(paid_amount, $3) THEN 'settled'
				ELSE 'partial_paid'
			END,
			status = CASE
				WHEN status = 'pending' THEN 'confirmed'
				ELSE status
			END,
			payment_method = 'cash',
			paid_amount = GREATEST(paid_amount, $3),
			balance_due = GREATEST(grand_total - GREATEST(paid_amount, $3), 0),
			settled_at = CASE
				WHEN grand_total <= GREATEST(paid_amount, $3) THEN COALESCE(settled_at, NOW())
				ELSE settled_at
			END,
			last_status_changed_at = CASE
				WHEN status = 'pending' THEN NOW()
				ELSE last_status_changed_at
			END,
			deposit_override_active = false,
			deposit_override_reason = NULL,
			deposit_override_by = NULL,
			deposit_override_at = NULL
		WHERE id = $1 AND tenant_id = $2`,
		id, tenantID, dp,
	); err != nil {
		return err
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO booking_payment_attempts (
			id, booking_id, tenant_id, customer_id, method_code, method_label, category, verification_type, payment_scope,
			amount, status, reference_code, payer_note, admin_note, metadata, submitted_at, verified_at, created_at, updated_at
		) VALUES (
			$1,$2,$3,$4,$5,$6,$7,$8,$9,
			$10,$11,$12,$13,$14,$15,$16,$17,$18,$19
		)`,
		uuid.New(), id, tenantID, before.CustomerID, "cash", "Tunai", "manual", "manual", "deposit",
		int64(dp), "verified", reference, "Diterima langsung oleh admin", adminNote, []byte(`{"source":"admin_recorded","method":"cash"}`), now, now, now, now,
	); err != nil {
		return err
	}

	if err := r.updatePromoRedemptionStatus(ctx, tx, id, "redeemed"); err != nil {
		return err
	}

	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   id,
		TenantID:    tenantID,
		CustomerID:  &before.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "payment.dp.recorded",
		Title:       "DP dicatat admin",
		Description: "Admin menandai DP sudah diterima dan booking siap dilanjutkan.",
		Metadata: map[string]any{
			"amount":    dp,
			"notes":     adminNote,
			"reference": reference,
		},
	}); err != nil {
		return err
	}

	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, id)
	return nil
}

func (r *Repository) OverrideDepositRequirement(ctx context.Context, id, tenantID uuid.UUID, reason string, actor ActorContext) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var before Booking
	if err := tx.GetContext(ctx, &before, `SELECT * FROM bookings WHERE id = $1 AND tenant_id = $2 LIMIT 1`, id, tenantID); err != nil {
		return err
	}

	overrideReason := strings.TrimSpace(reason)
	if overrideReason == "" {
		overrideReason = "Sesi diizinkan mulai sebelum DP masuk. Perlu follow-up pembayaran."
	}
	overrideBy := strings.TrimSpace(actor.Name)
	if overrideBy == "" {
		overrideBy = strings.TrimSpace(actor.Email)
	}
	if overrideBy == "" {
		overrideBy = "Admin"
	}

	// "Jalankan tanpa DP" = admin menjamin booking → ikut dikonfirmasi (bila
	// masih pending) agar tak nyangkut 'pending' selamanya & slot terkunci
	// sebagai booking committed. Cegah dobel: slot harus belum diambil.
	if err := bookingslot.Lock(ctx, tx, id); err != nil {
		return err
	}
	if strings.EqualFold(strings.TrimSpace(before.Status), "pending") {
		taken, err := bookingslot.Taken(ctx, tx, id)
		if err != nil {
			return err
		}
		if taken {
			return errors.New("SLOT SUDAH TERISI OLEH BOOKING LAIN")
		}
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE bookings
		SET deposit_override_active = true,
			deposit_override_reason = $3,
			deposit_override_by = $4,
			deposit_override_at = NOW(),
			status = CASE WHEN status = 'pending' THEN 'confirmed' ELSE status END,
			last_status_changed_at = CASE WHEN status = 'pending' THEN NOW() ELSE last_status_changed_at END,
			hold_until = NULL
		WHERE id = $1 AND tenant_id = $2`,
		id, tenantID, overrideReason, overrideBy,
	); err != nil {
		return err
	}

	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   id,
		TenantID:    tenantID,
		CustomerID:  &before.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "booking.dp_override.enabled",
		Title:       "Override DP diaktifkan",
		Description: "Admin mengizinkan sesi dimulai sebelum DP tercatat.",
		Metadata: map[string]any{
			"reason":      overrideReason,
			"override_by": overrideBy,
		},
	}); err != nil {
		return err
	}

	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, id)
	return nil
}

func (r *Repository) updatePromoRedemptionStatus(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID, status string) error {
	_, err := exec.ExecContext(ctx, `
		UPDATE tenant_promo_redemptions
		SET status = $2::varchar(20),
			redeemed_at = CASE
				WHEN $2::varchar(20) = 'redeemed' THEN COALESCE(redeemed_at, NOW())
				ELSE redeemed_at
			END
		WHERE booking_id = $1`,
		bookingID, status,
	)
	return err
}

func initialPromoRedemptionStatus(booking Booking) string {
	if strings.EqualFold(strings.TrimSpace(booking.Status), "active") {
		return "redeemed"
	}
	return "reserved"
}

func promoRedemptionStatusForBooking(status string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "active", "completed":
		return "redeemed", true
	case "cancelled":
		return "released", true
	default:
		return "", false
	}
}

func (r *Repository) SettlePaymentCash(ctx context.Context, id, tenantID uuid.UUID, actor ActorContext, cashReceived *float64, notes *string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var booking Booking
	if err := tx.GetContext(ctx, &booking, `SELECT * FROM bookings WHERE id = $1 AND tenant_id = $2 LIMIT 1`, id, tenantID); err != nil {
		return err
	}
	query := `
		UPDATE bookings
		SET payment_status = 'settled',
			payment_method = 'cash',
			paid_amount = grand_total,
			balance_due = 0,
			settled_at = COALESCE(settled_at, NOW()),
			deposit_override_active = false,
			deposit_override_reason = NULL,
			deposit_override_by = NULL,
			deposit_override_at = NULL
		WHERE id = $1 AND tenant_id = $2`
	if _, err := tx.ExecContext(ctx, query, id, tenantID); err != nil {
		return err
	}
	// Catat nominal yang diterima sebagai pembayaran terverifikasi - sumber
	// laporan "Uang masuk" & Z-Report (per tanggal bayar). Tanpa baris ini
	// pelunasan tunai booking tak punya nominal & waktu terima.
	if received := booking.GrandTotal - booking.PaidAmount; received > 0 {
		now := time.Now()
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO booking_payment_attempts (
				id, booking_id, tenant_id, customer_id, method_code, method_label, category, verification_type, payment_scope,
				amount, status, payer_note, metadata, submitted_at, verified_at, created_at, updated_at
			) VALUES ($1,$2,$3,$4,'cash','Tunai','manual','manual','settlement',$5,'verified','Pelunasan tunai oleh admin',
				'{"source":"admin_cash_settle","method":"cash"}'::jsonb,$6,$6,$6,$6)`,
			uuid.New(), id, tenantID, booking.CustomerID, int64(math.Round(received)), now,
		); err != nil {
			return err
		}
	}
	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   id,
		TenantID:    tenantID,
		CustomerID:  &booking.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "payment.cash.settled",
		Title:       "Pembayaran cash lunas",
		Description: "Admin menandai tagihan booking sudah lunas via cash.",
		Metadata:    map[string]any{"payment_method": "cash"},
	}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	// Kartu stempel: settle bisa terjadi setelah booking completed → coba earn
	// (EarnBookingTx sendiri yang memastikan status completed). Best-effort.
	r.earnBookingBestEffort(ctx, id)
	r.InvalidateBookingCacheByID(ctx, id)
	return nil
}

func (r *Repository) UpdateSessionActivatedAt(ctx context.Context, id, tenantID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE bookings
		SET session_activated_at = NOW(), last_status_changed_at = COALESCE(last_status_changed_at, NOW())
		WHERE id = $1 AND tenant_id = $2 AND session_activated_at IS NULL`,
		id, tenantID,
	)
	if err == nil {
		r.InvalidateBookingCacheByID(ctx, id)
	}
	return err
}

func (r *Repository) MarkReminderSent(ctx context.Context, id, tenantID uuid.UUID, field string) error {
	if field != "reminder_20m_sent_at" && field != "reminder_5m_sent_at" {
		return fmt.Errorf("invalid reminder field")
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var booking Booking
	if err := tx.GetContext(ctx, &booking, `SELECT * FROM bookings WHERE id = $1 AND tenant_id = $2 LIMIT 1`, id, tenantID); err != nil {
		return err
	}
	query := fmt.Sprintf(`UPDATE bookings SET %s = NOW() WHERE id = $1 AND tenant_id = $2 AND %s IS NULL`, field, field)
	result, err := tx.ExecContext(ctx, query, id, tenantID)
	if err != nil {
		return err
	}
	rows, _ := result.RowsAffected()
	if rows > 0 {
		minutes := 20
		if field == "reminder_5m_sent_at" {
			minutes = 5
		}
		if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
			BookingID:   id,
			TenantID:    tenantID,
			CustomerID:  &booking.CustomerID,
			ActorType:   "system",
			EventType:   fmt.Sprintf("reminder.%dm.sent", minutes),
			Title:       fmt.Sprintf("Reminder %d menit terkirim", minutes),
			Description: "Sistem mengirim pengingat sesi ke customer.",
			Metadata:    map[string]any{"minutes_before_start": minutes},
		}); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, id)
	return nil
}

// ExpiredHold = booking yang dibatalkan karena hold-nya kedaluwarsa.
type ExpiredHold struct {
	ID         uuid.UUID  `db:"id"`
	TenantID   uuid.UUID  `db:"tenant_id"`
	ResourceID uuid.UUID  `db:"resource_id"`
	CustomerID *uuid.UUID `db:"customer_id"`
	StartTime  time.Time  `db:"start_time"`
	EndTime    time.Time  `db:"end_time"`
}

// ExpireHeldBookings membatalkan booking 'pending' yang masa hold-nya sudah
// lewat dan TIDAK sedang menunggu verifikasi pembayaran. Slot pun kembali bebas.
func (r *Repository) ExpireHeldBookings(ctx context.Context) ([]ExpiredHold, error) {
	var out []ExpiredHold
	err := r.db.SelectContext(ctx, &out, `
		UPDATE bookings
		SET status = 'cancelled',
			cancelled_at = NOW(),
			cancelled_by = 'system',
			cancellation_reason = 'Hold kedaluwarsa, belum dibayar dalam batas waktu.',
			payment_status = CASE
				WHEN COALESCE(payment_status, '') IN ('', 'pending', 'unpaid', 'failed') THEN 'expired'
				ELSE payment_status
			END,
			last_status_changed_at = NOW()
		WHERE status = 'pending'
		  AND hold_until IS NOT NULL
		  AND hold_until <= NOW()
		  AND payment_status <> 'awaiting_verification'
		  AND NOT COALESCE(deposit_override_active, false)
		  AND resource_id IS NOT NULL
		RETURNING id, tenant_id, resource_id, customer_id, start_time, end_time
	`)
	return out, err
}

func (r *Repository) ListUpcoming(ctx context.Context, resourceID uuid.UUID, from time.Time) ([]Booking, error) {
	var bookings []Booking
	// Busy di kalender = committed ATAU pending yang masih memegang hold.
	query := `SELECT * FROM bookings
		WHERE resource_id = $1 AND end_time > $2
		AND ` + occupiedSlotSQL + `
		ORDER BY start_time ASC`
	err := r.db.SelectContext(ctx, &bookings, query, resourceID, from)
	return bookings, err
}

// FindAllByTenant mengembalikan booking tenant. [status] opsional (filter status
// tunggal). [from]/[to] opsional (rentang tanggal YYYY-MM-DD, difilter pada
// start_time; inklusif). Cache hanya dipakai untuk kueri tanpa rentang (jalur
// umum "semua"/per-status) agar tak meledakkan key untuk rentang ad-hoc.
// BookingListMaxRows - batas aman jumlah baris /bookings (pencegah respons
// membengkak saat data tenant sudah ribuan). Klien seharusnya mengirim from/to.
const BookingListMaxRows = 1000

func (r *Repository) FindAllByTenant(ctx context.Context, tenantID uuid.UUID, status, from, to, by string, limit int) ([]BookingDetail, error) {
	from = strings.TrimSpace(from)
	to = strings.TrimSpace(to)
	if limit <= 0 || limit > BookingListMaxRows {
		limit = BookingListMaxRows
	}
	// Kolom tanggal filter: jadwal (default) atau waktu dibuat (?by=created).
	dateCol := "b.start_time"
	order := " ORDER BY b.created_at DESC"
	if by == "created" {
		dateCol = "b.created_at"
	} else if from != "" || to != "" {
		order = " ORDER BY b.start_time ASC"
	}
	useCache := from == "" && to == "" && limit == BookingListMaxRows
	cacheKey := reservationTenantBookingsCacheKey(tenantID, status)
	if useCache {
		var cached []BookingDetail
		if r.cacheGet(ctx, cacheKey, &cached) {
			return cached, nil
		}
	}

	var res []BookingDetail
	query := `
		SELECT b.*, t.name as tenant_name, t.slug as tenant_slug, COALESCE(t.google_place_id, '') as tenant_google_place_id,
		COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta') as timezone,
		COALESCE((SELECT ctn.name FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = b.tenant_id), c.name) as customer_name, c.phone as customer_phone, res.name as resource_name,
		COALESCE((SELECT SUM(price_at_booking) FROM booking_options WHERE booking_id = b.id), 0) as total_resource,
		COALESCE((SELECT SUM(price_at_purchase * quantity) FROM order_items WHERE booking_id = b.id), 0) as total_fnb,
		-- Pembuat booking: nama admin dari event booking.created; booking mandiri = "Pelanggan".
		COALESCE((
			SELECT CASE WHEN NULLIF(BTRIM(be.actor_name), '') IS NULL THEN NULL
			            WHEN be.actor_type = 'customer' THEN 'Pelanggan'
			            ELSE BTRIM(be.actor_name) END
			FROM booking_events be
			WHERE be.booking_id = b.id AND be.event_type = 'booking.created'
			ORDER BY be.created_at ASC LIMIT 1
		), '') as created_by_name
		FROM bookings b
		JOIN tenants t ON t.id = b.tenant_id
		JOIN customers c ON b.customer_id = c.id
		JOIN resources res ON b.resource_id = res.id
		WHERE b.tenant_id = $1 AND b.deleted_at IS NULL`

	args := []any{tenantID}
	if status != "" {
		args = append(args, status)
		query += fmt.Sprintf(" AND b.status = $%d", len(args))
	}
	// Batas hari diinterpretasi di zona tenant (bukan UTC sesi DB).
	tzExpr := "COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta')"
	if from != "" {
		args = append(args, from)
		if by == "created" {
			query += fmt.Sprintf(" AND %s >= ($%d::date::timestamp AT TIME ZONE %s)", dateCol, len(args), tzExpr)
		} else {
			// Jadwal: ambil booking yang BERIRISAN dgn rentang (bukan cuma yang
			// mulai di dalamnya) - sewa bulanan yang mulai bulan lalu tetap tampil.
			query += fmt.Sprintf(" AND b.end_time > ($%d::date::timestamp AT TIME ZONE %s)", len(args), tzExpr)
		}
	}
	if to != "" {
		args = append(args, to)
		query += fmt.Sprintf(" AND %s < (($%d::date + 1)::timestamp AT TIME ZONE %s)", dateCol, len(args), tzExpr)
	}
	args = append(args, limit)
	query += order + fmt.Sprintf(" LIMIT $%d", len(args))

	if err := r.db.SelectContext(ctx, &res, query, args...); err != nil {
		return nil, err
	}

	for i := range res {
		normalizeDetailFinancials(&res[i])
	}
	if useCache {
		r.cacheSet(ctx, cacheKey, res, 30*time.Second)
	}
	return res, nil
}

func (r *Repository) GetAnalyticsSummary(ctx context.Context, tenantID uuid.UUID, days int) (*BookingAnalyticsSummary, error) {
	startAt, endAt := bookingAnalyticsWindow(r.tenantNow(ctx, tenantID), days)

	type summaryRow struct {
		Revenue       float64 `db:"revenue"`
		AddonRevenue  float64 `db:"addon_revenue"`
		BookingsCount int     `db:"bookings_count"`
	}

	var totals summaryRow
	if err := r.db.GetContext(ctx, &totals, `
		WITH order_totals AS (
			SELECT
				booking_id,
				COALESCE(SUM(price_at_purchase * quantity), 0) AS total_fnb
			FROM order_items
			GROUP BY booking_id
		)
		SELECT
			COALESCE(SUM((CASE WHEN LOWER(COALESCE(b.status, '')) IN ('no_show', 'cancelled', 'rejected') THEN COALESCE(b.paid_amount, 0) ELSE COALESCE(b.grand_total, 0) END)), 0) AS revenue,
			COALESCE(SUM(COALESCE(ot.total_fnb, 0)), 0) AS addon_revenue,
			COUNT(*) AS bookings_count
		FROM bookings b
		LEFT JOIN order_totals ot ON ot.booking_id = b.id
		WHERE b.tenant_id = $1
		  AND b.deleted_at IS NULL
		  AND (b.status NOT IN ('cancelled', 'rejected') OR (COALESCE(b.paid_amount, 0) > 0 AND NOT COALESCE(b.needs_refund, false))) -- booking batal bukan omzet (paritas laporan revenue)
			AND COALESCE(b.start_time, b.created_at) >= $2
			AND COALESCE(b.start_time, b.created_at) < $3
	`, tenantID, startAt, endAt); err != nil {
		return nil, err
	}

	dailySeries := make([]BookingAnalyticsDailyPoint, 0, days)
	if err := r.db.SelectContext(ctx, &dailySeries, `
		WITH tenant_meta AS (
			SELECT COALESCE(NULLIF(BTRIM(timezone), ''), 'Asia/Jakarta') AS timezone
			FROM tenants
			WHERE id = $1
			LIMIT 1
		),
		calendar AS (
			SELECT (
				(CURRENT_TIMESTAMP AT TIME ZONE (SELECT timezone FROM tenant_meta))::date - (($3 - 1) - day_offset)
			)::date AS local_day
			FROM generate_series(0, $3 - 1) AS series(day_offset)
		),
		booking_daily AS (
			SELECT
				DATE(COALESCE(b.start_time, b.created_at) AT TIME ZONE (SELECT timezone FROM tenant_meta)) AS local_day,
				COALESCE(SUM((CASE WHEN LOWER(COALESCE(b.status, '')) IN ('no_show', 'cancelled', 'rejected') THEN COALESCE(b.paid_amount, 0) ELSE COALESCE(b.grand_total, 0) END)), 0) AS revenue,
				COUNT(*) AS bookings_count
			FROM bookings b
			WHERE b.tenant_id = $1
			  AND b.deleted_at IS NULL
			  AND (b.status NOT IN ('cancelled', 'rejected') OR (COALESCE(b.paid_amount, 0) > 0 AND NOT COALESCE(b.needs_refund, false)))
				AND COALESCE(b.start_time, b.created_at) >= $2
				AND COALESCE(b.start_time, b.created_at) < $4
			GROUP BY 1
		)
		SELECT
			TO_CHAR(c.local_day, 'YYYY-MM-DD') AS date,
			TO_CHAR(c.local_day, 'DD/MM') AS label,
			COALESCE(bd.revenue, 0) AS revenue,
			COALESCE(bd.bookings_count, 0) AS bookings_count
		FROM calendar c
		LEFT JOIN booking_daily bd ON bd.local_day = c.local_day
		ORDER BY c.local_day ASC
	`, tenantID, startAt, days, endAt); err != nil {
		return nil, err
	}

	recentBookings := make([]BookingAnalyticsRecentBooking, 0, 8)
	if err := r.db.SelectContext(ctx, &recentBookings, `
		WITH order_totals AS (
			SELECT
				booking_id,
				COALESCE(SUM(price_at_purchase * quantity), 0) AS total_fnb
			FROM order_items
			GROUP BY booking_id
		)
		SELECT
			b.id,
			COALESCE((SELECT ctn.name FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = b.tenant_id), c.name) AS customer_name,
			r.name AS resource_name,
			b.start_time,
			b.created_at,
			COALESCE(b.payment_status, '') AS payment_status,
			COALESCE(b.grand_total, 0) AS grand_total,
			COALESCE(ot.total_fnb, 0) AS total_fnb
		FROM bookings b
		JOIN customers c ON c.id = b.customer_id
		JOIN resources r ON r.id = b.resource_id
		LEFT JOIN order_totals ot ON ot.booking_id = b.id
		WHERE b.tenant_id = $1
			AND (b.status NOT IN ('cancelled', 'rejected') OR (COALESCE(b.paid_amount, 0) > 0 AND NOT COALESCE(b.needs_refund, false)))
			AND COALESCE(b.start_time, b.created_at) >= $2
			AND COALESCE(b.start_time, b.created_at) < $3
		ORDER BY COALESCE(b.start_time, b.created_at) DESC, b.created_at DESC
		LIMIT 8
	`, tenantID, startAt, endAt); err != nil {
		return nil, err
	}

	addonBookings := make([]BookingAnalyticsRecentBooking, 0, 6)
	if err := r.db.SelectContext(ctx, &addonBookings, `
		WITH order_totals AS (
			SELECT
				booking_id,
				COALESCE(SUM(price_at_purchase * quantity), 0) AS total_fnb
			FROM order_items
			GROUP BY booking_id
		)
		SELECT
			b.id,
			COALESCE((SELECT ctn.name FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = b.tenant_id), c.name) AS customer_name,
			r.name AS resource_name,
			b.start_time,
			b.created_at,
			COALESCE(b.payment_status, '') AS payment_status,
			COALESCE(b.grand_total, 0) AS grand_total,
			COALESCE(ot.total_fnb, 0) AS total_fnb
		FROM bookings b
		JOIN customers c ON c.id = b.customer_id
		JOIN resources r ON r.id = b.resource_id
		JOIN order_totals ot ON ot.booking_id = b.id
		WHERE b.tenant_id = $1
			AND (b.status NOT IN ('cancelled', 'rejected') OR (COALESCE(b.paid_amount, 0) > 0 AND NOT COALESCE(b.needs_refund, false)))
			AND COALESCE(b.start_time, b.created_at) >= $2
			AND COALESCE(b.start_time, b.created_at) < $3
			AND COALESCE(ot.total_fnb, 0) > 0
		ORDER BY ot.total_fnb DESC, COALESCE(b.start_time, b.created_at) DESC
		LIMIT 6
	`, tenantID, startAt, endAt); err != nil {
		return nil, err
	}

	resourceLeaders := make([]BookingAnalyticsResourceStat, 0, 8)
	if err := r.db.SelectContext(ctx, &resourceLeaders, `
		SELECT
			b.resource_id AS id,
			r.name,
			COUNT(*) AS bookings_count,
			COALESCE(SUM((CASE WHEN LOWER(COALESCE(b.status, '')) IN ('no_show', 'cancelled', 'rejected') THEN COALESCE(b.paid_amount, 0) ELSE COALESCE(b.grand_total, 0) END)), 0) AS revenue,
			MAX(COALESCE(b.start_time, b.created_at)) AS last_booking_at
		FROM bookings b
		JOIN resources r ON r.id = b.resource_id
		WHERE b.tenant_id = $1
			AND (b.status NOT IN ('cancelled', 'rejected') OR (COALESCE(b.paid_amount, 0) > 0 AND NOT COALESCE(b.needs_refund, false)))
			AND COALESCE(b.start_time, b.created_at) >= $2
			AND COALESCE(b.start_time, b.created_at) < $3
		GROUP BY b.resource_id, r.name
		ORDER BY revenue DESC, bookings_count DESC
		LIMIT 8
	`, tenantID, startAt, endAt); err != nil {
		return nil, err
	}

	averageTicket := 0.0
	if totals.BookingsCount > 0 {
		averageTicket = totals.Revenue / float64(totals.BookingsCount)
	}

	return &BookingAnalyticsSummary{
		Revenue:         totals.Revenue,
		AddonRevenue:    totals.AddonRevenue,
		BookingsCount:   totals.BookingsCount,
		AverageTicket:   averageTicket,
		DailySeries:     dailySeries,
		ResourceLeaders: resourceLeaders,
		RecentBookings:  recentBookings,
		AddonBookings:   addonBookings,
	}, nil
}

// GetAdvancedAnalytics - metrik lanjutan (fitur Pro): jam sibuk, hari sibuk,
// retensi (baru vs kembali). Mode-agnostik: pakai bookings sebagai sumber
// (booking + addon F&B tercatat di grand_total). Semua dalam timezone tenant.
func (r *Repository) GetAdvancedAnalytics(ctx context.Context, tenantID uuid.UUID, days int) (*BookingAnalyticsAdvanced, error) {
	startAt, endAt := bookingAnalyticsWindow(r.tenantNow(ctx, tenantID), days)

	hours := make([]BookingAnalyticsBucket, 0, 24)
	if err := r.db.SelectContext(ctx, &hours, `
		WITH tz AS (
			SELECT COALESCE(NULLIF(BTRIM(timezone), ''), 'Asia/Jakarta') AS z
			FROM tenants WHERE id = $1 LIMIT 1
		)
		SELECT
			LPAD(EXTRACT(HOUR FROM COALESCE(b.start_time, b.created_at) AT TIME ZONE (SELECT z FROM tz))::int::text, 2, '0') AS key,
			LPAD(EXTRACT(HOUR FROM COALESCE(b.start_time, b.created_at) AT TIME ZONE (SELECT z FROM tz))::int::text, 2, '0') || ':00' AS label,
			COUNT(*) AS bookings_count,
			COALESCE(SUM(COALESCE(b.grand_total, 0)), 0) AS revenue
		FROM bookings b
		WHERE b.tenant_id = $1 AND b.deleted_at IS NULL
			AND COALESCE(b.start_time, b.created_at) >= $2
			AND COALESCE(b.start_time, b.created_at) < $3
		GROUP BY 1, 2
		ORDER BY 1
	`, tenantID, startAt, endAt); err != nil {
		return nil, err
	}

	type dowRow struct {
		Dow           int     `db:"dow"`
		BookingsCount int     `db:"bookings_count"`
		Revenue       float64 `db:"revenue"`
	}
	dowRows := make([]dowRow, 0, 7)
	if err := r.db.SelectContext(ctx, &dowRows, `
		WITH tz AS (
			SELECT COALESCE(NULLIF(BTRIM(timezone), ''), 'Asia/Jakarta') AS z
			FROM tenants WHERE id = $1 LIMIT 1
		)
		SELECT
			EXTRACT(DOW FROM COALESCE(b.start_time, b.created_at) AT TIME ZONE (SELECT z FROM tz))::int AS dow,
			COUNT(*) AS bookings_count,
			COALESCE(SUM(COALESCE(b.grand_total, 0)), 0) AS revenue
		FROM bookings b
		WHERE b.tenant_id = $1 AND b.deleted_at IS NULL
			AND COALESCE(b.start_time, b.created_at) >= $2
			AND COALESCE(b.start_time, b.created_at) < $3
		GROUP BY 1
	`, tenantID, startAt, endAt); err != nil {
		return nil, err
	}
	// Susun 7 hari (Sen..Min) dgn label Indonesia, isi 0 bila kosong.
	dayLabel := map[int]string{0: "Min", 1: "Sen", 2: "Sel", 3: "Rab", 4: "Kam", 5: "Jum", 6: "Sab"}
	byDow := map[int]dowRow{}
	for _, d := range dowRows {
		byDow[d.Dow] = d
	}
	order := []int{1, 2, 3, 4, 5, 6, 0}
	days7 := make([]BookingAnalyticsBucket, 0, 7)
	for _, dw := range order {
		d := byDow[dw]
		days7 = append(days7, BookingAnalyticsBucket{
			Key:           dayLabel[dw],
			Label:         dayLabel[dw],
			BookingsCount: d.BookingsCount,
			Revenue:       d.Revenue,
		})
	}

	var ret BookingAnalyticsRetention
	if err := r.db.GetContext(ctx, &ret, `
		WITH `+analyticsTxCTE+`,
		win AS (
			SELECT DISTINCT customer_id FROM tx
			WHERE customer_id IS NOT NULL AND at >= $2 AND at < $3
		)
		SELECT
			(SELECT COUNT(*) FROM win) AS total_customers,
			(SELECT COUNT(*) FROM win w WHERE EXISTS (
				SELECT 1 FROM tx p WHERE p.customer_id = w.customer_id AND p.at < $2
			)) AS returning_customers
	`, tenantID, startAt, endAt); err != nil {
		return nil, err
	}
	ret.NewCustomers = ret.TotalCustomers - ret.ReturningCustomers
	if ret.TotalCustomers > 0 {
		ret.RepeatRate = float64(ret.ReturningCustomers) / float64(ret.TotalCustomers)
	}

	res := &BookingAnalyticsAdvanced{
		PeakHours: hours,
		PeakDays:  days7,
		Retention: ret,
	}
	if err := r.loadAnalyticsInsights(ctx, tenantID, days, startAt, endAt, res); err != nil {
		return nil, err
	}
	return res, nil
}

func (r *Repository) GetReceiptContext(ctx context.Context, bookingID, tenantID uuid.UUID) (*ReceiptContext, error) {
	var receipt ReceiptContext
	query := `
		SELECT
			b.*,
			t.name AS tenant_name,
			t.plan AS tenant_plan,
			t.subscription_status AS tenant_status,
			COALESCE(t.receipt_hide_wordmark, false) AS receipt_hide_wordmark,
			COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta') AS timezone,
			COALESCE((
				SELECT NULLIF(BTRIM(be.actor_name), '')
				FROM booking_events be
				WHERE be.booking_id = b.id
					AND be.actor_type = 'admin'
					AND NULLIF(BTRIM(be.actor_name), '') IS NOT NULL
					AND be.event_type IN (
						'payment.cash.settled',
						'payment.dp.recorded',
						'session.activated',
						'session.completed',
						'session.extended',
						'booking.created'
					)
				ORDER BY be.created_at DESC
				LIMIT 1
			), 'Admin') AS cashier_name,
			t.receipt_title,
			t.receipt_subtitle,
			t.receipt_footer,
			t.receipt_whatsapp_text,
			t.receipt_template,
			t.receipt_show_addons,
			COALESCE(NULLIF(pm.display_name, ''), b.payment_method) AS payment_method_label,
			COALESCE((SELECT ctn.name FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = b.tenant_id), c.name) AS customer_name,
			c.phone AS customer_phone,
			res.name AS resource_name,
			COALESCE((SELECT SUM(price_at_booking) FROM booking_options WHERE booking_id = b.id), 0) AS total_resource,
			COALESCE((SELECT SUM(price_at_purchase * quantity) FROM order_items WHERE booking_id = b.id), 0) AS total_fnb
		FROM bookings b
		JOIN tenants t ON t.id = b.tenant_id
		JOIN customers c ON c.id = b.customer_id
		JOIN resources res ON res.id = b.resource_id
		LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = b.tenant_id AND pm.code = b.payment_method
		WHERE b.id = $1 AND b.tenant_id = $2
		LIMIT 1`
	if err := r.db.GetContext(ctx, &receipt, query, bookingID, tenantID); err != nil {
		return nil, err
	}
	normalizeBookingFinancials(&receipt.Booking, receipt.TotalResource, receipt.TotalFnb)

	receipt.Options = make([]BookingOptionDetail, 0)
	if err := r.db.SelectContext(ctx, &receipt.Options, `
		SELECT
			bo.id, COALESCE(ri.name, bo.custom_label, 'Biaya lain') as item_name,
			COALESCE(ri.item_type, 'custom') as item_type,
			bo.price_at_booking, bo.quantity, COALESCE(ri.price, bo.price_at_booking) as unit_price,
			bo.post_session, bo.base_quantity, bo.resource_item_id
		FROM booking_options bo
		LEFT JOIN resource_items ri ON bo.resource_item_id = ri.id
		WHERE bo.booking_id = $1
		ORDER BY bo.post_session ASC,
			CASE
				WHEN ri.item_type IN ('main_option', 'console_option', 'main') THEN 0
				WHEN ri.item_type = 'add_on' THEN 1
				WHEN bo.resource_item_id IS NULL THEN 3
				ELSE 2
			END,
			bo.created_at ASC, bo.price_at_booking DESC, bo.id`, receipt.ID); err != nil {
		return nil, err
	}

	receipt.Orders = make([]OrderItem, 0)
	if err := r.db.SelectContext(ctx, &receipt.Orders, `
		SELECT oi.id, oi.booking_id, oi.fnb_item_id, f.name as item_name, oi.quantity, oi.price_at_purchase,
		(oi.quantity * oi.price_at_purchase) as subtotal, oi.metadata
		FROM order_items oi
		JOIN fnb_items f ON oi.fnb_item_id = f.id
		WHERE oi.booking_id = $1
		ORDER BY oi.created_at ASC, oi.id`, receipt.ID); err != nil {
		return nil, err
	}

	return &receipt, nil
}

// GetCancellationPolicy membaca kebijakan pembatalan tenant.
// Kalau belum diset, kembalikan default (pembatalan mandiri nonaktif).
func (r *Repository) GetCancellationPolicy(ctx context.Context, tenantID uuid.UUID) (CancellationPolicy, error) {
	var p CancellationPolicy
	err := r.db.GetContext(ctx, &p, `
		SELECT customer_cancel_enabled, cutoff_hours, refund_mode, require_reason, allowed_statuses
		FROM tenant_cancellation_settings
		WHERE tenant_id = $1
		LIMIT 1`, tenantID)
	if err == sql.ErrNoRows {
		return CancellationPolicy{RefundMode: "forfeit", AllowedStatuses: "pending,confirmed"}, nil
	}
	if err != nil {
		return CancellationPolicy{}, err
	}
	return p, nil
}

// SetCancellationReason menyimpan alasan & pelaku pembatalan pada booking.
func (r *Repository) SetCancellationReason(ctx context.Context, bookingID uuid.UUID, by, reason string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE bookings SET cancellation_reason = $2, cancelled_by = $3
		WHERE id = $1`, bookingID, reason, by)
	return err
}

// LogBookingEvent mencatat 1 event ke timeline (pakai koneksi utama).
func (r *Repository) LogBookingEvent(ctx context.Context, input BookingEventInput) error {
	return r.CreateBookingEvent(ctx, r.db, input)
}

func extendDescription(n int, item *ExtendItem) string {
	if item == nil {
		return fmt.Sprintf("Durasi ditambah %d sesi.", n)
	}
	if isInterdayPriceUnit(item.PriceUnit) {
		return fmt.Sprintf("Durasi ditambah %d× %s (+%d %s).", n, item.Name, n, priceUnitWord(item.PriceUnit))
	}
	return fmt.Sprintf("Durasi ditambah %d× %s (+%d menit).", n, item.Name, n*item.UnitDuration)
}

func extendMetadata(n int, item *ExtendItem, oldEnd, newEnd time.Time) map[string]any {
	m := map[string]any{"additional_duration": n, "old_end_time": oldEnd, "new_end_time": newEnd}
	if item != nil {
		m["resource_item_id"] = item.ID
		m["item_name"] = item.Name
		m["added_minutes"] = n * item.UnitDuration
	}
	return m
}

// --- Tambahan tagihan setelah sesi selesai (migration 000178) ---

// PostSessionCharge: kind = "package" | "addon" (itemID wajib) | "custom" (label+amount).
type PostSessionCharge struct {
	Kind   string
	ItemID *uuid.UUID
	Label  string
	Amount float64
	// true = ditambah setelah sesi selesai (jadwal tak berubah).
	PostSession bool
}

func (r *Repository) AddPostSessionCharge(ctx context.Context, bookingID uuid.UUID, ch PostSessionCharge, actor ActorContext) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var name string
	var price float64
	switch ch.Kind {
	case "package", "addon":
		types := []string{"main_option", "console_option", "main"}
		if ch.Kind == "addon" {
			types = []string{"add_on"}
		}
		if ch.ItemID == nil {
			return errors.New("ITEM WAJIB DIPILIH")
		}
		if err := tx.QueryRowxContext(ctx, `
			SELECT ri.name, COALESCE(ri.price, 0)
			FROM bookings b
			JOIN resource_items ri ON ri.id = $2 AND ri.resource_id = b.resource_id
			WHERE b.id = $1 AND ri.item_type = ANY($3)`,
			bookingID, *ch.ItemID, pq.Array(types)).Scan(&name, &price); err != nil {
			return errors.New("ITEM TIDAK VALID UNTUK RESOURCE INI")
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO booking_options (id, booking_id, resource_item_id, quantity, price_at_booking, post_session)
			VALUES (gen_random_uuid(), $1, $2, 1, $3, $4)`, bookingID, *ch.ItemID, price, ch.PostSession); err != nil {
			return err
		}
	case "custom":
		name, price = ch.Label, ch.Amount
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO booking_options (id, booking_id, resource_item_id, quantity, price_at_booking, custom_label, post_session)
			VALUES (gen_random_uuid(), $1, NULL, 1, $2, $3, $4)`, bookingID, price, name, ch.PostSession); err != nil {
			return err
		}
	default:
		return errors.New("JENIS TAMBAHAN TIDAK VALID")
	}

	if err := r.recalculateBookingTotalsTx(ctx, tx, bookingID); err != nil {
		return err
	}
	var booking Booking
	if err := tx.GetContext(ctx, &booking, `SELECT * FROM bookings WHERE id = $1 LIMIT 1`, bookingID); err != nil {
		return err
	}
	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   bookingID,
		TenantID:    booking.TenantID,
		CustomerID:  &booking.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "charge.item.added",
		Title:       map[bool]string{true: "Tambahan setelah sesi", false: "Item ditambahkan"}[ch.PostSession],
		Description: fmt.Sprintf("%s %s ditambahkan ke tagihan.", name, formatReceiptIDR(price)),
		Metadata:    map[string]any{"kind": ch.Kind, "label": name, "amount": price},
	}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, bookingID)
	return nil
}

// --- Edit rincian: kurangi/hapus item (selama belum lunas) ---

// ErrBelowPaid: perubahan membuat total < yang sudah dibayar.
type ErrBelowPaid struct{ Paid float64 }

func (e ErrBelowPaid) Error() string {
	return fmt.Sprintf("TOTAL TIDAK BOLEH DI BAWAH YANG SUDAH DIBAYAR (%s)", formatReceiptIDR(e.Paid))
}

// finishItemEditTx: hitung ulang, tolak bila total < dibayar, catat timeline.
func (r *Repository) finishItemEditTx(ctx context.Context, tx *sqlx.Tx, bookingID uuid.UUID, actor ActorContext, eventType, title, desc string, meta map[string]any) error {
	if err := r.recalculateBookingTotalsTx(ctx, tx, bookingID); err != nil {
		return err
	}
	var booking Booking
	if err := tx.GetContext(ctx, &booking, `SELECT * FROM bookings WHERE id = $1 LIMIT 1`, bookingID); err != nil {
		return err
	}
	if booking.GrandTotal+0.5 < booking.PaidAmount {
		return ErrBelowPaid{Paid: booking.PaidAmount}
	}
	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   bookingID,
		TenantID:    booking.TenantID,
		CustomerID:  &booking.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   eventType,
		Title:       title,
		Description: desc,
		Metadata:    meta,
	}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, bookingID)
	return nil
}

// ReduceBookingOption mengurangi 1 unit baris booking_options.
//   - paket (main): minimal 1 unit paket utama tersisa di booking. Bila
//     moveEnd (sesi berjalan & baris bukan tambahan setelah sesi), jam selesai
//     mundur sebesar durasi 1 unit.
//   - add-on / biaya lain: baris dihapus.
func (r *Repository) ReduceBookingOption(ctx context.Context, bookingID, optionID uuid.UUID, moveEnd bool, actor ActorContext) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var row struct {
		Qty         int     `db:"quantity"`
		Base        int     `db:"base_quantity"`
		Price       float64 `db:"price_at_booking"`
		Name        string  `db:"name"`
		ItemType    string  `db:"item_type"`
		UnitMin     int     `db:"unit_min"`
		PostSession bool    `db:"post_session"`
	}
	if err := tx.GetContext(ctx, &row, `
		SELECT bo.quantity, bo.base_quantity, bo.price_at_booking, bo.post_session,
			COALESCE(ri.name, bo.custom_label, 'Biaya lain') AS name,
			COALESCE(ri.item_type, 'custom') AS item_type,
			COALESCE(NULLIF(ri.unit_duration, 0), 60) AS unit_min
		FROM booking_options bo
		LEFT JOIN resource_items ri ON ri.id = bo.resource_item_id
		WHERE bo.id = $2 AND bo.booking_id = $1
		FOR UPDATE OF bo`, bookingID, optionID); err != nil {
		return errors.New("ITEM TIDAK DITEMUKAN")
	}

	isMain := row.ItemType == "main_option" || row.ItemType == "console_option" || row.ItemType == "main"
	unitPrice := row.Price
	if row.Qty > 1 {
		unitPrice = row.Price / float64(row.Qty)
	}
	if isMain && row.Qty-1 < row.Base {
		return errors.New("PAKET AWAL TIDAK BISA DIKURANGI, GUNAKAN GANTI PAKET")
	}
	if isMain {
		var mainQty int
		if err := tx.GetContext(ctx, &mainQty, `
			SELECT COALESCE(SUM(bo.quantity), 0) FROM booking_options bo
			JOIN resource_items ri ON ri.id = bo.resource_item_id
			WHERE bo.booking_id = $1 AND ri.item_type IN ('main_option', 'console_option', 'main')`, bookingID); err != nil {
			return err
		}
		if mainQty <= 1 {
			return errors.New("PAKET UTAMA TIDAK BISA DIHAPUS, MINIMAL 1 UNIT")
		}
	}
	if isMain && row.Qty > 1 {
		if _, err := tx.ExecContext(ctx, `
			UPDATE booking_options SET quantity = quantity - 1, price_at_booking = price_at_booking - $2
			WHERE id = $1`, optionID, unitPrice); err != nil {
			return err
		}
	} else {
		if _, err := tx.ExecContext(ctx, `DELETE FROM booking_options WHERE id = $1`, optionID); err != nil {
			return err
		}
	}
	if isMain && moveEnd && !row.PostSession {
		// Mundurkan jam selesai 1 unit, tapi tak boleh <= jam mulai.
		if _, err := tx.ExecContext(ctx, `
			UPDATE bookings SET end_time = GREATEST(end_time - make_interval(mins => $2), start_time + interval '1 minute')
			WHERE id = $1`, bookingID, row.UnitMin); err != nil {
			return err
		}
	}
	desc := fmt.Sprintf("%s %s dihapus dari tagihan.", row.Name, formatReceiptIDR(unitPrice))
	if isMain {
		desc = fmt.Sprintf("%s dikurangi 1 unit (%s).", row.Name, formatReceiptIDR(unitPrice))
	}
	return r.finishItemEditTx(ctx, tx, bookingID, actor, "charge.item.removed", "Item dikurangi", desc,
		map[string]any{"option_id": optionID, "name": row.Name, "amount": unitPrice, "item_type": row.ItemType})
}

// ReduceBookingOrderItem mengurangi 1 qty pesanan F&B (hapus bila tinggal 1)
// dan mengembalikan stoknya (bila modul inventori aktif).
func (r *Repository) ReduceBookingOrderItem(ctx context.Context, bookingID, orderItemID uuid.UUID, actor ActorContext) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var row struct {
		Qty      int       `db:"quantity"`
		Price    float64   `db:"price_at_purchase"`
		Name     string    `db:"name"`
		TenantID uuid.UUID `db:"tenant_id"`
	}
	if err := tx.GetContext(ctx, &row, `
		SELECT oi.quantity, oi.price_at_purchase, COALESCE(f.name, 'Menu') AS name, b.tenant_id
		FROM order_items oi
		JOIN bookings b ON b.id = oi.booking_id
		LEFT JOIN fnb_items f ON f.id = oi.fnb_item_id
		WHERE oi.id = $2 AND oi.booking_id = $1
		FOR UPDATE OF oi`, bookingID, orderItemID); err != nil {
		return errors.New("PESANAN TIDAK DITEMUKAN")
	}
	if r.stock != nil && row.Qty > 0 {
		if err := r.stock.ReturnBookingItemTx(ctx, tx, row.TenantID, orderItemID, 1.0/float64(row.Qty), actor.UserID); err != nil {
			return err
		}
	}
	if row.Qty > 1 {
		if _, err := tx.ExecContext(ctx, `UPDATE order_items SET quantity = quantity - 1 WHERE id = $1`, orderItemID); err != nil {
			return err
		}
	} else {
		// Baris dihapus; movement stok ber-ref order_item tetap ada (sale + void_return
		// saling meniadakan) sehingga ReturnBookingSaleTx tak mengembalikan dua kali.
		if _, err := tx.ExecContext(ctx, `DELETE FROM order_items WHERE id = $1`, orderItemID); err != nil {
			return err
		}
	}
	return r.finishItemEditTx(ctx, tx, bookingID, actor, "charge.item.removed", "Pesanan dikurangi",
		fmt.Sprintf("%s dikurangi 1 (%s).", row.Name, formatReceiptIDR(row.Price)),
		map[string]any{"order_item_id": orderItemID, "name": row.Name, "amount": row.Price})
}

// --- Ganti paket utama ---

// SwapOptionInfo: baris paket yang akan diganti + menit paket utama lain
// (yang ikut menentukan jam selesai saat sesi berjalan).
type SwapOptionInfo struct {
	Qty            int        `db:"quantity"`
	Base           int        `db:"base_quantity"`
	Price          float64    `db:"price_at_booking"`
	Name           string     `db:"name"`
	ItemType       string     `db:"item_type"`
	ResourceItemID *uuid.UUID `db:"resource_item_id"`
	PostSession    bool       `db:"post_session"`
	OtherMinutes   int        `db:"other_minutes"`
}

func (r *Repository) GetSwapOptionInfo(ctx context.Context, bookingID, optionID uuid.UUID) (*SwapOptionInfo, error) {
	var info SwapOptionInfo
	err := r.db.GetContext(ctx, &info, `
		SELECT bo.quantity, bo.base_quantity, bo.price_at_booking, bo.resource_item_id, bo.post_session,
			COALESCE(ri.name, bo.custom_label, '-') AS name,
			COALESCE(ri.item_type, 'custom') AS item_type,
			COALESCE((
				SELECT SUM(o.quantity * COALESCE(NULLIF(r2.unit_duration, 0), 60))
				FROM booking_options o
				JOIN resource_items r2 ON r2.id = o.resource_item_id
				WHERE o.booking_id = bo.booking_id AND o.id <> bo.id AND o.post_session = false
				  AND r2.item_type IN ('main_option', 'console_option', 'main')
			), 0) AS other_minutes
		FROM booking_options bo
		LEFT JOIN resource_items ri ON ri.id = bo.resource_item_id
		WHERE bo.id = $2 AND bo.booking_id = $1`, bookingID, optionID)
	if err != nil {
		return nil, errors.New("PAKET TIDAK DITEMUKAN DI BOOKING INI")
	}
	return &info, nil
}

// SwapBookingPackage mengganti paket di satu baris (unit tetap). newEnd != nil
// (sesi berjalan) → jam selesai diganti setelah cek bentrok jadwal.
func (r *Repository) SwapBookingPackage(ctx context.Context, bookingID, resourceID, optionID uuid.UUID, oldName string, newItem *ExtendItem, qty int, startTime time.Time, newEnd *time.Time, actor ActorContext) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if newEnd != nil {
		var count int
		if err := tx.GetContext(ctx, &count, `
			SELECT COUNT(*) FROM bookings
			WHERE resource_id = $1 AND id != $2
			AND `+occupiedSlotSQL+`
			AND start_time < $4 AND end_time > $3`, resourceID, bookingID, startTime, *newEnd); err != nil {
			return err
		}
		if count > 0 {
			return errors.New("SLOT WAKTU SUDAH TERISI, PAKET BARU MENABRAK BOOKING LAIN")
		}
		if _, err := tx.ExecContext(ctx, `UPDATE bookings SET end_time = $2 WHERE id = $1`, bookingID, *newEnd); err != nil {
			return err
		}
	}
	newPrice := newItem.Price * float64(qty)
	res, err := tx.ExecContext(ctx, `
		UPDATE booking_options SET resource_item_id = $3, price_at_booking = $4
		WHERE id = $2 AND booking_id = $1`, bookingID, optionID, newItem.ID, newPrice)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("PAKET TIDAK DITEMUKAN DI BOOKING INI")
	}
	return r.finishItemEditTx(ctx, tx, bookingID, actor, "charge.package.swapped", "Paket diganti",
		fmt.Sprintf("Paket diganti: %s → %s (%d unit, %s).", oldName, newItem.Name, qty, formatReceiptIDR(newPrice)),
		map[string]any{"option_id": optionID, "from": oldName, "to": newItem.Name, "to_item_id": newItem.ID, "qty": qty, "amount": newPrice})
}

// UpdateFormAnswers menyimpan snapshot jawaban pertanyaan booking + timeline.
func (r *Repository) UpdateFormAnswers(ctx context.Context, bookingID, tenantID uuid.UUID, answers []bookingform.Answer, actor ActorContext) error {
	if answers == nil {
		answers = []bookingform.Answer{}
	}
	raw, err := json.Marshal(answers)
	if err != nil {
		return err
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var customerID uuid.UUID
	if err := tx.GetContext(ctx, &customerID, `
		UPDATE bookings SET form_answers = $3 WHERE id = $1 AND tenant_id = $2 RETURNING customer_id`,
		bookingID, tenantID, raw); err != nil {
		return errors.New("BOOKING TIDAK DITEMUKAN")
	}
	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   bookingID,
		TenantID:    tenantID,
		CustomerID:  &customerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "booking.form_answers.updated",
		Title:       "Jawaban pertanyaan diubah",
		Description: fmt.Sprintf("%d jawaban tersimpan.", len(answers)),
		Metadata:    map[string]any{"count": len(answers)},
	}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, bookingID)
	return nil
}

// SetCreatedEventActor menandai event booking.created dengan admin pembuatnya
// (CreateWithItems selalu mencatat "customer"). Dipakai jalur booking manual.
func (r *Repository) SetCreatedEventActor(ctx context.Context, bookingID uuid.UUID, actor ActorContext) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE booking_events
		SET actor_type = $2, actor_user_id = $3, actor_name = $4, actor_email = $5, actor_role = $6
		WHERE booking_id = $1 AND event_type = 'booking.created'`,
		bookingID, defaultString(actor.Type, "admin"), actor.UserID, actor.Name, actor.Email, actor.Role)
	return err
}

// AttachLoyaltyReward memasang tebus hadiah stempel ke booking yang SUDAH ada
// (alternatif toggle saat create). Syarat: belum selesai/batal, belum lunas
// penuh lewat pembayaran, tanpa promo/poin/hadiah lain. Potongan dihitung dari
// subtotal efektif (rincian + aturan harga), ber-cap reward_value; kepenuhan
// kartu + hadiah yang sedang terpasang di booking lain dicek oleh hook.
func (r *Repository) AttachLoyaltyReward(ctx context.Context, tenantID, bookingID uuid.UUID, actor ActorContext) error {
	if r.points == nil {
		return fmt.Errorf("PROGRAM LOYALTI TIDAK AKTIF")
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var b Booking
	if err := tx.GetContext(ctx, &b, `SELECT * FROM bookings WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, bookingID, tenantID); err != nil {
		return fmt.Errorf("BOOKING TIDAK DITEMUKAN")
	}
	switch b.Status {
	case "completed", "cancelled", "canceled", "expired", "rejected", "no_show":
		return fmt.Errorf("HADIAH HANYA BISA DIPASANG PADA BOOKING YANG BELUM SELESAI")
	}
	if b.LoyaltyRewardValue > 0 {
		return fmt.Errorf("HADIAH SUDAH TERPASANG DI BOOKING INI")
	}
	if b.PromoID != nil || b.LoyaltyPointsUsed > 0 || b.DiscountAmount > 0 {
		return fmt.Errorf("BOOKING SUDAH MEMAKAI PROMO/POIN, LEPAS DULU UNTUK MEMAKAI HADIAH")
	}
	var gross float64
	if err := tx.GetContext(ctx, &gross, `
		SELECT
			COALESCE((SELECT SUM(price_at_booking) FROM booking_options WHERE booking_id = $1), 0)
			+ COALESCE((SELECT SUM(price_at_purchase * quantity) FROM order_items WHERE booking_id = $1), 0)`, bookingID); err != nil {
		return err
	}
	subtotal := gross + b.PricingRuleDiscount
	if subtotal <= 0 {
		return fmt.Errorf("TIDAK ADA TAGIHAN UNTUK DIPOTONG HADIAH")
	}
	disc, cardID, err := r.points.PrepareRewardForBooking(ctx, tenantID, b.CustomerID, int64(subtotal))
	if err != nil {
		return err
	}
	if disc <= 0 || cardID == uuid.Nil {
		return fmt.Errorf("PELANGGAN BELUM PUNYA HADIAH YANG BISA DIPAKAI")
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE bookings
		SET discount_amount = $2, loyalty_reward_value = $3, loyalty_reward_card_id = $4
		WHERE id = $1`, bookingID, float64(disc), int(disc), cardID); err != nil {
		return err
	}
	if err := r.recalculateBookingTotalsTx(ctx, tx, bookingID); err != nil {
		return err
	}
	// Tertutup penuh oleh hadiah: booking yang masih menunggu bayar langsung
	// lunas & terkonfirmasi (paritas create dgn total 0) - kalau tidak, hold
	// scheduler membatalkannya karena "belum dibayar".
	if _, err := tx.ExecContext(ctx, `
		UPDATE bookings
		SET payment_status = 'paid', balance_due = 0, deposit_amount = 0, hold_until = NULL,
			status = CASE WHEN status = 'pending' THEN 'confirmed' ELSE status END
		WHERE id = $1 AND grand_total <= 0 AND payment_status IN ('pending', 'unpaid', 'partial_paid')`, bookingID); err != nil {
		return err
	}
	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   bookingID,
		TenantID:    b.TenantID,
		CustomerID:  &b.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "loyalty.reward_attached",
		Title:       "Hadiah stempel dipakai",
		Description: fmt.Sprintf("Potongan hadiah stempel Rp%d dipasang ke tagihan.", disc),
		Metadata:    map[string]any{"reward_value": disc, "card_id": cardID.String()},
	}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, bookingID)
	return nil
}

// DetachLoyaltyReward melepas hadiah stempel dari booking yang belum selesai
// sehingga hadiah bebas dipakai di booking lain (tanpa membatalkan booking).
// Tagihan dihitung ulang; booking yang sudah lunas turun ke partial_paid bila
// muncul sisa.
func (r *Repository) DetachLoyaltyReward(ctx context.Context, tenantID, bookingID uuid.UUID, actor ActorContext) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var b Booking
	if err := tx.GetContext(ctx, &b, `SELECT * FROM bookings WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, bookingID, tenantID); err != nil {
		return fmt.Errorf("BOOKING TIDAK DITEMUKAN")
	}
	if b.LoyaltyRewardValue <= 0 {
		return fmt.Errorf("BOOKING INI TIDAK MEMAKAI HADIAH")
	}
	if b.LoyaltyRewardRedeemedAt != nil || b.Status == "completed" {
		return fmt.Errorf("HADIAH SUDAH DITEBUS (BOOKING SELESAI), TIDAK BISA DILEPAS")
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE bookings
		SET discount_amount = 0, loyalty_reward_value = 0, loyalty_reward_card_id = NULL
		WHERE id = $1`, bookingID); err != nil {
		return err
	}
	if err := r.recalculateBookingTotalsTx(ctx, tx, bookingID); err != nil {
		return err
	}
	if err := r.CreateBookingEvent(ctx, tx, BookingEventInput{
		BookingID:   bookingID,
		TenantID:    b.TenantID,
		CustomerID:  &b.CustomerID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorEmail:  actor.Email,
		ActorRole:   actor.Role,
		EventType:   "loyalty.reward_detached",
		Title:       "Hadiah stempel dilepas",
		Description: fmt.Sprintf("Potongan hadiah stempel Rp%d dilepas; hadiah kembali tersedia.", b.LoyaltyRewardValue),
		Metadata:    map[string]any{"reward_value": b.LoyaltyRewardValue},
	}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateBookingCacheByID(ctx, bookingID)
	return nil
}

// normalizeDetailFinancials - BookingDetail punya field GrandTotal &
// DiscountAmount sendiri yang MEMBAYANGI field Booking (sqlx mengisi yang
// terluar, json pun menulis yang terluar). Tanpa sinkron, Booking.GrandTotal &
// DiscountAmount = 0 saat normalisasi → grand total dihitung ulang dari subtotal
// tanpa potongan & balance_due palsu (mis. booking tebus hadiah total 0 tampil
// "Menunggu pelunasan" dgn sisa = nilai potongan). Sinkron dua arah.
func normalizeDetailFinancials(b *BookingDetail) {
	if b == nil {
		return
	}
	b.Booking.GrandTotal = b.GrandTotal
	b.Booking.DiscountAmount = b.DiscountAmount
	normalizeBookingFinancials(&b.Booking, b.TotalResource, b.TotalFnb)
	b.GrandTotal = b.Booking.GrandTotal
	b.DiscountAmount = b.Booking.DiscountAmount
}

var (
	idDays   = [...]string{"Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"}
	idMonths = [...]string{"Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"}
)

// formatEventTime: rentang waktu untuk teks riwayat, di zona tenant.
// Contoh "Sen, 8 Des 2026 19.00–21.00" (jam akhir saja bila hari sama).
func formatEventTime(start, end time.Time, loc *time.Location) string {
	s, e := start.In(loc), end.In(loc)
	out := fmt.Sprintf("%s, %d %s %d %02d.%02d", idDays[s.Weekday()], s.Day(), idMonths[s.Month()-1], s.Year(), s.Hour(), s.Minute())
	if end.IsZero() {
		return out
	}
	if e.Year() == s.Year() && e.YearDay() == s.YearDay() {
		return out + fmt.Sprintf("–%02d.%02d", e.Hour(), e.Minute())
	}
	return out + fmt.Sprintf(" – %d %s %02d.%02d", e.Day(), idMonths[e.Month()-1], e.Hour(), e.Minute())
}

// UpdateCustomerNote menyimpan pesan customer + jejak riwayat (pelaku customer).
func (r *Repository) UpdateCustomerNote(ctx context.Context, id, tenantID uuid.UUID, note *string, customerName string) error {
	var customerID uuid.UUID
	if err := r.db.GetContext(ctx, &customerID, `
		UPDATE bookings SET customer_note = $3 WHERE id = $1 AND tenant_id = $2 RETURNING customer_id`,
		id, tenantID, note); err != nil {
		return err
	}
	desc := "Pelanggan menghapus pesan untuk bisnis."
	if note != nil {
		desc = "Pesan baru: " + *note
	}
	_ = r.CreateBookingEvent(ctx, r.db, BookingEventInput{
		BookingID:   id,
		TenantID:    tenantID,
		CustomerID:  &customerID,
		ActorType:   "customer",
		ActorName:   customerName,
		EventType:   "booking.customer_note_updated",
		Title:       "Pesan pelanggan diperbarui",
		Description: desc,
	})
	r.InvalidateBookingCacheByID(ctx, id)
	return nil
}

// TenantWhatsapp: nomor WA bisnis tenant (” bila belum diisi).
func (r *Repository) TenantWhatsapp(ctx context.Context, tenantID uuid.UUID) string {
	var wa string
	_ = r.db.GetContext(ctx, &wa, `SELECT COALESCE(whatsapp_number, '') FROM tenants WHERE id = $1`, tenantID)
	return strings.TrimSpace(wa)
}

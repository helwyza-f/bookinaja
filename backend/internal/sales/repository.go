package sales

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/helwiza/backend/internal/platform/bpay"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"

	"github.com/helwiza/backend/internal/platform/access"
	"github.com/helwiza/backend/internal/platform/audit"
	"github.com/helwiza/backend/internal/platform/cashdrawer"
	"github.com/helwiza/backend/internal/pricing"
)

// StockHook = kait inventory (opsional) untuk potong/kembali stok saat order
// lunas/batal. Diimplement oleh inventory.Repository; nil = modul tak terpasang.
type StockHook interface {
	ApplySaleTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID, actorID *uuid.UUID) error
	ReturnSaleTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID, actorID *uuid.UUID) error
	CheckAvailable(ctx context.Context, tenantID, fnbItemID uuid.UUID, qty float64) error
}

// LoyaltyHook = kait CRM/loyalty (opsional) untuk accrue statistik pelanggan
// (kunjungan/belanja/tier) saat order lunas & reverse saat dibatalkan/dihapus.
// Diimplement oleh customer.Repository; nil = tak terpasang → no-op. Idempoten
// via penanda sales_orders.loyalty_applied_at (lihat migrasi 000129).
type LoyaltyHook interface {
	ApplyOrderSaleTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error
	ReturnOrderSaleTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error
}

// MembershipHook = kait kartu stempel/membership (opsional, Fase 2). Menambah
// progress stempel saat order lunas & membalik saat dibatalkan. Diimplement oleh
// membership.Repository; nil = tak terpasang → no-op. Idempoten via ledger unik.
type MembershipHook interface {
	EarnOrderTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error
	ReverseOrderTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error
	// Reward redeem (Fase 2 redeem-at-checkout).
	RedeemOrderTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error
	ReserveRewardTx(ctx context.Context, tx *sqlx.Tx, membershipID, orderID uuid.UUID) error
	ReleaseRewardTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error
	PrepareRewardForOrder(ctx context.Context, tenantID, customerID uuid.UUID, effectiveSubtotal int64) (int64, uuid.UUID, error)
}

// PointsRedeemHook = kait tukar poin loyalti → diskon di order POS (Fase 1b).
// Diimplement oleh loyalty.Repository; nil = tak terpasang → no-op. PreparePoints
// menghitung poin & diskon (reserve hanya disimpan sebagai kuantitas di order);
// RedeemPointsTx menulis ledger negatif saat lunas; ReleasePointsTx mengembalikan
// poin saat order dibatalkan/dihapus setelah lunas.
type PointsRedeemHook interface {
	PreparePointsRedeem(ctx context.Context, tenantID, customerID uuid.UUID, effectiveSubtotal, requestedPoints int64) (pointsUsed, rpDiscount int64, err error)
	RedeemPointsTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error
	ReleasePointsTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error
}

// ErrInsufficientStock diekspor ulang agar service bisa mengenali error pre-check
// tanpa import langsung ke paket inventory.
var ErrInsufficientStock = errors.New("stok tidak mencukupi")

// CheckStock memvalidasi ketersediaan stok (no-op bila hook tak terpasang).
// Menormalkan error inventory menjadi sales.ErrInsufficientStock.
func (r *Repository) CheckStock(ctx context.Context, tenantID, fnbItemID uuid.UUID, qty float64) error {
	if r.stock == nil {
		return nil
	}
	if err := r.stock.CheckAvailable(ctx, tenantID, fnbItemID, qty); err != nil {
		return ErrInsufficientStock
	}
	return nil
}

type Repository struct {
	db         *sqlx.DB
	stock      StockHook
	loyalty    LoyaltyHook
	membership MembershipHook
	points     PointsRedeemHook
	pricing    *pricing.Engine // aturan harga fleksibel (di-set di NewService)
}

// SetStockHook memasang kait inventory (dipanggil dari wiring main bila modul ada).
func (r *Repository) SetStockHook(h StockHook) { r.stock = h }

// SetLoyaltyHook memasang kait CRM/loyalty (dipanggil dari wiring main).
func (r *Repository) SetLoyaltyHook(h LoyaltyHook) { r.loyalty = h }

// SetMembershipHook memasang kait membership/kartu stempel (Fase 2).
func (r *Repository) SetMembershipHook(h MembershipHook) { r.membership = h }

// SetPointsRedeemHook memasang kait tukar poin loyalti di kasir (Fase 1b).
func (r *Repository) SetPointsRedeemHook(h PointsRedeemHook) { r.points = h }

// applyLoyaltyTx menjalankan accrual CRM + membership best-effort di dalam tx
// settle (no-op bila hook tak terpasang). Idempoten & aman: kegagalan accrual
// TIDAK boleh menggagalkan pembayaran (money-path).
func (r *Repository) applyLoyaltyTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	// Finalisasi redemption promo: reserved→redeemed saat order lunas. Sebelum
	// ini redemption berstatus 'reserved' (di-apply ke bon terbuka) sehingga
	// TAK memakan kuota; baru menghitung kuota setelah benar-benar dibayar.
	if _, err := tx.ExecContext(ctx, `
		UPDATE tenant_promo_redemptions SET status = 'redeemed'
		WHERE sales_order_id = $1 AND status = 'reserved'`, orderID); err != nil {
		return err
	}
	if r.loyalty != nil {
		if err := r.loyalty.ApplyOrderSaleTx(ctx, tx, orderID); err != nil {
			return err
		}
	}
	if r.points != nil {
		// Tebus poin yang di-reserve → ledger negatif. Dilakukan sebelum earn agar
		// jejak mutasi berurutan; nilai earn tetap dihitung dari grand_total yang
		// sudah net diskon poin (tak ada double-dip).
		if err := r.points.RedeemPointsTx(ctx, tx, orderID); err != nil {
			return err
		}
	}
	if r.membership != nil {
		// Tebus reward yang di-reserve (reserved→redeemed) lebih dulu, lalu earn
		// stempel/poin. EarnOrderTx sendiri melewati order yang dibayar reward.
		if err := r.membership.RedeemOrderTx(ctx, tx, orderID); err != nil {
			return err
		}
		if err := r.membership.EarnOrderTx(ctx, tx, orderID); err != nil {
			return err
		}
	}
	return nil
}

// AccrueOrderRewards = entrypoint publik accrual loyalti order POS (earn kartu +
// tukar poin + tebus reward + finalisasi promo). Idempoten (hook dalam dedupe via
// ledger/penanda) & self-gating: hanya berefek bila order sudah LUNAS. Dirancang
// untuk dipanggil dari JALUR PEMBAYARAN mana pun yang melunasi order di luar tx
// settle internal - khususnya gateway (midtrans/xendit) yang settle via SQL
// sendiri tanpa lewat applyLoyaltyTx. Aman dipanggil berulang/terlalu sering.
func (r *Repository) AccrueOrderRewards(ctx context.Context, orderID uuid.UUID) {
	var settled bool
	if err := r.db.GetContext(ctx, &settled, `
		SELECT COALESCE(payment_status,'') IN ('paid','settled') FROM sales_orders WHERE id = $1`, orderID); err != nil || !settled {
		return
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	if err := r.applyLoyaltyTx(ctx, tx, orderID); err != nil {
		return
	}
	_ = tx.Commit()
}

// LogAudit menulis entri log aktivitas terpusat (best-effort).
func (r *Repository) LogAudit(ctx context.Context, tenantID uuid.UUID, actorUserID *uuid.UUID, action, resourceType string, resourceID *uuid.UUID, metadata map[string]any) {
	audit.Log(ctx, r.db, tenantID, actorUserID, action, resourceType, resourceID, metadata)
}

func NewRepository(db *sqlx.DB) *Repository {
	return &Repository{db: db}
}

func (r *Repository) CreateOrder(ctx context.Context, order Order) (*Order, error) {
	if strings.TrimSpace(order.Channel) == "" {
		order.Channel = "kasir"
	}
	// Snapshot dilakukan sebelum item ditambahkan. [] membekukan kondisi tanpa
	// aturan, sehingga perubahan rule/plan sesudah bon dibuat tidak mengubah bon.
	rules, err := r.pricing.ActiveRules(ctx, order.TenantID)
	if err != nil {
		return nil, fmt.Errorf("memuat aturan harga saat membuat order: %w", err)
	}
	rawRules, err := json.Marshal(rules)
	if err != nil {
		return nil, fmt.Errorf("snapshot aturan harga: %w", err)
	}
	order.PricingRuleConfigSnapshot = pricing.JSONB(rawRules)
	tz := r.resolveTenantLocation(ctx, order.TenantID).String()
	order.PricingRuleTimezone = &tz
	query := `
		INSERT INTO sales_orders (
			id, tenant_id, customer_id, resource_id, order_kind, access_token, order_number,
			status, subtotal, discount_amount, grand_total, paid_amount,
			pricing_rule_config_snapshot, pricing_rule_timezone,
			balance_due, payment_status, payment_method, notes,
			channel, table_id, table_label,
			created_by_user_id, completed_at, created_at, updated_at
		) VALUES (
			:id, :tenant_id, :customer_id, :resource_id, :order_kind, :access_token, :order_number,
			:status, :subtotal, :discount_amount, :grand_total, :paid_amount,
			:pricing_rule_config_snapshot, :pricing_rule_timezone,
			:balance_due, :payment_status, :payment_method, :notes,
			:channel, :table_id, :table_label,
			:created_by_user_id, :completed_at, :created_at, :updated_at
		)`
	_, err = r.db.NamedExecContext(ctx, query, order)
	return &order, err
}

// FnbItemSnapshot adalah data menu F&B yang dipakai kasir Menu standalone.
type FnbItemSnapshot struct {
	ID          uuid.UUID `db:"id"`
	Name        string    `db:"name"`
	Price       float64   `db:"price"`
	IsAvailable bool      `db:"is_available"`
}

// GetTenantFnbItem mengambil satu item menu milik tenant (untuk snapshot harga
// saat membuat order menu - harga dari server, bukan dari client).
func (r *Repository) GetTenantFnbItem(ctx context.Context, tenantID, itemID uuid.UUID) (*FnbItemSnapshot, error) {
	var item FnbItemSnapshot
	err := r.db.GetContext(ctx, &item, `
		SELECT id, name, price, is_available
		FROM fnb_items
		WHERE id = $1 AND tenant_id = $2 AND is_sellable = true
		LIMIT 1`, itemID, tenantID)
	if err != nil {
		return nil, err
	}
	return &item, nil
}

// TenantTransactionsAllowed melaporkan apakah tenant boleh membuat transaksi baru
// (langganan belum kena ops-lock fase 15+). Dipakai untuk menyetarakan self-order
// customer dgn guard staff, karena request customer membawa tenant di body (bukan
// context) sehingga middleware RequireTransactionsAllowed tak bisa dipakai.
func (r *Repository) TenantTransactionsAllowed(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	var snap struct {
		Status    string     `db:"subscription_status"`
		PeriodEnd *time.Time `db:"subscription_current_period_end"`
	}
	err := r.db.GetContext(ctx, &snap,
		`SELECT subscription_status, subscription_current_period_end FROM tenants WHERE id = $1 LIMIT 1`, tenantID)
	if err != nil {
		return false, err
	}
	return access.TransactionsAllowed(snap.Status, snap.PeriodEnd), nil
}

// CountOpenCustomerMenuOrders menghitung order menu (dine-in/takeaway) milik satu
// customer di tenant yang masih "open" (belum dibayar/ditutup). Dipakai untuk rem
// anti-spam self-order publik agar POS lane tak dibanjiri.
func (r *Repository) CountOpenCustomerMenuOrders(ctx context.Context, tenantID, customerID uuid.UUID) (int, error) {
	var n int
	err := r.db.GetContext(ctx, &n, `
		SELECT COUNT(*) FROM sales_orders
		WHERE tenant_id = $1 AND customer_id = $2
		  AND order_kind = 'menu' AND status = 'open'`, tenantID, customerID)
	return n, err
}

func (r *Repository) GetByID(ctx context.Context, tenantID, id uuid.UUID) (*Order, error) {
	var order Order
	err := r.db.GetContext(ctx, &order, `
		SELECT
			so.*,
			COALESCE(r.name, '') AS resource_name,
			COALESCE((SELECT ctn.name FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = so.tenant_id), c.name, '')  AS customer_name,
			COALESCE(c.phone, '') AS customer_phone,
			COALESCE(NULLIF(pm.display_name, ''), so.payment_method) AS payment_method_label,
			COALESCE((SELECT u.name FROM users u WHERE u.id = so.created_by_user_id), '') AS created_by_name
		FROM sales_orders so
		LEFT JOIN resources r ON r.id = so.resource_id
		LEFT JOIN customers c ON c.id = so.customer_id
		LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = so.tenant_id AND pm.code = so.payment_method
		WHERE so.id = $1 AND so.tenant_id = $2
		LIMIT 1`, id, tenantID)
	if err != nil {
		return nil, err
	}

	items, err := r.ListItemsByOrder(ctx, id)
	if err == nil {
		order.Items = items
	}

	return &order, nil
}

func (r *Repository) GetByCustomer(ctx context.Context, tenantID, customerID, id uuid.UUID) (*Order, error) {
	var order Order
	err := r.db.GetContext(ctx, &order, `
		SELECT
			so.*,
			COALESCE(r.name, '') AS resource_name,
			COALESCE(NULLIF(pm.display_name, ''), so.payment_method) AS payment_method_label
		FROM sales_orders so
		LEFT JOIN resources r ON r.id = so.resource_id
		LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = so.tenant_id AND pm.code = so.payment_method
		WHERE so.id = $1
		  AND so.tenant_id = $2
		  AND so.customer_id = $3
		LIMIT 1`, id, tenantID, customerID)
	if err != nil {
		return nil, err
	}

	items, err := r.ListItemsByOrder(ctx, id)
	if err == nil {
		order.Items = items
	}

	return &order, nil
}

func (r *Repository) GetByCustomerGlobal(ctx context.Context, customerID, id uuid.UUID) (*Order, error) {
	var order Order
	err := r.db.GetContext(ctx, &order, `
		SELECT
			so.*,
			COALESCE(r.name, '') AS resource_name,
			COALESCE(NULLIF(pm.display_name, ''), so.payment_method) AS payment_method_label
		FROM sales_orders so
		LEFT JOIN resources r ON r.id = so.resource_id
		LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = so.tenant_id AND pm.code = so.payment_method
		WHERE so.id = $1
		  AND so.customer_id = $2
		LIMIT 1`, id, customerID)
	if err != nil {
		return nil, err
	}

	items, err := r.ListItemsByOrder(ctx, id)
	if err == nil {
		order.Items = items
	}

	return &order, nil
}

func (r *Repository) GetByToken(ctx context.Context, accessToken uuid.UUID) (*Order, error) {
	var order Order
	err := r.db.GetContext(ctx, &order, `
		SELECT
			so.*,
			COALESCE(r.name, '') AS resource_name
		FROM sales_orders so
		LEFT JOIN resources r ON r.id = so.resource_id
		WHERE so.access_token = $1
		LIMIT 1`, accessToken)
	if err != nil {
		return nil, err
	}

	items, err := r.ListItemsByOrder(ctx, order.ID)
	if err == nil {
		order.Items = items
	}

	return &order, nil
}

func (r *Repository) GetTenantSlug(ctx context.Context, tenantID uuid.UUID) (string, error) {
	var slug string
	err := r.db.GetContext(ctx, &slug, `SELECT slug FROM tenants WHERE id = $1 LIMIT 1`, tenantID)
	return slug, err
}

func (r *Repository) HydrateOrderPayments(ctx context.Context, order *Order, methods []OrderPaymentMethod) error {
	if bpay.ReadyFor(ctx, r.db, order.TenantID, bpay.ChannelOnline) {
		methods = append([]OrderPaymentMethod{{
			Code: bpay.Method, DisplayName: bpay.MethodDisplayName, Category: "gateway",
			VerificationType: "auto", Channel: "online", Provider: "midtrans",
			Instructions: bpay.MethodInstructions, IsActive: true, SortOrder: -1,
		}}, methods...)
	}
	order.PaymentMethods = methods
	if order.PaymentMethods == nil {
		order.PaymentMethods = []OrderPaymentMethod{}
	}
	attempts, err := r.ListPaymentAttempts(ctx, order.ID, order.TenantID)
	if err != nil {
		return err
	}
	order.PaymentAttempts = attempts
	if hasAwaitingManualReview(attempts) {
		order.PaymentStatus = "awaiting_verification"
		if strings.TrimSpace(order.Status) == "open" {
			order.Status = "pending_payment"
		}
	}
	events, err := r.ListEventsByOrder(ctx, order.ID)
	if err != nil {
		return err
	}
	order.Events = events
	if order.Events == nil {
		order.Events = []OrderEvent{}
	}
	return nil
}

// CreateEvent mencatat satu entri timeline (best-effort dari sisi service).
func (r *Repository) CreateEvent(ctx context.Context, e OrderEvent) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO sales_order_events
			(id, sales_order_id, tenant_id, event_type, description, amount, method_code, actor_type, actor_user_id, actor_name, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
		e.ID, e.SalesOrderID, e.TenantID, e.EventType, e.Description, e.Amount, e.MethodCode,
		e.ActorType, e.ActorUserID, e.ActorName, e.CreatedAt)
	return err
}

// ListEventsByOrder mengambil timeline sebuah order urut waktu (lama → baru).
func (r *Repository) ListEventsByOrder(ctx context.Context, orderID uuid.UUID) ([]OrderEvent, error) {
	var out []OrderEvent
	err := r.db.SelectContext(ctx, &out, `
		SELECT id, sales_order_id, tenant_id, event_type, description, amount, method_code,
			actor_type, actor_user_id, actor_name, created_at
		FROM sales_order_events
		WHERE sales_order_id = $1
		ORDER BY created_at ASC`, orderID)
	return out, err
}

func (r *Repository) ListByTenant(ctx context.Context, tenantID uuid.UUID, limit int, status, search string, kinds []string) ([]Order, error) {
	if limit <= 0 {
		limit = 20
	}
	if limit > 100 {
		limit = 100
	}

	query := `
		SELECT
			so.*,
			COALESCE(r.name, '') AS resource_name
		FROM sales_orders so
		LEFT JOIN resources r ON r.id = so.resource_id
		WHERE so.tenant_id = $1 AND so.deleted_at IS NULL`
	args := []any{tenantID}
	argIndex := 2

	if len(kinds) > 0 {
		query += fmt.Sprintf(" AND so.order_kind = ANY($%d)", argIndex)
		args = append(args, pq.Array(kinds))
		argIndex++
	}

	if status = strings.TrimSpace(status); status != "" && strings.ToLower(status) != "all" {
		query += fmt.Sprintf(" AND LOWER(so.status) = LOWER($%d)", argIndex)
		args = append(args, status)
		argIndex++
	}

	if search = strings.TrimSpace(search); search != "" {
		query += fmt.Sprintf(`
			AND (
				so.order_number ILIKE $%[1]d OR
				r.name ILIKE $%[1]d OR
				COALESCE(so.notes, '') ILIKE $%[1]d
			)`, argIndex)
		args = append(args, "%"+search+"%")
		argIndex++
	}

	query += fmt.Sprintf(" ORDER BY so.created_at DESC LIMIT $%d", argIndex)
	args = append(args, limit)

	var items []Order
	if err := r.db.SelectContext(ctx, &items, query, args...); err != nil {
		return nil, err
	}
	return items, nil
}

// HistoryPage = satu halaman Riwayat kasir + ringkasan seluruh rentang
// (bukan cuma halaman yang dimuat) - supaya jumlah & total di layar benar.
type HistoryPage struct {
	Items       []Order `json:"items"`
	Total       int     `json:"total"`
	TotalAmount float64 `json:"total_amount"`
}

// ListHistory = transaksi final (bukan "open") per rentang waktu tenant.
// rng: today (sejak tengah malam zona tenant) | week (7×24 jam) | month (30×24 jam) | all.
func (r *Repository) ListHistory(ctx context.Context, tenantID uuid.UUID, kinds []string, rng, search string, limit, offset int) (HistoryPage, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	where := ` FROM sales_orders so
		LEFT JOIN resources r ON r.id = so.resource_id
		LEFT JOIN customers c ON c.id = so.customer_id
		WHERE so.tenant_id = $1 AND so.deleted_at IS NULL AND LOWER(so.status) <> 'open'`
	args := []any{tenantID}
	if len(kinds) > 0 {
		args = append(args, pq.Array(kinds))
		where += fmt.Sprintf(" AND so.order_kind = ANY($%d)", len(args))
	}
	now := time.Now()
	var from time.Time
	switch rng {
	case "today":
		t := now.In(r.resolveTenantLocation(ctx, tenantID))
		from = time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, t.Location())
	case "week":
		from = now.Add(-7 * 24 * time.Hour)
	case "month":
		from = now.Add(-30 * 24 * time.Hour)
	}
	if !from.IsZero() {
		args = append(args, from)
		where += fmt.Sprintf(" AND so.created_at >= $%d", len(args))
	}
	if q := strings.TrimSpace(search); q != "" {
		args = append(args, "%"+q+"%")
		where += fmt.Sprintf(` AND (
			so.order_number ILIKE $%[1]d OR
			COALESCE(c.name, '') ILIKE $%[1]d OR
			COALESCE(c.phone, '') ILIKE $%[1]d OR
			EXISTS (SELECT 1 FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = so.tenant_id AND ctn.name ILIKE $%[1]d) OR
			so.table_label ILIKE $%[1]d OR
			COALESCE(r.name, '') ILIKE $%[1]d)`, len(args))
	}

	page := HistoryPage{Items: []Order{}}
	var sum struct {
		N   int     `db:"n"`
		Amt float64 `db:"amt"`
	}
	if err := r.db.GetContext(ctx, &sum, `SELECT COUNT(*) AS n, COALESCE(SUM(so.grand_total) FILTER (WHERE so.status <> 'cancelled'), 0)::float8 AS amt`+where, args...); err != nil {
		return page, err
	}
	page.Total, page.TotalAmount = sum.N, sum.Amt
	args = append(args, limit, offset)
	q := `SELECT so.*, COALESCE(r.name, '') AS resource_name,
		COALESCE((SELECT ctn.name FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = so.tenant_id), c.name, '') AS customer_name,
		COALESCE(c.phone, '') AS customer_phone` + where +
		fmt.Sprintf(" ORDER BY so.created_at DESC, so.id DESC LIMIT $%d OFFSET $%d", len(args)-1, len(args))
	if err := r.db.SelectContext(ctx, &page.Items, q, args...); err != nil {
		return page, err
	}
	return page, nil
}

func (r *Repository) ListOpenByTenant(ctx context.Context, tenantID uuid.UUID, limit int) ([]Order, error) {
	if limit <= 0 {
		limit = 20
	}
	if limit > 100 {
		limit = 100
	}

	var items []Order
	err := r.db.SelectContext(ctx, &items, `
		SELECT
			so.*,
			COALESCE(r.name, '') AS resource_name
		FROM sales_orders so
		LEFT JOIN resources r ON r.id = so.resource_id
		WHERE so.tenant_id = $1
		  AND so.deleted_at IS NULL
		  AND so.status IN ('open', 'pending_payment', 'paid')
		ORDER BY so.updated_at DESC, so.created_at DESC
		LIMIT $2`, tenantID, limit)
	return items, err
}

func (r *Repository) ListItemsByOrder(ctx context.Context, orderID uuid.UUID) ([]OrderItem, error) {
	var items []OrderItem
	err := r.db.SelectContext(ctx, &items, `
		SELECT *
		FROM sales_order_items
		WHERE sales_order_id = $1
		ORDER BY created_at ASC`, orderID)
	if err != nil {
		return nil, err
	}

	emptyJSON := json.RawMessage("{}")
	for i := range items {
		if items[i].Metadata == nil {
			items[i].Metadata = &emptyJSON
		}
	}

	return items, nil
}

func (r *Repository) CreateItem(ctx context.Context, orderID uuid.UUID, item OrderItem) (*OrderItem, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	query := `
		INSERT INTO sales_order_items (
			id, sales_order_id, resource_item_id, fnb_item_id, item_name, item_type,
			quantity, unit_price, subtotal, metadata, created_at, updated_at
		) VALUES (
			:id, :sales_order_id, :resource_item_id, :fnb_item_id, :item_name, :item_type,
			:quantity, :unit_price, :subtotal, :metadata, :created_at, :updated_at
		)`
	if _, err := tx.NamedExecContext(ctx, query, item); err != nil {
		return nil, err
	}

	if err := r.recalculateOrderTotalsTx(ctx, tx, orderID); err != nil {
		return nil, err
	}

	return &item, tx.Commit()
}

func (r *Repository) UpdateItem(ctx context.Context, tenantID, orderID, itemID uuid.UUID, item OrderItem) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	query := `
		UPDATE sales_order_items
		SET
			resource_item_id = :resource_item_id,
			item_name = :item_name,
			item_type = :item_type,
			quantity = :quantity,
			unit_price = :unit_price,
			subtotal = :subtotal,
			metadata = :metadata,
			updated_at = :updated_at
		WHERE id = :id
		  AND sales_order_id = :sales_order_id
		  AND EXISTS (
			  SELECT 1 FROM sales_orders so
			  WHERE so.id = :sales_order_id AND so.tenant_id = :tenant_id
		  )`
	params := map[string]any{
		"id":               itemID,
		"sales_order_id":   orderID,
		"tenant_id":        tenantID,
		"resource_item_id": item.ResourceItemID,
		"item_name":        item.ItemName,
		"item_type":        item.ItemType,
		"quantity":         item.Quantity,
		"unit_price":       item.UnitPrice,
		"subtotal":         item.Subtotal,
		"metadata":         item.Metadata,
		"updated_at":       item.UpdatedAt,
	}
	if _, err := tx.NamedExecContext(ctx, query, params); err != nil {
		return err
	}

	if err := r.recalculateOrderTotalsTx(ctx, tx, orderID); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *Repository) DeleteItem(ctx context.Context, tenantID, orderID, itemID uuid.UUID) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx, `
		DELETE FROM sales_order_items
		WHERE id = $1
		  AND sales_order_id = $2
		  AND EXISTS (
			  SELECT 1 FROM sales_orders so
			  WHERE so.id = $2 AND so.tenant_id = $3
		  )`, itemID, orderID, tenantID); err != nil {
		return err
	}

	if err := r.recalculateOrderTotalsTx(ctx, tx, orderID); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *Repository) UpdateCheckout(ctx context.Context, tenantID, orderID uuid.UUID, paymentMethod, notes string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE sales_orders
		SET
			status = CASE
				WHEN COALESCE(paid_amount, 0) >= COALESCE(grand_total, 0) AND COALESCE(grand_total, 0) > 0 THEN 'paid'
				ELSE 'pending_payment'
			END,
			payment_status = CASE
				WHEN COALESCE(paid_amount, 0) >= COALESCE(grand_total, 0) AND COALESCE(grand_total, 0) > 0 THEN 'settled'
				WHEN COALESCE(paid_amount, 0) > 0 THEN 'partial_paid'
				ELSE 'pending'
			END,
			payment_method = $3,
			notes = $4,
			updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2`, orderID, tenantID, paymentMethod, notes)
	return err
}

// completesOnSettleSQL bernilai true bila pelunasan boleh langsung menutup bon:
// order menu yang BUKAN self-order yang masih disiapkan. Self-order
// (dine-in/takeaway) baru "completed" saat Lunas DAN Siap - bila dibayar sebelum
// dapur menandai 'ready', order berhenti di 'paid' (bon terbuka) dan penutupan
// menyusul lewat SetFulfillmentStatus saat status penyiapan mencapai 'ready'.
const completesOnSettleSQL = `order_kind = 'menu' AND (channel NOT IN ('dinein', 'takeaway') OR fulfillment_status = 'ready')`

func (r *Repository) SettleCash(ctx context.Context, tenantID, orderID uuid.UUID, paymentMethod, notes string, keepOpen bool) error {
	// Walk-in tunai (F&B menu & direct-sale) tidak punya tahap pelunasan
	// berikutnya: bayar = selesai. Langsung tutup ke 'completed' dalam satu
	// transaksi agar tidak menggantung di 'paid' (lihat POS action feed).
	// Order booking/public tetap berhenti di 'paid' - penutupannya lewat Close.
	//
	// keepOpen=true (prabayar bon berjalan): catat pelunasan tapi jangan tutup -
	// status dibiarkan apa adanya (open/pending_payment) agar item masih bisa
	// ditambah; penutupan menyusul lewat Close setelah tagihan akhir lunas.
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders
		SET
			status = CASE
				WHEN $5 THEN status
				WHEN `+completesOnSettleSQL+` THEN 'completed'
				ELSE 'paid' END,
			completed_at = CASE
				WHEN $5 THEN completed_at
				WHEN `+completesOnSettleSQL+` THEN COALESCE(completed_at, NOW())
				ELSE completed_at END,
			payment_status = 'settled',
			payment_method = $3,
			notes = $4,
			paid_amount = grand_total,
			balance_due = 0,
			updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2`, orderID, tenantID, paymentMethod, notes, keepOpen); err != nil {
		return err
	}
	// Pembayaran diterima (settled) → potong stok item terlacak (idempoten).
	if r.stock != nil {
		if err := r.stock.ApplySaleTx(ctx, tx, orderID, nil); err != nil {
			return err
		}
	}
	// Accrue CRM/loyalty pelanggan (kunjungan/belanja/tier) - idempoten, best-effort.
	if err := r.applyLoyaltyTx(ctx, tx, orderID); err != nil {
		return err
	}
	return tx.Commit()
}

// Cancel membatalkan order yang belum terbayar (open/pending_payment) - mis.
// pembayaran manual ditolak atau kasir membatalkan. Tidak menyentuh order yang
// sudah paid/completed (uang sudah masuk).
func (r *Repository) Cancel(ctx context.Context, tenantID, orderID uuid.UUID) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `
		UPDATE sales_orders
		SET
			status = 'cancelled',
			payment_status = 'unpaid',
			updated_at = NOW()
		WHERE id = $1
		  AND tenant_id = $2
		  AND status IN ('open', 'pending_payment')`, orderID, tenantID)
	if err != nil {
		return err
	}
	// Order dibatalkan → lepas redemption promo (yang masih 'reserved') agar tak
	// memakan kuota. Hanya saat UPDATE benar-benar membatalkan baris.
	if n, _ := res.RowsAffected(); n > 0 {
		if _, err := tx.ExecContext(ctx, `
			DELETE FROM tenant_promo_redemptions WHERE sales_order_id = $1`, orderID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// SoftDelete menandai order terhapus (deleted_at) - TERSARING dari semua laporan
// & daftar, tapi baris tetap ada (rekap kas konsisten, bisa dipulihkan, audit).
// Berlaku untuk status apa pun (termasuk selesai/paid), berbeda dari Cancel yang
// hanya untuk order belum terbayar.
func (r *Repository) SoftDelete(ctx context.Context, tenantID, orderID uuid.UUID, reason, deletedBy string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `
		UPDATE sales_orders
		SET deleted_at = NOW(), deleted_by = $3, deleted_reason = $4, updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL`, orderID, tenantID, deletedBy, reason)
	if err != nil {
		return err
	}
	// Kembalikan stok yang sudah terpotong (bila order pernah settled) - idempoten,
	// hanya item yang benar-benar terpotong yang dikembalikan.
	if n, _ := res.RowsAffected(); n > 0 {
		if r.stock != nil {
			if err := r.stock.ReturnSaleTx(ctx, tx, orderID, nil); err != nil {
				return err
			}
		}
		// Reverse accrual CRM/loyalty bila order pernah accrue (idempoten).
		if r.loyalty != nil {
			if err := r.loyalty.ReturnOrderSaleTx(ctx, tx, orderID); err != nil {
				return err
			}
		}
		// Balik progress stempel & kembalikan reward credit bila order pakai reward.
		if r.membership != nil {
			if err := r.membership.ReleaseRewardTx(ctx, tx, orderID); err != nil {
				return err
			}
			if err := r.membership.ReverseOrderTx(ctx, tx, orderID); err != nil {
				return err
			}
		}
		// Kembalikan poin yang sudah ditebus bila order dihapus setelah lunas.
		if r.points != nil {
			if err := r.points.ReleasePointsTx(ctx, tx, orderID); err != nil {
				return err
			}
		}
		// Lepas redemption promo (reserved/redeemed) → order terhapus tak boleh
		// memakan kuota promo. Konsisten dgn reverse stok & stempel di atas.
		if _, err := tx.ExecContext(ctx, `
			DELETE FROM tenant_promo_redemptions WHERE sales_order_id = $1`, orderID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// UpdateFulfillmentStatus menyetel progres penyiapan self-order. Guard status &
// kanal sudah divalidasi di service.
func (r *Repository) UpdateFulfillmentStatus(ctx context.Context, tenantID, orderID uuid.UUID, status string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE sales_orders
		SET fulfillment_status = $3, updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2`, orderID, tenantID, status)
	return err
}

// GetSelfOrderPaymentTiming mengembalikan konfig alur bayar self-order tenant
// ('pay_first' default | 'pay_later').
func (r *Repository) GetSelfOrderPaymentTiming(ctx context.Context, tenantID uuid.UUID) (string, error) {
	var timing string
	err := r.db.GetContext(ctx, &timing, `
		SELECT COALESCE(NULLIF(BTRIM(self_order_payment_timing), ''), 'pay_first')
		FROM tenants WHERE id = $1`, tenantID)
	if err != nil {
		return "pay_first", err
	}
	return timing, nil
}

func (r *Repository) Close(ctx context.Context, tenantID, orderID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE sales_orders
		SET
			status = 'completed',
			completed_at = COALESCE(completed_at, NOW()),
			updated_at = NOW()
		WHERE id = $1
		  AND tenant_id = $2
		  AND COALESCE(balance_due, 0) <= 0`, orderID, tenantID)
	return err
}

func (r *Repository) GetResourceItemSnapshot(ctx context.Context, tenantID uuid.UUID, itemID uuid.UUID) (*OrderItem, error) {
	var row struct {
		ResourceItemID uuid.UUID        `db:"id"`
		ItemName       string           `db:"name"`
		ItemType       string           `db:"item_type"`
		UnitPrice      float64          `db:"price"`
		Metadata       *json.RawMessage `db:"metadata"`
	}
	err := r.db.GetContext(ctx, &row, `
		SELECT ri.id, ri.name, ri.item_type, ri.price, ri.metadata
		FROM resource_items ri
		JOIN resources r ON r.id = ri.resource_id
		WHERE ri.id = $1
		  AND r.tenant_id = $2
		LIMIT 1`, itemID, tenantID)
	if err != nil {
		return nil, err
	}

	emptyJSON := json.RawMessage("{}")
	if row.Metadata == nil {
		row.Metadata = &emptyJSON
	}

	return &OrderItem{
		ResourceItemID: &row.ResourceItemID,
		ItemName:       row.ItemName,
		ItemType:       row.ItemType,
		UnitPrice:      row.UnitPrice,
		Metadata:       row.Metadata,
	}, nil
}

func (r *Repository) CreatePaymentAttempt(ctx context.Context, item paymentAttemptRecord) error {
	return r.CreatePaymentAttemptTx(ctx, r.db, item)
}

func (r *Repository) CreatePaymentAttemptTx(ctx context.Context, exec sqlx.ExtContext, item paymentAttemptRecord) error {
	_, err := exec.ExecContext(ctx, `
		INSERT INTO sales_order_payment_attempts (
			id, sales_order_id, tenant_id, customer_id, method_code, method_label, category, verification_type, payment_scope,
			amount, status, reference_code, gateway_order_id, gateway_transaction_id, payer_note, admin_note, proof_url,
			metadata, submitted_at, verified_at, rejected_at, expires_at, created_at, updated_at
		) VALUES (
			$1,$2,$3,$4,$5,$6,$7,$8,$9,
			$10,$11,$12,$13,$14,$15,$16,$17,
			$18,$19,$20,$21,$22,$23,$24
		)`,
		item.ID, item.SalesOrderID, item.TenantID, item.CustomerID, item.MethodCode, item.MethodLabel, item.Category, item.VerificationType, item.PaymentScope,
		item.Amount, item.Status, item.ReferenceCode, item.GatewayOrderID, item.GatewayTransactionID, item.PayerNote, item.AdminNote, item.ProofURL,
		item.Metadata, item.SubmittedAt, item.VerifiedAt, item.RejectedAt, item.ExpiresAt, item.CreatedAt, item.UpdatedAt,
	)
	return err
}

func (r *Repository) ListPaymentAttempts(ctx context.Context, orderID, tenantID uuid.UUID) ([]OrderPaymentAttempt, error) {
	var items []OrderPaymentAttempt
	query := `
		SELECT id, method_code, method_label, verification_type, verification_owner, settlement_status, payment_scope, amount, status, reference_code, payer_note, admin_note, proof_url, created_at, submitted_at, verified_at, rejected_at,
			NULLIF(metadata->>'reported_at', '')::timestamptz AS reported_at,
			COALESCE(metadata->>'report_proof_url', '') AS report_proof_url,
			COALESCE(metadata->>'report_note', '') AS report_note,
			COALESCE(NULLIF(metadata->>'pay_amount', '')::bigint, amount) AS pay_amount
		FROM sales_order_payment_attempts
		WHERE sales_order_id = $1`
	args := []any{orderID}
	if tenantID != uuid.Nil {
		query += ` AND tenant_id = $2`
		args = append(args, tenantID)
	}
	query += ` ORDER BY created_at DESC`
	err := r.db.SelectContext(ctx, &items, query, args...)
	return items, err
}

// ExpireStalePendingGatewayAttempts menandai attempt gateway (auto) yang masih
// pending tapi sudah lewat TTL sebagai 'expired' supaya riwayat tak menumpuk orphan.
func (r *Repository) ExpireStalePendingGatewayAttempts(ctx context.Context, orderID uuid.UUID, olderThan time.Duration) error {
	cutoff := time.Now().UTC().Add(-olderThan)
	_, err := r.db.ExecContext(ctx, `
		UPDATE sales_order_payment_attempts
		SET status = 'expired', updated_at = NOW()
		WHERE sales_order_id = $1
		  AND verification_type = 'auto'
		  AND status = 'pending'
		  AND created_at < $2`, orderID, cutoff)
	return err
}

// FindReusablePendingGatewayAttempt mengembalikan attempt gateway yang masih segar
// (scope+amount+method sama) supaya checkout ulang memakainya alih-alih membuat orphan baru.
func (r *Repository) FindReusablePendingGatewayAttempt(ctx context.Context, orderID uuid.UUID, scope, methodCode string, amount int64, freshWithin time.Duration) (*paymentAttemptRecord, error) {
	cutoff := time.Now().UTC().Add(-freshWithin)
	var item paymentAttemptRecord
	err := r.db.GetContext(ctx, &item, `
		SELECT *
		FROM sales_order_payment_attempts
		WHERE sales_order_id = $1
		  AND verification_type = 'auto'
		  AND status = 'pending'
		  AND payment_scope = $2
		  AND method_code = $3
		  AND amount = $4
		  AND created_at >= $5
		ORDER BY created_at DESC
		LIMIT 1`, orderID, scope, methodCode, amount, cutoff)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func (r *Repository) HasPendingManualPaymentAttempt(ctx context.Context, orderID uuid.UUID) (bool, error) {
	var total int
	err := r.db.GetContext(ctx, &total, `
		SELECT COUNT(*)
		FROM sales_order_payment_attempts
		WHERE sales_order_id = $1
		  AND verification_type = 'manual'
		  AND status IN ('submitted', 'awaiting_verification', 'awaiting_platform_verification')
		LIMIT 1`, orderID)
	return total > 0, err
}

func (r *Repository) GetPaymentAttempt(ctx context.Context, attemptID, tenantID uuid.UUID) (*paymentAttemptRecord, error) {
	var item paymentAttemptRecord
	err := r.db.GetContext(ctx, &item, `
		SELECT *
		FROM sales_order_payment_attempts
		WHERE id = $1 AND tenant_id = $2
		LIMIT 1`, attemptID, tenantID)
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func (r *Repository) GetPaymentAttemptForUpdate(ctx context.Context, tx *sqlx.Tx, attemptID, tenantID uuid.UUID) (*paymentAttemptRecord, error) {
	var item paymentAttemptRecord
	err := tx.GetContext(ctx, &item, `SELECT * FROM sales_order_payment_attempts
		WHERE id=$1 AND tenant_id=$2 LIMIT 1 FOR UPDATE`, attemptID, tenantID)
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func (r *Repository) GetOrderPaymentStateForUpdate(ctx context.Context, tx *sqlx.Tx, tenantID, orderID uuid.UUID) (*Order, error) {
	var item Order
	err := tx.GetContext(ctx, &item, `SELECT id,tenant_id,customer_id,order_kind,status,
		grand_total,paid_amount,balance_due,payment_status,payment_method,completed_at,created_at,updated_at
		FROM sales_orders WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL FOR UPDATE`, orderID, tenantID)
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func (r *Repository) MarkPaymentAttemptStatusTx(ctx context.Context, tx *sqlx.Tx, attemptID uuid.UUID, status string, transactionID, adminNote *string) error {
	_, err := tx.ExecContext(ctx, `UPDATE sales_order_payment_attempts SET status=$2::text,
		gateway_transaction_id=CASE WHEN $3::text IS NOT NULL THEN $3::text ELSE gateway_transaction_id END,
		admin_note=CASE WHEN $4::text IS NOT NULL THEN $4::text ELSE admin_note END,
		verified_at=CASE WHEN $2::text IN ('paid','verified','settled') THEN COALESCE(verified_at,NOW()) ELSE verified_at END,
		rejected_at=CASE WHEN $2::text='rejected' THEN COALESCE(rejected_at,NOW()) ELSE rejected_at END,
		updated_at=NOW() WHERE id=$1`, attemptID, status, transactionID, adminNote)
	return err
}

func (r *Repository) MarkPaymentAttemptPlatformReviewedTx(ctx context.Context, tx *sqlx.Tx, id uuid.UUID, actor, settlementStatus string) error {
	_, err := tx.ExecContext(ctx, `UPDATE sales_order_payment_attempts SET platform_verified_by=$2,
		platform_verified_at=NOW(),settlement_status=$3,updated_at=NOW() WHERE id=$1`, id, strings.TrimSpace(actor), settlementStatus)
	return err
}

func (r *Repository) RestoreOrderPaymentStatusTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID, paymentStatus string, paidAmount, balanceDue float64, status string) error {
	_, err := tx.ExecContext(ctx, `UPDATE sales_orders SET payment_status=$2,paid_amount=$3,
		balance_due=$4,status=$5,updated_at=NOW() WHERE id=$1`, orderID, paymentStatus, paidAmount, balanceDue, status)
	return err
}

func (r *Repository) ApplyManualSettlementPaymentTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID, methodCode string, keepOpen bool) error {
	if _, err := tx.ExecContext(ctx, `UPDATE sales_orders SET
		status=CASE WHEN $3 THEN status WHEN `+completesOnSettleSQL+` THEN 'completed' ELSE 'paid' END,
		completed_at=CASE WHEN $3 THEN completed_at WHEN `+completesOnSettleSQL+` THEN COALESCE(completed_at,NOW()) ELSE completed_at END,
		payment_status='settled',payment_method=$2,paid_amount=grand_total,balance_due=0,updated_at=NOW()
		WHERE id=$1`, orderID, methodCode, keepOpen); err != nil {
		return err
	}
	if r.stock != nil {
		if err := r.stock.ApplySaleTx(ctx, tx, orderID, nil); err != nil {
			return err
		}
	}
	return r.applyLoyaltyTx(ctx, tx, orderID)
}

func (r *Repository) GetPaymentAttemptByGatewayOrderID(ctx context.Context, gatewayOrderID string) (*paymentAttemptRecord, error) {
	var item paymentAttemptRecord
	err := r.db.GetContext(ctx, &item, `
		SELECT *
		FROM sales_order_payment_attempts
		WHERE gateway_order_id = $1
		ORDER BY created_at DESC
		LIMIT 1`, gatewayOrderID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func (r *Repository) MarkPaymentAttemptStatus(ctx context.Context, attemptID uuid.UUID, status string, transactionID, adminNote *string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE sales_order_payment_attempts
		SET status = $2::text,
			gateway_transaction_id = CASE WHEN $3::text IS NOT NULL THEN $3::text ELSE gateway_transaction_id END,
			admin_note = CASE WHEN $4::text IS NOT NULL THEN $4::text ELSE admin_note END,
			verified_at = CASE WHEN $2::text IN ('paid', 'verified', 'settled') THEN COALESCE(verified_at, NOW()) ELSE verified_at END,
			rejected_at = CASE WHEN $2::text = 'rejected' THEN COALESCE(rejected_at, NOW()) ELSE rejected_at END,
			updated_at = NOW()
		WHERE id = $1`, attemptID, status, transactionID, adminNote)
	return err
}

func (r *Repository) MarkPaymentAttemptPlatformReviewed(ctx context.Context, id uuid.UUID, actor, settlementStatus string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE sales_order_payment_attempts
		SET platform_verified_by=$2, platform_verified_at=NOW(), settlement_status=$3, updated_at=NOW()
		WHERE id=$1`, id, strings.TrimSpace(actor), settlementStatus)
	return err
}

// GetPendingManualAttempt mengambil attempt manual yang masih menunggu verifikasi
// (submitted/awaiting_verification) untuk sebuah order. nil bila tidak ada.
func (r *Repository) GetPendingManualAttempt(ctx context.Context, orderID uuid.UUID) (*paymentAttemptRecord, error) {
	var item paymentAttemptRecord
	err := r.db.GetContext(ctx, &item, `
		SELECT *
		FROM sales_order_payment_attempts
		WHERE sales_order_id = $1
		  AND verification_type = 'manual'
		  AND status IN ('submitted', 'awaiting_verification', 'awaiting_platform_verification')
		ORDER BY created_at DESC
		LIMIT 1`, orderID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &item, nil
}

// VoidPendingManualAttempts membatalkan (status 'cancelled') semua attempt manual
// yang masih menunggu verifikasi pada order - dipakai saat order sudah lunas lewat
// jalur lain (mis. tunai di kasir) agar attempt basi tak keliru diverifikasi &
// menghasilkan pembayaran dobel. excludeID (boleh uuid.Nil) melewati satu attempt
// (mis. attempt kasir sendiri yang sedang diproses).
func (r *Repository) VoidPendingManualAttempts(ctx context.Context, orderID, excludeID uuid.UUID, note string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE sales_order_payment_attempts
		SET status = 'cancelled',
			admin_note = CASE WHEN $3 <> '' THEN $3 ELSE admin_note END,
			updated_at = NOW()
		WHERE sales_order_id = $1
		  AND verification_type = 'manual'
		  AND status IN ('submitted', 'awaiting_verification', 'awaiting_platform_verification')
		  AND id <> $2`, orderID, excludeID, note)
	return err
}

func (r *Repository) MarkOrderAwaitingVerification(ctx context.Context, orderID uuid.UUID) error {
	return r.MarkOrderAwaitingVerificationTx(ctx, r.db, orderID)
}

func (r *Repository) MarkOrderAwaitingVerificationTx(ctx context.Context, exec sqlx.ExtContext, orderID uuid.UUID) error {
	_, err := exec.ExecContext(ctx, `
		UPDATE sales_orders
		SET payment_status = CASE
				WHEN COALESCE(paid_amount, 0) >= COALESCE(grand_total, 0) AND COALESCE(grand_total, 0) > 0 THEN 'settled'
				WHEN COALESCE(paid_amount, 0) > 0 THEN 'partial_paid'
				ELSE 'pending'
			END,
			status = CASE WHEN status = 'open' THEN 'pending_payment' ELSE status END,
			updated_at = NOW()
		WHERE id = $1`, orderID)
	return err
}

func (r *Repository) RestoreOrderPaymentStatus(ctx context.Context, orderID uuid.UUID, paymentStatus string, paidAmount, balanceDue float64, status string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE sales_orders
		SET payment_status = $2,
			paid_amount = $3,
			balance_due = $4,
			status = $5,
			updated_at = NOW()
		WHERE id = $1`, orderID, paymentStatus, paidAmount, balanceDue, status)
	return err
}

func (r *Repository) ApplyManualSettlementPayment(ctx context.Context, orderID uuid.UUID, methodCode string, keepOpen bool) error {
	// Sama seperti SettleCash: walk-in (menu/direct_sale) langsung 'completed'
	// agar tidak menggantung di 'paid'; booking/public tetap 'paid'.
	// keepOpen=true → catat pelunasan tapi biarkan bon terbuka (prabayar).
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders
		SET status = CASE
				WHEN $3 THEN status
				WHEN `+completesOnSettleSQL+` THEN 'completed'
				ELSE 'paid' END,
			completed_at = CASE
				WHEN $3 THEN completed_at
				WHEN `+completesOnSettleSQL+` THEN COALESCE(completed_at, NOW())
				ELSE completed_at END,
			payment_status = 'settled',
			payment_method = $2,
			paid_amount = grand_total,
			balance_due = 0,
			updated_at = NOW()
		WHERE id = $1`, orderID, methodCode, keepOpen); err != nil {
		return err
	}
	if r.stock != nil {
		if err := r.stock.ApplySaleTx(ctx, tx, orderID, nil); err != nil {
			return err
		}
	}
	if err := r.applyLoyaltyTx(ctx, tx, orderID); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *Repository) UpdateSettlementFromGateway(ctx context.Context, orderID uuid.UUID, status string, paymentMethod *string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders
		SET payment_status = CASE
				WHEN $2::text IN ('paid', 'settled') THEN 'settled'
				ELSE $2::text
			END,
			status = CASE
				WHEN $2::text IN ('paid', 'settled') THEN 'paid'
				WHEN status = 'open' THEN 'pending_payment'
				ELSE status
			END,
			payment_method = COALESCE($3::text, payment_method),
			paid_amount = CASE
				WHEN $2::text IN ('paid', 'settled') THEN grand_total
				ELSE paid_amount
			END,
			balance_due = CASE
				WHEN $2::text IN ('paid', 'settled') THEN 0
				ELSE balance_due
			END,
			updated_at = NOW()
		WHERE id = $1`, orderID, status, paymentMethod); err != nil {
		return err
	}
	// Hanya potong stok & accrue loyalty bila pembayaran gateway sukses.
	if status == "paid" || status == "settled" {
		if r.stock != nil {
			if err := r.stock.ApplySaleTx(ctx, tx, orderID, nil); err != nil {
				return err
			}
		}
		if err := r.applyLoyaltyTx(ctx, tx, orderID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (r *Repository) ListPOSActionFeed(ctx context.Context, tenantID uuid.UUID, limit int, windowMinutes int, search string) ([]POSActionFeedItem, error) {
	return r.listPOSActionFeed(ctx, tenantID, limit, windowMinutes, search, false)
}

// ListPOSActionFeedPosOnly mengembalikan feed khusus mode kasir-saja:
//   - Prioritas = pembayaran manual yang menunggu verifikasi atau order paid yang
//     perlu ditutup
//   - Transaksi = histori transaksi hari ini yang sudah completed/cancelled/paid
//     tanpa mengulang order open (karena itu sudah ada di layar Order)
func (r *Repository) ListPOSActionFeedPosOnly(ctx context.Context, tenantID uuid.UUID, limit int, search string) ([]POSActionFeedItem, error) {
	return r.listPOSActionFeed(ctx, tenantID, limit, 0, search, true)
}

func (r *Repository) listPOSActionFeed(ctx context.Context, tenantID uuid.UUID, limit int, windowMinutes int, search string, posOnly bool) ([]POSActionFeedItem, error) {
	if limit <= 0 {
		limit = 40
	}
	if limit > 200 {
		limit = 200
	}
	if windowMinutes <= 0 {
		windowMinutes = 240
	}

	search = strings.TrimSpace(search)

	orderStatusFilter := "AND COALESCE(so.status, '') IN ('open', 'pending_payment', 'paid')"
	orderPrioritySQL := `
				CASE
					WHEN EXISTS (
						SELECT 1
						FROM sales_order_payment_attempts sopa
						WHERE sopa.sales_order_id = so.id
						  AND sopa.verification_type = 'manual'
						  AND sopa.status IN ('submitted', 'awaiting_verification', 'awaiting_platform_verification')
					) THEN 'Review bukti bayar'
					WHEN COALESCE(so.status, '') = 'paid' THEN 'Tutup transaksi'
					WHEN COALESCE(so.status, '') = 'pending_payment' THEN 'Tuntaskan pembayaran'
					WHEN COALESCE(so.status, '') = 'open' THEN 'Lengkapi order'
					ELSE 'Review transaksi'
				END AS action_label,
				CASE
					WHEN EXISTS (
						SELECT 1
						FROM sales_order_payment_attempts sopa
						WHERE sopa.sales_order_id = so.id
						  AND sopa.verification_type = 'manual'
						  AND sopa.status IN ('submitted', 'awaiting_verification', 'awaiting_platform_verification')
					) THEN 5
					WHEN COALESCE(so.status, '') = 'paid' THEN 15
					WHEN COALESCE(so.status, '') = 'pending_payment' THEN 25
					ELSE 35
				END AS priority,`
	if posOnly {
		orderStatusFilter = "AND COALESCE(so.status, '') IN ('open', 'pending_payment', 'paid', 'completed', 'cancelled')"
		orderPrioritySQL = `
				CASE
					WHEN EXISTS (
						SELECT 1
						FROM sales_order_payment_attempts sopa
						WHERE sopa.sales_order_id = so.id
						  AND sopa.verification_type = 'manual'
						  AND sopa.status IN ('submitted', 'awaiting_verification', 'awaiting_platform_verification')
					) THEN 'Review bukti bayar'
					WHEN COALESCE(so.status, '') = 'open' THEN 'Lengkapi order'
					WHEN COALESCE(so.status, '') = 'pending_payment' THEN 'Tuntaskan pembayaran'
					WHEN COALESCE(so.status, '') = 'paid' THEN 'Siap ditutup'
					WHEN COALESCE(so.status, '') = 'completed' THEN 'Transaksi selesai'
					WHEN COALESCE(so.status, '') = 'cancelled' THEN 'Transaksi dibatalkan'
					ELSE 'Review transaksi'
				END AS action_label,
				CASE
					WHEN EXISTS (
						SELECT 1
						FROM sales_order_payment_attempts sopa
						WHERE sopa.sales_order_id = so.id
						  AND sopa.verification_type = 'manual'
						  AND sopa.status IN ('submitted', 'awaiting_verification', 'awaiting_platform_verification')
					) THEN 5
					WHEN COALESCE(so.status, '') = 'open' THEN 10
					WHEN COALESCE(so.status, '') = 'pending_payment' THEN 15
					WHEN COALESCE(so.status, '') = 'paid' THEN 15
					WHEN COALESCE(so.status, '') = 'completed' THEN 30
					WHEN COALESCE(so.status, '') = 'cancelled' THEN 40
					ELSE 50
				END AS priority,`
	}

	query := `
		WITH booking_candidates AS (
		SELECT
			'booking'::text AS kind,
			b.id,
			b.tenant_id,
			''::text AS order_number,
			b.resource_id,
			COALESCE(r.name, '') AS resource_name,
				b.customer_id,
				COALESCE((SELECT ctn.name FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = b.tenant_id), c.name, '') AS customer_name,
				COALESCE(c.phone, '') AS customer_phone,
				COALESCE(b.status, '') AS status,
				COALESCE(b.payment_status, '') AS payment_status,
				'kasir'::text AS channel,
				''::text AS table_label,
				CASE
					WHEN COALESCE(b.payment_status, '') = 'awaiting_verification' THEN 'Review bukti bayar'
					WHEN COALESCE(b.status, '') IN ('active', 'ongoing') THEN 'Monitor sesi'
					WHEN COALESCE(b.status, '') IN ('pending', 'confirmed') AND COALESCE(b.payment_status, '') IN ('pending', 'partial_paid', 'unpaid', 'failed', 'expired') THEN 'Tuntaskan pembayaran'
					WHEN COALESCE(b.status, '') IN ('pending', 'confirmed') THEN 'Siapkan booking'
					WHEN COALESCE(b.status, '') = 'completed' AND (COALESCE(b.balance_due, 0) > 0 OR COALESCE(b.payment_status, '') IN ('pending', 'partial_paid', 'unpaid', 'failed', 'expired', 'awaiting_verification')) THEN 'Lanjutkan pelunasan'
					ELSE 'Review booking'
				END AS action_label,
				CASE
					WHEN COALESCE(b.payment_status, '') = 'awaiting_verification' THEN 5
					WHEN COALESCE(b.status, '') IN ('active', 'ongoing') THEN 10
					WHEN COALESCE(b.status, '') IN ('pending', 'confirmed') AND COALESCE(b.payment_status, '') IN ('pending', 'partial_paid', 'unpaid', 'failed', 'expired') THEN 15
					WHEN COALESCE(b.status, '') = 'completed' AND (COALESCE(b.balance_due, 0) > 0 OR COALESCE(b.payment_status, '') IN ('pending', 'partial_paid', 'unpaid', 'failed', 'expired', 'awaiting_verification')) THEN 20
					WHEN COALESCE(b.status, '') IN ('pending', 'confirmed') THEN 25
					ELSE 30
				END AS priority,
			b.start_time AS scheduled_at,
			b.end_time,
			b.created_at,
			b.completed_at,
			COALESCE(b.grand_total, 0) AS total,
				-- Sisa tagihan nyata = total − dibayar (balance_due booking = total − max(paid, DP),
				-- jadi booking Tanpa DP bisa tampil kurang dari tagihan sebenarnya).
				CASE WHEN COALESCE(b.payment_status, '') IN ('settled', 'paid') THEN 0
				     ELSE GREATEST(COALESCE(b.grand_total, 0) - COALESCE(b.paid_amount, 0), 0)
				END AS balance_due,
				COALESCE(r.operating_mode, 'timed') AS operating_mode,
				''::text AS fulfillment_status,
				COALESCE(b.start_time, b.created_at) AS sort_at
			FROM bookings b
			JOIN resources r ON r.id = b.resource_id
			JOIN customers c ON c.id = b.customer_id
			WHERE b.tenant_id = $1
			  AND b.deleted_at IS NULL
			  AND COALESCE(b.status, '') NOT IN ('cancelled')
			  AND NOT (
				COALESCE(b.status, '') = 'completed'
				AND COALESCE(b.balance_due, 0) <= 0
				AND COALESCE(b.payment_status, '') IN ('settled', 'paid')
			  )
		),
		sales_candidates AS (
		SELECT
			'sales_order'::text AS kind,
			so.id,
			so.tenant_id,
			COALESCE(so.order_number, '') AS order_number,
			so.resource_id,
			COALESCE(r.name, '') AS resource_name,
				so.customer_id,
				COALESCE((SELECT ctn.name FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = so.tenant_id), c.name, '') AS customer_name,
				COALESCE(c.phone, '') AS customer_phone,
				COALESCE(so.status, '') AS status,
				CASE
					WHEN EXISTS (
						SELECT 1
						FROM sales_order_payment_attempts sopa
						WHERE sopa.sales_order_id = so.id
						  AND sopa.verification_type = 'manual'
						  AND sopa.status IN ('submitted', 'awaiting_verification', 'awaiting_platform_verification')
					) THEN 'awaiting_verification'
					ELSE COALESCE(so.payment_status, '')
				END AS payment_status,
				COALESCE(so.channel, 'kasir') AS channel,
				COALESCE(so.table_label, '') AS table_label,
			` + orderPrioritySQL + `
			NULL::timestamptz AS scheduled_at,
			NULL::timestamptz AS end_time,
			so.created_at,
			so.completed_at,
			COALESCE(so.grand_total, 0) AS total,
				COALESCE(so.balance_due, 0) AS balance_due,
				COALESCE(r.operating_mode, 'timed') AS operating_mode,
				CASE
					WHEN COALESCE(so.channel, 'kasir') IN ('dinein', 'takeaway') THEN
						CASE
							-- Tenant "bayar di depan" + belum ada pembayaran → tahan
							-- dari dapur: proyeksikan 'awaiting_payment' (state turunan,
							-- kolom tetap 'placed'). Begitu pembayaran masuk lewat jalur
							-- mana pun, proyeksi otomatis kembali ke fulfillment asli.
							WHEN COALESCE(NULLIF(BTRIM(t.self_order_payment_timing), ''), 'pay_first') = 'pay_first'
								AND COALESCE(so.fulfillment_status, 'placed') = 'placed'
								AND COALESCE(so.paid_amount, 0) <= 0
								AND COALESCE(so.payment_status, '') NOT IN ('settled', 'paid', 'partial_paid')
								THEN 'awaiting_payment'
							ELSE COALESCE(so.fulfillment_status, 'placed')
						END
					ELSE ''
				END AS fulfillment_status,
				COALESCE(so.updated_at, so.created_at) AS sort_at
			FROM sales_orders so
			LEFT JOIN resources r ON r.id = so.resource_id
			LEFT JOIN customers c ON c.id = so.customer_id
			LEFT JOIN tenants t ON t.id = so.tenant_id
			WHERE so.tenant_id = $1
			  AND so.deleted_at IS NULL
			  ` + orderStatusFilter + `
		),
		merged AS (
			SELECT * FROM booking_candidates
			UNION ALL
			SELECT * FROM sales_candidates
		)
		SELECT kind, id, tenant_id, order_number, resource_id, resource_name, customer_id, customer_name, customer_phone,
		       status, payment_status, channel, table_label, action_label, priority, scheduled_at, end_time, created_at, completed_at, total, balance_due, operating_mode, fulfillment_status
		FROM merged
		WHERE (
			$2 = ''
			OR resource_name ILIKE '%' || $2 || '%'
			OR customer_name ILIKE '%' || $2 || '%'
			OR customer_phone ILIKE '%' || $2 || '%'
		)
		ORDER BY priority ASC, sort_at DESC
		LIMIT $3`

	var items []POSActionFeedItem
	if err := r.db.SelectContext(ctx, &items, query, tenantID, search, limit); err != nil {
		return nil, err
	}
	return items, nil
}

func (r *Repository) recalculateOrderTotalsTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	// Hitung ulang aturan harga fleksibel atas subtotal terkini. Delta disimpan di
	// pricing_rule_discount (negatif = turun) agar konsumsi SQL total konsisten &
	// tersnapshot untuk nota/laporan/audit. Idempoten: dipanggil tiap item berubah.
	pricingDelta, ruleSnapshot, configSnapshot, baseSubtotal, err := r.computeOrderPricingTx(ctx, tx, orderID)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `
		UPDATE sales_orders so
		SET
			subtotal = $2::numeric,
			base_subtotal = $2::numeric,
			pricing_rule_discount = $3::numeric,
			pricing_rule_snapshot = $4,
			pricing_rule_config_snapshot = COALESCE(so.pricing_rule_config_snapshot, $5::jsonb),
			grand_total = GREATEST($2::numeric + $3::numeric - COALESCE(so.discount_amount, 0), 0),
			balance_due = GREATEST(GREATEST($2::numeric + $3::numeric - COALESCE(so.discount_amount, 0), 0) - COALESCE(so.paid_amount, 0), 0),
			payment_status = CASE
				WHEN COALESCE(so.paid_amount, 0) >= GREATEST($2::numeric + $3::numeric - COALESCE(so.discount_amount, 0), 0)
					AND GREATEST($2::numeric + $3::numeric - COALESCE(so.discount_amount, 0), 0) > 0 THEN 'settled'
				WHEN COALESCE(so.paid_amount, 0) > 0 THEN 'partial_paid'
				ELSE 'unpaid'
			END,
			updated_at = NOW()
		WHERE so.id = $1`, orderID, baseSubtotal, pricingDelta, ruleSnapshot, configSnapshot)
	return err
}

// PromoOrderContext = konteks order untuk apply promo di kasir.
type PromoOrderContext struct {
	EffectiveSubtotal float64    `db:"effective_subtotal"` // base_subtotal + pricing_rule_discount (pra-promo)
	CustomerID        *uuid.UUID `db:"customer_id"`
	Status            string     `db:"status"`
	PaymentStatus     string     `db:"payment_status"`
	PromoID           *uuid.UUID `db:"promo_id"`            // untuk XOR promo↔reward
	MembershipID      *uuid.UUID `db:"membership_id"`       // reward ter-reserve (bila ada)
	LoyaltyPointsUsed int        `db:"loyalty_points_used"` // tukar poin aktif (XOR)
}

// LoadPromoOrderContext mengambil subtotal efektif (sebelum diskon promo),
// pelanggan, dan status order untuk validasi apply promo POS.
func (r *Repository) LoadPromoOrderContext(ctx context.Context, tenantID, orderID uuid.UUID) (*PromoOrderContext, error) {
	var out PromoOrderContext
	err := r.db.GetContext(ctx, &out, `
		SELECT GREATEST(COALESCE(base_subtotal, subtotal) + COALESCE(pricing_rule_discount, 0) - `+optionExtraSQL("sales_orders.id")+`, 0) AS effective_subtotal,
		       customer_id, status, payment_status, promo_id, membership_id,
		       COALESCE(loyalty_points_used, 0) AS loyalty_points_used
		FROM sales_orders
		WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL`, orderID, tenantID)
	if err != nil {
		return nil, err
	}
	return &out, nil
}

// ApplyOrderPromoTx menyetel diskon promo pada order kasir (idempoten: mengganti
// redemption lama order ini bila ada), lalu menghitung ulang total. Money-path:
// grand_total/balance_due ikut turun otomatis lewat recalculateOrderTotalsTx.
func (r *Repository) ApplyOrderPromoTx(ctx context.Context, tenantID, orderID, promoID uuid.UUID, code string, discount, original, final float64, snapshot []byte, customerID *uuid.UUID) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders
		SET discount_amount = $3, promo_id = $4, promo_code = $5,
			loyalty_points_used = 0, loyalty_points_redeemed_at = NULL, updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2`, orderID, tenantID, discount, promoID, code); err != nil {
		return err
	}
	if err := r.recalculateOrderTotalsTx(ctx, tx, orderID); err != nil {
		return err
	}
	// Ganti redemption order ini (idempoten bila apply ulang / ganti kode).
	if _, err := tx.ExecContext(ctx, `
		DELETE FROM tenant_promo_redemptions WHERE sales_order_id = $1`, orderID); err != nil {
		return err
	}
	// Status 'reserved' (bukan langsung 'redeemed') → belum memakan kuota promo
	// sampai order lunas (di-flip ke 'redeemed' di applyLoyaltyTx saat settle).
	// Mencegah kuota bocor oleh bon yang dibatalkan/ditinggalkan. Paritas dgn
	// lifecycle redemption booking.
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO tenant_promo_redemptions (
			id, promo_id, tenant_id, sales_order_id, customer_id, promo_code, discount_amount,
			original_amount, final_amount, snapshot, status, redeemed_at, created_at
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'reserved',NOW(),NOW())`,
		uuid.New(), promoID, tenantID, orderID, customerID, code, discount, original, final, snapshot); err != nil {
		return err
	}
	return tx.Commit()
}

// RemoveOrderPromo melepas promo dari order kasir & mengembalikan total.
func (r *Repository) RemoveOrderPromo(ctx context.Context, tenantID, orderID uuid.UUID) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders
		SET discount_amount = 0, promo_id = NULL, promo_code = NULL, updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2`, orderID, tenantID); err != nil {
		return err
	}
	if err := r.recalculateOrderTotalsTx(ctx, tx, orderID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		DELETE FROM tenant_promo_redemptions WHERE sales_order_id = $1`, orderID); err != nil {
		return err
	}
	return tx.Commit()
}

// ApplyOrderRewardTx menerapkan reward membership sebagai diskon pada order kasir
// (reward XOR promo: promo dibersihkan), reserve 1 credit, lalu hitung ulang total.
func (r *Repository) ApplyOrderRewardTx(ctx context.Context, tenantID, orderID, membershipID uuid.UUID, amount int64) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Reward XOR promo → bersihkan promo bila ada + set penanda reward.
	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders
		SET discount_amount = $3, membership_id = $4, reward_redeemed_at = NULL,
			promo_id = NULL, promo_code = NULL,
			loyalty_points_used = 0, loyalty_points_redeemed_at = NULL, updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2`, orderID, tenantID, amount, membershipID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM tenant_promo_redemptions WHERE sales_order_id = $1`, orderID); err != nil {
		return err
	}
	if err := r.recalculateOrderTotalsTx(ctx, tx, orderID); err != nil {
		return err
	}
	if r.membership != nil {
		if err := r.membership.ReserveRewardTx(ctx, tx, membershipID, orderID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// RemoveOrderReward melepas reward dari order kasir, mengembalikan credit, dan
// menghitung ulang total. Release membaca membership_id sebelum dibersihkan.
func (r *Repository) RemoveOrderReward(ctx context.Context, tenantID, orderID uuid.UUID) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if r.membership != nil {
		if err := r.membership.ReleaseRewardTx(ctx, tx, orderID); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders
		SET discount_amount = 0, membership_id = NULL, reward_redeemed_at = NULL, updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2`, orderID, tenantID); err != nil {
		return err
	}
	if err := r.recalculateOrderTotalsTx(ctx, tx, orderID); err != nil {
		return err
	}
	return tx.Commit()
}

// ApplyOrderPointsTx menerapkan tukar poin sebagai diskon pada order kasir
// (poin XOR promo/reward: keduanya dibersihkan), simpan kuantitas poin, lalu
// hitung ulang total. Ledger tak ditulis di sini (baru saat order lunas).
func (r *Repository) ApplyOrderPointsTx(ctx context.Context, tenantID, orderID uuid.UUID, points, rpDiscount int64) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Poin XOR promo/reward → bersihkan keduanya + lepas credit reward bila ada.
	if r.membership != nil {
		if err := r.membership.ReleaseRewardTx(ctx, tx, orderID); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders
		SET discount_amount = $3, loyalty_points_used = $4, loyalty_points_redeemed_at = NULL,
			membership_id = NULL, reward_redeemed_at = NULL, promo_id = NULL, promo_code = NULL,
			updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2`, orderID, tenantID, rpDiscount, points); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM tenant_promo_redemptions WHERE sales_order_id = $1`, orderID); err != nil {
		return err
	}
	if err := r.recalculateOrderTotalsTx(ctx, tx, orderID); err != nil {
		return err
	}
	return tx.Commit()
}

// RemoveOrderPoints melepas tukar poin dari order kasir & menghitung ulang total.
// Poin belum ditebus di state ini (ledger baru saat lunas), jadi cukup reset.
func (r *Repository) RemoveOrderPoints(ctx context.Context, tenantID, orderID uuid.UUID) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders
		SET discount_amount = 0, loyalty_points_used = 0, loyalty_points_redeemed_at = NULL, updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2`, orderID, tenantID); err != nil {
		return err
	}
	if err := r.recalculateOrderTotalsTx(ctx, tx, orderID); err != nil {
		return err
	}
	return tx.Commit()
}

// ApplyPoints memvalidasi & menghitung tukar poin (lewat hook loyalti) lalu
// menerapkannya sebagai diskon. Mengembalikan poin terpakai utk pesan kasir.
func (r *Repository) ApplyPoints(ctx context.Context, tenantID, orderID, customerID uuid.UUID, effectiveSubtotal, requestedPoints int64) (int64, int64, error) {
	if r.points == nil {
		return 0, 0, errors.New("fitur tukar poin tidak aktif")
	}
	used, disc, err := r.points.PreparePointsRedeem(ctx, tenantID, customerID, effectiveSubtotal, requestedPoints)
	if err != nil {
		return 0, 0, err
	}
	if err := r.ApplyOrderPointsTx(ctx, tenantID, orderID, used, disc); err != nil {
		return 0, 0, err
	}
	return used, disc, nil
}

// PreviewReward / PreviewPoints = hitung diskon reward / tukar poin utk
// keranjang kasir TANPA order (read-only; credit & poin belum disentuh).
func (r *Repository) PreviewReward(ctx context.Context, tenantID, customerID uuid.UUID, effectiveSubtotal int64) (int64, error) {
	if r.membership == nil {
		return 0, errors.New("fitur reward tidak aktif")
	}
	amount, _, err := r.membership.PrepareRewardForOrder(ctx, tenantID, customerID, effectiveSubtotal)
	return amount, err
}

func (r *Repository) PreviewPoints(ctx context.Context, tenantID, customerID uuid.UUID, effectiveSubtotal, requestedPoints int64) (int64, int64, error) {
	if r.points == nil {
		return 0, 0, errors.New("fitur tukar poin tidak aktif")
	}
	return r.points.PreparePointsRedeem(ctx, tenantID, customerID, effectiveSubtotal, requestedPoints)
}

// ApplyReward memvalidasi kelayakan reward (lewat hook membership), menghitung
// nilai diskon, lalu menerapkannya + reserve credit dalam satu tx.
func (r *Repository) ApplyReward(ctx context.Context, tenantID, orderID, customerID uuid.UUID, effectiveSubtotal int64) error {
	if r.membership == nil {
		return errors.New("fitur reward tidak aktif")
	}
	amount, membershipID, err := r.membership.PrepareRewardForOrder(ctx, tenantID, customerID, effectiveSubtotal)
	if err != nil {
		return err
	}
	return r.ApplyOrderRewardTx(ctx, tenantID, orderID, membershipID, amount)
}

// computeOrderPricingTx menjumlah baris order (dalam tx) lalu menerapkan aturan
// harga fleksibel tenant (scope 'all' saja untuk POS) pada jam pembuatan order di zona
// waktu tenant. Mengembalikan delta aturan (negatif = turun), snapshot JSON aturan
// terpakai (NULL bila tak ada), dan base subtotal. Aman saat engine nil/dorman.
func (r *Repository) computeOrderPricingTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) (float64, interface{}, interface{}, float64, error) {
	var head struct {
		TenantID     uuid.UUID     `db:"tenant_id"`
		CreatedAt    time.Time     `db:"created_at"`
		Subtotal     float64       `db:"subtotal"`
		RuleConfig   pricing.JSONB `db:"pricing_rule_config_snapshot"`
		RuleApplied  pricing.JSONB `db:"pricing_rule_snapshot"`
		RuleDiscount float64       `db:"pricing_rule_discount"`
		RuleTimezone *string       `db:"pricing_rule_timezone"`
		OptionExtra  float64       `db:"option_extra"`
	}
	err := tx.GetContext(ctx, &head, `
		SELECT so.tenant_id AS tenant_id, so.created_at AS created_at,
		       so.pricing_rule_config_snapshot, so.pricing_rule_snapshot,
		       so.pricing_rule_discount, so.pricing_rule_timezone,
		       COALESCE((SELECT SUM(subtotal) FROM sales_order_items WHERE sales_order_id = so.id), 0) AS subtotal,
		       `+optionExtraSQL("so.id")+` AS option_extra
		FROM sales_orders so WHERE so.id = $1`, orderID)
	if err != nil {
		return 0, nil, nil, 0, err
	}
	base := head.Subtotal
	configSnapshot := head.RuleConfig
	if len(configSnapshot) == 0 {
		// Bon sebelum migration 000115: bekukan efek lama sebagai nominal tetap.
		// Definisi historis tidak ada, jadi jangan mengambil rule/plan hari ini.
		rules, err := legacyOrderRules(head.RuleApplied, head.RuleDiscount)
		if err != nil {
			return 0, nil, nil, 0, err
		}
		raw, err := json.Marshal(rules)
		if err != nil {
			return 0, nil, nil, 0, err
		}
		configSnapshot = pricing.JSONB(raw)
	}
	if base <= 0 {
		return 0, nil, configSnapshot, base, nil
	}
	var rules []pricing.Rule
	if err := json.Unmarshal(configSnapshot, &rules); err != nil {
		return 0, nil, nil, 0, fmt.Errorf("snapshot aturan harga order rusak: %w", err)
	}
	var loc *time.Location
	if head.RuleTimezone != nil {
		loc, _ = time.LoadLocation(*head.RuleTimezone)
	}
	if loc == nil {
		loc = r.resolveTenantLocation(ctx, head.TenantID)
	}
	localStart := head.CreatedAt.In(loc)
	// resourceID nil → hanya aturan scope 'all' yang berlaku untuk item menu POS.
	// POS v1: harga member belum dipakai di kasir → isMember=false (aturan
	// ber-audience 'member' dilewati). Harga member fokus di booking.
	// Tambahan opsi menu (Cup dst.) tak ikut kena aturan harga: aturan diterapkan
	// pada subtotal tanpa tambahan opsi, tambahan dibiarkan utuh.
	ruleBase := base - head.OptionExtra
	if head.OptionExtra < 0 || ruleBase < 0 {
		ruleBase = base
	}
	eff, applied := pricing.Apply(rules, uuid.Nil, localStart, ruleBase, false)
	delta := eff - ruleBase
	if len(applied) == 0 || delta == 0 {
		return 0, nil, configSnapshot, base, nil
	}
	snapshot, mErr := json.Marshal(applied)
	if mErr != nil {
		return 0, nil, nil, 0, mErr
	}
	return delta, pricing.JSONB(snapshot), configSnapshot, base, nil
}

func legacyOrderRules(snapshot pricing.JSONB, recordedDelta float64) ([]pricing.Rule, error) {
	rules := []pricing.Rule{}
	if recordedDelta == 0 {
		return rules, nil
	}
	var applied []pricing.Applied
	if len(snapshot) > 0 {
		if err := json.Unmarshal(snapshot, &applied); err != nil {
			return nil, fmt.Errorf("snapshot aturan harga lama rusak: %w", err)
		}
	}
	if len(applied) == 0 {
		applied = []pricing.Applied{{Name: "Aturan harga lama", Delta: recordedDelta}}
	}
	applied[len(applied)-1].Delta += recordedDelta - pricing.TotalDelta(applied)
	for _, a := range applied {
		if a.Delta == 0 {
			continue
		}
		rules = append(rules, pricing.Rule{
			Name: a.Name, Active: true, Scope: "all", StartMinute: 0,
			EndMinute: 1440, EffectType: "amount", EffectValue: a.Delta,
		})
	}
	return rules, nil
}

// PreviewPricing menerapkan aturan harga fleksibel (scope 'all') pada subtotal
// keranjang di jam sekarang (tz tenant). Dipakai keranjang kasir & self-order agar
// harga efektif tampil sebelum order dibuat. Dorman/aman → kembalikan base.
func (r *Repository) PreviewPricing(ctx context.Context, tenantID uuid.UUID, base float64) (float64, []pricing.Applied) {
	if r.pricing == nil || base <= 0 {
		return base, nil
	}
	loc := r.resolveTenantLocation(ctx, tenantID)
	return r.pricing.EffectiveBase(ctx, tenantID, uuid.Nil, time.Now().In(loc), base, false)
}

// resolveTenantLocation memuat zona waktu tenant untuk evaluasi jam aturan harga.
// Fallback ke waktu lokal server bila tak diset / tak valid.
func (r *Repository) resolveTenantLocation(ctx context.Context, tenantID uuid.UUID) *time.Location {
	var tz string
	if err := r.db.GetContext(ctx, &tz,
		`SELECT COALESCE(timezone, '') FROM tenants WHERE id = $1 LIMIT 1`, tenantID); err == nil {
		if loc, lErr := time.LoadLocation(strings.TrimSpace(tz)); lErr == nil {
			return loc
		}
	}
	return time.Local
}

func hasAwaitingManualReview(items []OrderPaymentAttempt) bool {
	for _, item := range items {
		if item.VerificationType == "manual" && (item.Status == "submitted" || item.Status == "awaiting_verification") {
			return true
		}
	}
	return false
}

// TenantUsesKitchenFlow: tenant opt-in terima pesanan customer (fnb_published)
// → order kasir atas nama customer ikut alur penyiapan. Error dianggap false.
func (r *Repository) TenantUsesKitchenFlow(ctx context.Context, tenantID uuid.UUID) bool {
	var ok bool
	if err := r.db.GetContext(ctx, &ok, `SELECT COALESCE(fnb_published, false) FROM tenants WHERE id = $1`, tenantID); err != nil {
		return false
	}
	return ok
}

// optionExtraSQL → ekspresi SQL total tambahan opsi menu (metadata.options
// price_delta × qty) untuk order [orderRef]. Tambahan opsi (mis. Cup +2.750)
// dikecualikan dari aturan harga & promo - tetap dibayar utuh.
func optionExtraSQL(orderRef string) string {
	return `COALESCE((SELECT SUM(soi.quantity * COALESCE((
			SELECT SUM((o->>'price_delta')::numeric)
			FROM jsonb_array_elements(CASE WHEN jsonb_typeof(soi.metadata->'options') = 'array'
				THEN soi.metadata->'options' ELSE '[]'::jsonb END) o), 0))
		FROM sales_order_items soi WHERE soi.sales_order_id = ` + orderRef + `), 0)`
}

// actorName: nama tampil pelaku (staf dari users, customer dari customers).
func (r *Repository) actorName(ctx context.Context, tenantID uuid.UUID, userID, customerID *uuid.UUID) string {
	var name string
	switch {
	case userID != nil:
		_ = r.db.GetContext(ctx, &name, `SELECT COALESCE(name, '') FROM users WHERE id = $1`, *userID)
	case customerID != nil:
		_ = r.db.GetContext(ctx, &name, `
			SELECT COALESCE((SELECT ctn.name FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = $2), c.name, '')
			FROM customers c WHERE c.id = $1`, *customerID, tenantID)
	}
	return name
}

// RefundInput = refund pesanan oleh tenant (tunai/transfer manual).
type RefundInput struct {
	Amount float64
	Method string // cash | transfer
	Reason string
	Cancel bool
	Actor  *uuid.UUID // staf pelaku (wajib utk tunai: mutasi laci)
}

// Refund mengurangi paid_amount (pendapatan bersih) & menambah refunded_amount,
// opsional membatalkan pesanan. Bila pesanan dibayar QRIS otomatis (Bookinaja
// Pay), refund ikut DICATAT di ledger (net 0: uang dikembalikan tenant sendiri,
// saldo tak berubah) agar halaman saldo QRIS konsisten.
func (r *Repository) Refund(ctx context.Context, tenantID, orderID uuid.UUID, in RefundInput) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var o struct {
		Status string  `db:"status"`
		Paid   float64 `db:"paid_amount"`
		Total  float64 `db:"grand_total"`
	}
	if err := tx.GetContext(ctx, &o, `SELECT status, COALESCE(paid_amount,0) AS paid_amount, COALESCE(grand_total,0) AS grand_total
		FROM sales_orders WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL FOR UPDATE`, orderID, tenantID); err != nil {
		return errors.New("pesanan tidak ditemukan")
	}
	// Pesanan batal yg masih menyimpan dana (mis. QRIS lama tetap dibayar
	// setelah batal) → refund wajib penuh; status tetap batal.
	wasCancelled := o.Status == "cancelled"
	if wasCancelled {
		if o.Paid <= 0.5 {
			return errors.New("pesanan sudah dibatalkan")
		}
		in.Cancel = true
	}
	if in.Amount <= 0 || in.Amount > o.Paid+0.5 {
		return fmt.Errorf("nominal refund maksimal Rp%s", formatThousands(o.Paid))
	}
	if in.Cancel && in.Amount < o.Paid-0.5 {
		return errors.New("batalkan pesanan wajib mengembalikan seluruh pembayaran")
	}
	newPaid := o.Paid - in.Amount
	if newPaid < 0 {
		newPaid = 0
	}
	if in.Cancel {
		_, err = tx.ExecContext(ctx, `UPDATE sales_orders SET
			paid_amount = 0, refunded_amount = COALESCE(refunded_amount,0) + $3,
			status = 'cancelled', payment_status = 'refunded', balance_due = 0, updated_at = NOW()
			WHERE id = $1 AND tenant_id = $2`, orderID, tenantID, in.Amount)
		if err == nil {
			_, err = tx.ExecContext(ctx, `DELETE FROM tenant_promo_redemptions WHERE sales_order_id = $1`, orderID)
		}
	} else {
		_, err = tx.ExecContext(ctx, `UPDATE sales_orders SET
			paid_amount = $3, refunded_amount = COALESCE(refunded_amount,0) + $4,
			balance_due = GREATEST(COALESCE(grand_total,0) - $3, 0),
			payment_status = CASE
				WHEN $3 >= COALESCE(grand_total,0) AND COALESCE(grand_total,0) > 0 THEN payment_status
				WHEN $3 > 0 THEN 'partial_paid'
				ELSE 'unpaid' END,
			updated_at = NOW()
			WHERE id = $1 AND tenant_id = $2`, orderID, tenantID, newPaid, in.Amount)
	}
	if err != nil {
		return err
	}
	// Tunai: uang keluar dari laci shift yg sedang buka (pengurang kas Z-Report).
	if in.Method == "cash" {
		if err := cashdrawer.RecordRefundTx(ctx, tx, tenantID, in.Actor, int64(math.Round(in.Amount)), nil,
			"Refund pesanan · "+in.Reason); err != nil {
			return err
		}
	}
	// Pembayaran QRIS otomatis: jejak di ledger (saldo tetap milik tenant).
	if err := bpay.RecordTenantRefundTx(ctx, tx, tenantID, orderID, bpay.LedgerSourceOrder, in.Amount, in.Method, in.Reason, "sales_order_id"); err != nil {
		return err
	}
	return tx.Commit()
}

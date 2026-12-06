package inventory

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/redis/go-redis/v9"

	"github.com/helwiza/backend/internal/platform/access"
)

// moduleState = setelan + apakah modul EFEKTIF aktif (opt-in tenant AND plan
// punya fitur inventory). Setting boleh dinyalakan di plan apa pun, tapi efek
// (potong stok, blokir) hanya berlaku bila plan mendukung - selebihnya inert.
type moduleState struct {
	Enabled        bool       `db:"inventory_enabled"`
	AllowNegative  bool       `db:"inventory_allow_negative"`
	AutoOutOfStock bool       `db:"inventory_auto_out_of_stock"`
	Plan           string     `db:"plan"`
	Status         string     `db:"subscription_status"`
	PeriodEnd      *time.Time `db:"subscription_current_period_end"`
}

func (m moduleState) active() bool {
	return m.Enabled && access.HasFeature(m.Plan, m.Status, access.FeatureInventory, m.PeriodEnd)
}

const moduleStateSQL = `
	SELECT inventory_enabled, inventory_allow_negative, inventory_auto_out_of_stock,
		plan, subscription_status, subscription_current_period_end
	FROM tenants WHERE id = $1`

// ErrModuleDisabled dikembalikan bila modul inventory belum diaktifkan tenant.
var ErrModuleDisabled = errors.New("modul inventory belum diaktifkan")

// ErrInsufficientStock dikembalikan bila mutasi negatif melebihi stok & tenant
// tak mengizinkan stok minus.
var ErrInsufficientStock = errors.New("stok tidak mencukupi")

// ErrItemNotTracked dikembalikan bila mencoba mutasi item yang tak dilacak stok.
var ErrItemNotTracked = errors.New("item tidak dilacak stok")

// ErrIngredientInUse: bahan masih dipakai resep menu - hapus dari resep dulu.
var ErrIngredientInUse = errors.New("bahan masih dipakai di resep")

type Repository struct {
	db  *sqlx.DB
	rdb *redis.Client
}

func NewRepository(db *sqlx.DB, rdb *redis.Client) *Repository {
	return &Repository{db: db, rdb: rdb}
}

// invalidateMenuCache membuang cache katalog fnb tenant (dipakai bersama fnb
// repo) agar editor menu & kasir langsung melihat perubahan stok/lacak/resep.
func (r *Repository) invalidateMenuCache(ctx context.Context, tenantID uuid.UUID) {
	if r.rdb == nil {
		return
	}
	keys, err := r.rdb.Keys(ctx, fmt.Sprintf("fnb:menu:%s:*", tenantID.String())).Result()
	if err == nil && len(keys) > 0 {
		_ = r.rdb.Del(ctx, keys...).Err()
	}
}

// ---------- Settings ----------

func (r *Repository) GetSettings(ctx context.Context, tenantID uuid.UUID) (Settings, error) {
	var s Settings
	err := r.db.GetContext(ctx, &s, `
		SELECT inventory_enabled, inventory_allow_negative, inventory_auto_out_of_stock
		FROM tenants WHERE id = $1`, tenantID)
	return s, err
}

func (r *Repository) UpdateSettings(ctx context.Context, tenantID uuid.UUID, req UpdateSettingsReq) (Settings, error) {
	set := []string{}
	args := []any{tenantID}
	add := func(col string, v bool) {
		args = append(args, v)
		set = append(set, fmt.Sprintf("%s = $%d", col, len(args)))
	}
	if req.Enabled != nil {
		add("inventory_enabled", *req.Enabled)
	}
	if req.AllowNegative != nil {
		add("inventory_allow_negative", *req.AllowNegative)
	}
	if req.AutoOutOfStock != nil {
		add("inventory_auto_out_of_stock", *req.AutoOutOfStock)
	}
	if len(set) > 0 {
		if _, err := r.db.ExecContext(ctx,
			`UPDATE tenants SET `+strings.Join(set, ", ")+` WHERE id = $1`, args...); err != nil {
			return Settings{}, err
		}
	}
	return r.GetSettings(ctx, tenantID)
}

// ---------- Items ----------

// ListItems mengembalikan katalog dengan info stok. onlyTracked=true → hanya item
// yang dilacak. status: untracked|ok|low|out.
func (r *Repository) ListItems(ctx context.Context, tenantID uuid.UUID, onlyTracked bool, search string) ([]Item, error) {
	items := []Item{}
	q := `
		SELECT id, name, category, kind, sku, unit, track_stock, stock_qty,
			low_stock_threshold, cost_price, purchase_unit, purchase_factor::float8 AS purchase_factor, is_available,
			price::float8 AS price, is_sellable,
			EXISTS (SELECT 1 FROM stock_movements m WHERE m.item_id = fnb_items.id) AS has_movements,
			CASE
				WHEN NOT track_stock THEN 'untracked'
				WHEN stock_qty <= 0 THEN 'out'
				WHEN low_stock_threshold IS NOT NULL AND stock_qty <= low_stock_threshold THEN 'low'
				ELSE 'ok'
			END AS status
		FROM fnb_items
		WHERE tenant_id = $1
		  AND COALESCE(kind, '') <> 'archived'
		  AND id NOT IN (SELECT item_id FROM recipes WHERE tenant_id = $1 AND is_active)`
	args := []any{tenantID}
	if onlyTracked {
		q += ` AND track_stock = true`
	}
	if s := strings.TrimSpace(search); s != "" {
		args = append(args, "%"+s+"%")
		q += fmt.Sprintf(` AND (name ILIKE $%d OR category ILIKE $%d OR sku ILIKE $%d)`, len(args), len(args), len(args))
	}
	q += ` ORDER BY track_stock DESC, category ASC, name ASC`
	err := r.db.SelectContext(ctx, &items, q, args...)
	return items, err
}

func (r *Repository) getItemByID(ctx context.Context, tenantID, itemID uuid.UUID) (Item, error) {
	var it Item
	err := r.db.GetContext(ctx, &it, `
		SELECT id, name, category, kind, sku, unit, track_stock, stock_qty,
			low_stock_threshold, cost_price, purchase_unit, purchase_factor::float8 AS purchase_factor, is_available,
			EXISTS (SELECT 1 FROM stock_movements m WHERE m.item_id = fnb_items.id) AS has_movements,
			CASE
				WHEN NOT track_stock THEN 'untracked'
				WHEN stock_qty <= 0 THEN 'out'
				WHEN low_stock_threshold IS NOT NULL AND stock_qty <= low_stock_threshold THEN 'low'
				ELSE 'ok'
			END AS status
		FROM fnb_items WHERE id = $1 AND tenant_id = $2`, itemID, tenantID)
	return it, err
}

// ---------- Ledger primitive ----------

// applyMovementTx menerapkan satu mutasi stok dalam transaksi. Mengembalikan
// applied=false bila dilewati (item tak dilacak atau mutasi idempoten sudah ada).
// Mengunci baris item (FOR UPDATE), menjaga stok minus, dan menyegarkan cache
// stock_qty + auto out-of-stock + rata-rata bergerak cost (restock).
func (r *Repository) applyMovementTx(
	ctx context.Context, tx *sqlx.Tx, tenantID uuid.UUID, m Movement,
	allowNegative, autoOOS bool,
) (bool, error) {
	var row struct {
		Track    bool    `db:"track_stock"`
		StockQty float64 `db:"stock_qty"`
		Cost     float64 `db:"cost_price"`
	}
	err := tx.GetContext(ctx, &row, `
		SELECT track_stock, stock_qty, cost_price
		FROM fnb_items WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, m.ItemID, tenantID)
	if err == sql.ErrNoRows {
		return false, fmt.Errorf("item tidak ditemukan")
	}
	if err != nil {
		return false, err
	}
	if !row.Track {
		return false, nil // item tak dilacak → tak ada efek stok
	}

	// Guard stok minus (kecuali penyesuaian opname & pengembalian void).
	if m.Delta < 0 && !allowNegative &&
		m.Reason != ReasonOpnameAdjust && m.Reason != ReasonVoidReturn {
		if row.StockQty+m.Delta < 0 {
			return false, ErrInsufficientStock
		}
	}

	// Snapshot harga pokok (HPP) saat mutasi non-restock: laporan Laba-Rugi
	// menghitung HPP dari unit_cost ledger, jadi perubahan harga beli kemudian
	// tak mengubah HPP penjualan lampau. Restock memakai unit_cost dari input.
	if m.UnitCost == nil && m.Reason != ReasonRestock && row.Cost > 0 {
		c := row.Cost
		m.UnitCost = &c
	}

	// INSERT ledger. Idempoten via unique index (tenant,ref_type,ref_id,item,reason)
	// saat ref_id diisi → ON CONFLICT DO NOTHING.
	res, err := tx.ExecContext(ctx, `
		INSERT INTO stock_movements
			(tenant_id, item_id, delta, reason, ref_type, ref_id, unit_cost, note,
			 actor_user_id, actor_name)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,
			COALESCE((SELECT name FROM users WHERE id = $9), ''))
		ON CONFLICT (tenant_id, ref_type, ref_id, item_id, reason)
			WHERE ref_id IS NOT NULL DO NOTHING`,
		tenantID, m.ItemID, m.Delta, m.Reason, m.RefType, m.RefID, m.UnitCost, m.Note,
		m.ActorUserID)
	if err != nil {
		return false, err
	}
	if n, _ := res.RowsAffected(); n == 0 && m.RefID != nil {
		return false, nil // sudah pernah diterapkan (idempoten)
	}

	// Update cache stok. Rata-rata bergerak untuk restock ber-unit_cost.
	newQty := row.StockQty + m.Delta
	setCost := ""
	args := []any{m.ItemID, tenantID, m.Delta}
	if m.Reason == ReasonRestock && m.UnitCost != nil && *m.UnitCost > 0 && newQty > 0 {
		newCost := (row.StockQty*row.Cost + m.Delta*(*m.UnitCost)) / newQty
		args = append(args, newCost)
		setCost = fmt.Sprintf(", cost_price = $%d", len(args))
	}
	autoAvail := ""
	if autoOOS {
		autoAvail = ", is_available = (stock_qty + $3) > 0"
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE fnb_items SET stock_qty = stock_qty + $3`+setCost+autoAvail+
			` WHERE id = $1 AND tenant_id = $2`, args...); err != nil {
		return false, err
	}
	return true, nil
}

// Adjust = restock/waste/manual dari endpoint. Satu item, satu mutasi (tanpa ref).
func (r *Repository) Adjust(ctx context.Context, tenantID uuid.UUID, actorID *uuid.UUID, req AdjustReq) (Item, error) {
	itemID, err := uuid.Parse(strings.TrimSpace(req.ItemID))
	if err != nil {
		return Item{}, fmt.Errorf("item_id invalid")
	}
	reason := strings.TrimSpace(req.Reason)
	if reason != ReasonRestock && reason != ReasonWaste && reason != ReasonManual {
		return Item{}, fmt.Errorf("reason harus restock/waste/manual")
	}
	if req.Delta == 0 {
		return Item{}, fmt.Errorf("delta tidak boleh 0")
	}

	settings, err := r.GetSettings(ctx, tenantID)
	if err != nil {
		return Item{}, err
	}
	if !settings.Enabled {
		return Item{}, ErrModuleDisabled
	}

	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return Item{}, err
	}
	defer tx.Rollback()

	// Pastikan item dilacak.
	var track bool
	if err := tx.GetContext(ctx, &track,
		`SELECT track_stock FROM fnb_items WHERE id = $1 AND tenant_id = $2`, itemID, tenantID); err != nil {
		if err == sql.ErrNoRows {
			return Item{}, fmt.Errorf("item tidak ditemukan")
		}
		return Item{}, err
	}
	if !track {
		return Item{}, ErrItemNotTracked
	}

	m := Movement{ItemID: itemID, Delta: req.Delta, Reason: reason, Note: strings.TrimSpace(req.Note)}
	m.SetActor(actorID)
	if reason == ReasonRestock && req.UnitCost > 0 {
		uc := req.UnitCost
		m.UnitCost = &uc
	}
	// Catat sebagai pembelian (Pengeluaran kategori "Pembelian stok"). Mutasi
	// ditautkan ke baris pengeluaran via ref_type='purchase'.
	if p := req.Purchase; p != nil && p.Record && reason == ReasonRestock && req.Delta > 0 && req.UnitCost > 0 {
		expID, err := insertPurchaseExpenseTx(ctx, tx, tenantID, itemID, actorID, req)
		if err != nil {
			return Item{}, err
		}
		rt := "purchase"
		m.RefType, m.RefID = &rt, &expID
	}
	if _, err := r.applyMovementTx(ctx, tx, tenantID, m, settings.AllowNegative, settings.AutoOutOfStock); err != nil {
		return Item{}, err
	}
	if err := rememberPurchaseUnitTx(ctx, tx, tenantID, itemID, req.PurchaseUnit, req.PurchaseFactor); err != nil {
		return Item{}, err
	}
	if err := tx.Commit(); err != nil {
		return Item{}, err
	}
	r.invalidateMenuCache(ctx, tenantID)
	return r.getItemByID(ctx, tenantID, itemID)
}

// SetTracking menyalakan/mematikan pelacakan stok + konfigurasi ringkas (satuan,
// ambang) satu item - dipakai dari layar Inventory. Stok qty tak diubah di sini.
func (r *Repository) SetTracking(ctx context.Context, tenantID, itemID uuid.UUID, req SetTrackingReq) (Item, error) {
	res, err := r.db.ExecContext(ctx, `
		UPDATE fnb_items
		SET track_stock = $3,
			unit = COALESCE(NULLIF($4, ''), unit),
			low_stock_threshold = $5,
			cost_price = COALESCE($6, cost_price),
			-- Berhenti lacak: item yg disembunyikan "otomatis habis" (stok <= 0)
			-- dimunculkan lagi di kasir; stok tak lagi jadi alasan menyembunyikan.
			is_available = CASE WHEN NOT $3 AND stock_qty <= 0 THEN true ELSE is_available END
		WHERE id = $1 AND tenant_id = $2`,
		itemID, tenantID, req.TrackStock, strings.TrimSpace(req.Unit), req.LowStockThreshold, req.CostPrice)
	if err != nil {
		return Item{}, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return Item{}, fmt.Errorf("item tidak ditemukan")
	}
	r.invalidateMenuCache(ctx, tenantID)
	return r.getItemByID(ctx, tenantID, itemID)
}

// ItemMovements = riwayat mutasi (kartu stok) satu item.
// ItemMovements = kartu stok satu item, terbaru dulu, dgn paginasi (limit/
// offset) & filter arah (dir: "in" | "out" | ""). balance_after dihitung dari
// SEMUA mutasi (sebelum filter): stok kini − Σ delta mutasi yg lebih baru.
// total = jumlah baris sesuai filter (utk "muat lagi").
func (r *Repository) ItemMovements(ctx context.Context, tenantID, itemID uuid.UUID, limit, offset int, dir string) ([]Movement, int, error) {
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}
	dirSQL := ""
	switch dir {
	case "in":
		dirSQL = " AND delta > 0"
	case "out":
		dirSQL = " AND delta < 0"
	}
	base := `
		WITH m AS (
			SELECT sm.id, sm.tenant_id, sm.item_id, sm.delta, sm.reason, sm.ref_type, sm.ref_id,
				sm.unit_cost, sm.note, sm.actor_name, sm.created_at,
				COALESCE(fi.stock_qty, 0) - COALESCE(SUM(sm.delta) OVER (
					ORDER BY sm.created_at DESC, sm.id DESC
					ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS balance_after
			FROM stock_movements sm
			JOIN fnb_items fi ON fi.id = sm.item_id
			WHERE sm.tenant_id = $1 AND sm.item_id = $2
		)`
	rows := []Movement{}
	if err := r.db.SelectContext(ctx, &rows, base+`
		SELECT * FROM m WHERE true`+dirSQL+`
		ORDER BY created_at DESC, id DESC
		LIMIT $3 OFFSET $4`, tenantID, itemID, limit, offset); err != nil {
		return nil, 0, err
	}
	var total int
	if err := r.db.GetContext(ctx, &total, base+`
		SELECT COUNT(*) FROM m WHERE true`+dirSQL, tenantID, itemID); err != nil {
		return nil, 0, err
	}
	return rows, total, nil
}

// ---------- Opname ----------

// CurrentOpname mengembalikan sesi terbuka + barisnya (nil session bila tak ada).
func (r *Repository) CurrentOpname(ctx context.Context, tenantID uuid.UUID) (*OpnameView, error) {
	var s OpnameSession
	err := r.db.GetContext(ctx, &s, `
		SELECT id, tenant_id, status, started_by, started_by_name, started_at,
			closed_by, closed_by_name, closed_at, note
		FROM stock_opname_sessions
		WHERE tenant_id = $1 AND status = 'open'
		ORDER BY started_at DESC LIMIT 1`, tenantID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	lines, err := r.opnameLines(ctx, s.ID)
	if err != nil {
		return nil, err
	}
	return &OpnameView{Session: s, Lines: lines}, nil
}

func (r *Repository) opnameLines(ctx context.Context, sessionID uuid.UUID) ([]OpnameLine, error) {
	lines := []OpnameLine{}
	err := r.db.SelectContext(ctx, &lines, `
		SELECT l.id, l.session_id, l.item_id, fi.name AS item_name, fi.unit,
			fi.purchase_unit, fi.purchase_factor::float8 AS purchase_factor,
			l.system_qty, l.counted_qty, l.variance, l.note
		FROM stock_opname_lines l
		JOIN fnb_items fi ON fi.id = l.item_id
		WHERE l.session_id = $1
		ORDER BY fi.category ASC, fi.name ASC`, sessionID)
	return lines, err
}

// OpenOpname membuka sesi baru (guard 1 open/tenant via unique index).
func (r *Repository) OpenOpname(ctx context.Context, tenantID uuid.UUID, actorID *uuid.UUID, note string) (*OpnameView, error) {
	settings, err := r.GetSettings(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if !settings.Enabled {
		return nil, ErrModuleDisabled
	}
	var id uuid.UUID
	err = r.db.GetContext(ctx, &id, `
		INSERT INTO stock_opname_sessions (tenant_id, started_by, started_by_name, note)
		VALUES ($1, $2, COALESCE((SELECT name FROM users WHERE id = $2), ''), $3)
		RETURNING id`, tenantID, actorID, strings.TrimSpace(note))
	if err != nil {
		if strings.Contains(err.Error(), "uniq_opname_open_per_tenant") {
			return nil, fmt.Errorf("sudah ada sesi opname yang terbuka")
		}
		return nil, err
	}
	return r.CurrentOpname(ctx, tenantID)
}

// UpsertLine menyimpan hitungan fisik satu item. system_qty di-snapshot saat baris
// pertama dibuat; update berikutnya hanya mengubah counted_qty & note.
func (r *Repository) UpsertLine(ctx context.Context, tenantID uuid.UUID, req OpnameLineReq) (*OpnameLine, error) {
	itemID, err := uuid.Parse(strings.TrimSpace(req.ItemID))
	if err != nil {
		return nil, fmt.Errorf("item_id invalid")
	}
	if req.CountedQty == nil {
		return nil, fmt.Errorf("counted_qty wajib diisi")
	}
	var s OpnameSession
	if err := r.db.GetContext(ctx, &s, `
		SELECT id FROM stock_opname_sessions
		WHERE tenant_id = $1 AND status = 'open' LIMIT 1`, tenantID); err != nil {
		if err == sql.ErrNoRows {
			return nil, fmt.Errorf("tidak ada sesi opname terbuka")
		}
		return nil, err
	}
	// Pastikan item milik tenant & dilacak.
	var track bool
	if err := r.db.GetContext(ctx, &track,
		`SELECT track_stock FROM fnb_items WHERE id = $1 AND tenant_id = $2`, itemID, tenantID); err != nil {
		if err == sql.ErrNoRows {
			return nil, fmt.Errorf("item tidak ditemukan")
		}
		return nil, err
	}
	if !track {
		return nil, ErrItemNotTracked
	}
	var lineID uuid.UUID
	if err := r.db.GetContext(ctx, &lineID, `
		INSERT INTO stock_opname_lines (session_id, item_id, system_qty, counted_qty, note)
		VALUES ($1, $2,
			(SELECT stock_qty FROM fnb_items WHERE id = $2), $3, $4)
		ON CONFLICT (session_id, item_id) DO UPDATE
			SET counted_qty = EXCLUDED.counted_qty, note = EXCLUDED.note
		RETURNING id`, s.ID, itemID, *req.CountedQty, strings.TrimSpace(req.Note)); err != nil {
		return nil, err
	}
	if pu := strings.TrimSpace(req.PurchaseUnit); pu != "" {
		if _, err := r.db.ExecContext(ctx,
			`UPDATE fnb_items SET purchase_unit = $3, purchase_factor = $4 WHERE id = $1 AND tenant_id = $2`,
			itemID, tenantID, pu, positiveOr1(req.PurchaseFactor)); err != nil {
			return nil, err
		}
	}
	var line OpnameLine
	err = r.db.GetContext(ctx, &line, `
		SELECT l.id, l.session_id, l.item_id, fi.name AS item_name, fi.unit,
			fi.purchase_unit, fi.purchase_factor::float8 AS purchase_factor,
			l.system_qty, l.counted_qty, l.variance, l.note
		FROM stock_opname_lines l JOIN fnb_items fi ON fi.id = l.item_id
		WHERE l.id = $1`, lineID)
	return &line, err
}

// CloseOpname menutup sesi: untuk tiap baris terisi, variance = counted - stok
// live, dan bila != 0 buat movement opname_adjust agar sistem = fisik.
func (r *Repository) CloseOpname(ctx context.Context, tenantID uuid.UUID, actorID *uuid.UUID) (*OpnameView, error) {
	settings, err := r.GetSettings(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var s OpnameSession
	if err := tx.GetContext(ctx, &s, `
		SELECT id FROM stock_opname_sessions
		WHERE tenant_id = $1 AND status = 'open' FOR UPDATE`, tenantID); err != nil {
		if err == sql.ErrNoRows {
			return nil, fmt.Errorf("tidak ada sesi opname terbuka")
		}
		return nil, err
	}

	type lineRow struct {
		ID         uuid.UUID `db:"id"`
		ItemID     uuid.UUID `db:"item_id"`
		CountedQty float64   `db:"counted_qty"`
	}
	var lines []lineRow
	if err := tx.SelectContext(ctx, &lines, `
		SELECT id, item_id, counted_qty FROM stock_opname_lines
		WHERE session_id = $1 AND counted_qty IS NOT NULL`, s.ID); err != nil {
		return nil, err
	}
	for _, ln := range lines {
		var liveQty float64
		if err := tx.GetContext(ctx, &liveQty,
			`SELECT stock_qty FROM fnb_items WHERE id = $1 AND tenant_id = $2`, ln.ItemID, tenantID); err != nil {
			return nil, err
		}
		variance := ln.CountedQty - liveQty
		if variance != 0 {
			m := Movement{
				ItemID: ln.ItemID,
				Delta:  variance,
				Reason: ReasonOpnameAdjust,
				Note:   "penyesuaian stok opname",
			}
			m.SetActor(actorID)
			refType := "opname"
			m.RefType = &refType
			sid := s.ID
			m.RefID = &sid
			if _, err := r.applyMovementTx(ctx, tx, tenantID, m, settings.AllowNegative, settings.AutoOutOfStock); err != nil {
				return nil, err
			}
		}
		if _, err := tx.ExecContext(ctx,
			`UPDATE stock_opname_lines SET variance = $2 WHERE id = $1`, ln.ID, variance); err != nil {
			return nil, err
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE stock_opname_sessions
		SET status = 'closed', closed_by = $2, closed_at = now(),
			closed_by_name = COALESCE((SELECT name FROM users WHERE id = $2), '')
		WHERE id = $1`, s.ID, actorID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	r.invalidateMenuCache(ctx, tenantID)
	// Kembalikan sesi tertutup + baris final.
	var closed OpnameSession
	if err := r.db.GetContext(ctx, &closed, `
		SELECT id, tenant_id, status, started_by, started_by_name, started_at,
			closed_by, closed_by_name, closed_at, note
		FROM stock_opname_sessions WHERE id = $1`, s.ID); err != nil {
		return nil, err
	}
	linesOut, err := r.opnameLines(ctx, s.ID)
	if err != nil {
		return nil, err
	}
	return &OpnameView{Session: closed, Lines: linesOut}, nil
}

// OpnameHistory mengembalikan sesi opname tertutup (audit) + barisnya, terbaru
// dulu. LEFT JOIN agar baris tetap muncul walau item bahan sudah dihapus.
func (r *Repository) OpnameHistory(ctx context.Context, tenantID uuid.UUID, limit int) ([]OpnameView, error) {
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	var sessions []OpnameSession
	if err := r.db.SelectContext(ctx, &sessions, `
		SELECT id, tenant_id, status, started_by, started_by_name, started_at,
			closed_by, closed_by_name, closed_at, note
		FROM stock_opname_sessions
		WHERE tenant_id = $1 AND status = 'closed'
		ORDER BY closed_at DESC NULLS LAST
		LIMIT $2`, tenantID, limit); err != nil {
		return nil, err
	}
	out := make([]OpnameView, 0, len(sessions))
	for _, s := range sessions {
		lines := []OpnameLine{}
		if err := r.db.SelectContext(ctx, &lines, `
			SELECT l.id, l.session_id, l.item_id,
				COALESCE(fi.name, '(item dihapus)') AS item_name,
				COALESCE(fi.unit, '') AS unit,
				l.system_qty, l.counted_qty, l.variance, l.note
			FROM stock_opname_lines l
			LEFT JOIN fnb_items fi ON fi.id = l.item_id
			WHERE l.session_id = $1
			ORDER BY item_name ASC`, s.ID); err != nil {
			return nil, err
		}
		out = append(out, OpnameView{Session: s, Lines: lines})
	}
	return out, nil
}

// CancelOpname membatalkan sesi terbuka tanpa penyesuaian stok.
func (r *Repository) CancelOpname(ctx context.Context, tenantID uuid.UUID, actorID *uuid.UUID) error {
	res, err := r.db.ExecContext(ctx, `
		UPDATE stock_opname_sessions
		SET status = 'cancelled', closed_by = $2, closed_at = now(),
			closed_by_name = COALESCE((SELECT name FROM users WHERE id = $2), '')
		WHERE tenant_id = $1 AND status = 'open'`, tenantID, actorID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return fmt.Errorf("tidak ada sesi opname terbuka")
	}
	return nil
}

// ---------- Hook checkout (dipakai modul sales) ----------

// moduleStateTx membaca setelan + status plan tenant dalam tx.
func (r *Repository) moduleStateTx(ctx context.Context, tx *sqlx.Tx, tenantID uuid.UUID) (moduleState, error) {
	var m moduleState
	err := tx.GetContext(ctx, &m, moduleStateSQL, tenantID)
	return m, err
}

// ApplySaleTx memotong stok item terlacak pada sebuah sales order (idempoten via
// unique ref). Dipanggil saat order lunas/selesai. allowNegative dipaksa true agar
// tak menggagalkan order yang sudah dibayar (pre-check stok minus di add-item).
func (r *Repository) ApplySaleTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID, actorID *uuid.UUID) error {
	var tenantID uuid.UUID
	if err := tx.GetContext(ctx, &tenantID,
		`SELECT tenant_id FROM sales_orders WHERE id = $1`, orderID); err != nil {
		if err == sql.ErrNoRows {
			return nil
		}
		return err
	}
	st, err := r.moduleStateTx(ctx, tx, tenantID)
	if err != nil {
		return err
	}
	if !st.active() {
		return nil
	}
	type line struct {
		ItemID uuid.UUID `db:"fnb_item_id"`
		Qty    float64   `db:"qty"`
	}
	var lines []line
	if err := tx.SelectContext(ctx, &lines, `
		SELECT fnb_item_id, SUM(quantity)::numeric AS qty
		FROM sales_order_items
		WHERE sales_order_id = $1 AND fnb_item_id IS NOT NULL
		GROUP BY fnb_item_id`, orderID); err != nil {
		return err
	}
	// Agregasi kebutuhan stok riil per item_id: menu ber-resep → bahan bakunya;
	// selain itu → item jual sendiri. Agregasi WAJIB agar bahan yang dipakai
	// beberapa menu tak ke-skip oleh idempotensi (satu movement per item/order).
	demand := map[uuid.UUID]float64{}
	for _, ln := range lines {
		if ln.Qty == 0 {
			continue
		}
		rlines, err := r.activeRecipeLinesTx(ctx, tx, tenantID, ln.ItemID)
		if err != nil {
			return err
		}
		if rlines != nil {
			for _, rl := range rlines {
				demand[rl.IngredientID] += rl.Qty * ln.Qty
			}
			continue
		}
		demand[ln.ItemID] += ln.Qty
	}
	// Efek stok pilihan opsi menu (mis. Cup → 1 pcs cup 14oz) dari snapshot
	// metadata.options baris order × qty baris.
	type optLine struct {
		IngredientID uuid.UUID `db:"ingredient_id"`
		Qty          float64   `db:"qty"`
		Unit         string    `db:"unit"`
		LineQty      float64   `db:"line_qty"`
	}
	var opts []optLine
	if err := tx.SelectContext(ctx, &opts, `
		SELECT ocs.ingredient_id, ocs.qty, ocs.unit, soi.quantity::numeric AS line_qty
		FROM sales_order_items soi
		CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(soi.metadata->'options') = 'array'
			THEN soi.metadata->'options' ELSE '[]'::jsonb END) o
		JOIN option_choice_stock ocs ON ocs.choice_id::text = o->>'choice_id'
		JOIN fnb_items fi ON fi.id = ocs.ingredient_id AND fi.tenant_id = $2
		WHERE soi.sales_order_id = $1 AND soi.quantity > 0`, orderID, tenantID); err != nil {
		return err
	}
	for _, o := range opts {
		demand[o.IngredientID] += convertToBase(o.Qty, o.Unit) * o.LineQty
	}
	refType := "sales_order"
	for itemID, qty := range demand {
		if qty <= 0 {
			continue
		}
		m := Movement{ItemID: itemID, Delta: -qty, Reason: ReasonSale, RefType: &refType, RefID: &orderID}
		m.SetActor(actorID)
		if _, err := r.applyMovementTx(ctx, tx, tenantID, m, true, st.AutoOutOfStock); err != nil {
			return err
		}
	}
	return nil
}

// ReturnSaleTx mengembalikan stok yang telah terpotong untuk sebuah sales order
// (mis. saat order dihapus). Hanya item yang benar-benar punya movement 'sale'
// yang dikembalikan; idempoten via unique ref 'void_return'.
func (r *Repository) ReturnSaleTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID, actorID *uuid.UUID) error {
	var tenantID uuid.UUID
	if err := tx.GetContext(ctx, &tenantID,
		`SELECT tenant_id FROM sales_orders WHERE id = $1`, orderID); err != nil {
		if err == sql.ErrNoRows {
			return nil
		}
		return err
	}
	st, err := r.moduleStateTx(ctx, tx, tenantID)
	if err != nil {
		return err
	}
	if !st.active() {
		return nil
	}
	type line struct {
		ItemID uuid.UUID `db:"item_id"`
		Qty    float64   `db:"qty"`
		Cost   float64   `db:"cost"`
	}
	var lines []line
	// Jumlah yang dijual = -SUM(delta) pada movement 'sale' order ini; HPP retur
	// = rata-rata unit_cost saat dijual (agar HPP bersih order void = 0).
	if err := tx.SelectContext(ctx, &lines, `
		SELECT item_id, -SUM(delta)::numeric AS qty,
			COALESCE(SUM(-delta * unit_cost) / NULLIF(SUM(-delta) FILTER (WHERE unit_cost IS NOT NULL), 0), 0)::numeric AS cost
		FROM stock_movements
		WHERE tenant_id = $1 AND ref_type = 'sales_order' AND ref_id = $2 AND reason = 'sale'
		GROUP BY item_id`, tenantID, orderID); err != nil {
		return err
	}
	refType := "sales_order"
	for _, ln := range lines {
		if ln.Qty <= 0 {
			continue
		}
		m := Movement{ItemID: ln.ItemID, Delta: ln.Qty, Reason: ReasonVoidReturn, RefType: &refType, RefID: &orderID}
		if ln.Cost > 0 {
			c := ln.Cost
			m.UnitCost = &c
		}
		m.SetActor(actorID)
		if _, err := r.applyMovementTx(ctx, tx, tenantID, m, true, st.AutoOutOfStock); err != nil {
			return err
		}
	}
	return nil
}

// ApplyBookingItemSaleTx memotong stok untuk satu baris F&B yang ditambahkan ke
// booking (ref order_item unik → idempoten per baris). allowNegative dipaksa true
// (F&B booking dilayani langsung; pre-check di sisi pemanggil bila perlu).
func (r *Repository) ApplyBookingItemSaleTx(ctx context.Context, tx *sqlx.Tx, tenantID, orderItemID, fnbItemID uuid.UUID, qty float64, actorID *uuid.UUID) error {
	if qty <= 0 {
		return nil
	}
	st, err := r.moduleStateTx(ctx, tx, tenantID)
	if err != nil {
		return err
	}
	if !st.active() {
		return nil
	}
	refType := "order_item"
	// Agregasi kebutuhan per item (resep/item jual + efek opsi) → satu movement
	// per item per baris (idempotensi ref order_item).
	demand := map[uuid.UUID]float64{}
	// Menu ber-resep → potong bahan baku; selain itu → item jual sendiri.
	rlines, err := r.activeRecipeLinesTx(ctx, tx, tenantID, fnbItemID)
	if err != nil {
		return err
	}
	if rlines != nil {
		for _, rl := range rlines {
			demand[rl.IngredientID] += rl.Qty * qty
		}
	} else {
		demand[fnbItemID] += qty
	}
	// Efek stok pilihan opsi (mis. Cup → 1 cup 14oz) dari metadata.options baris.
	type optLine struct {
		IngredientID uuid.UUID `db:"ingredient_id"`
		Qty          float64   `db:"qty"`
		Unit         string    `db:"unit"`
	}
	var opts []optLine
	if err := tx.SelectContext(ctx, &opts, `
		SELECT ocs.ingredient_id, ocs.qty, ocs.unit
		FROM order_items oi
		CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(oi.metadata->'options') = 'array'
			THEN oi.metadata->'options' ELSE '[]'::jsonb END) o
		JOIN option_choice_stock ocs ON ocs.choice_id::text = o->>'choice_id'
		JOIN fnb_items fi ON fi.id = ocs.ingredient_id AND fi.tenant_id = $2
		WHERE oi.id = $1`, orderItemID, tenantID); err != nil {
		return err
	}
	for _, o := range opts {
		demand[o.IngredientID] += convertToBase(o.Qty, o.Unit) * qty
	}
	for itemID, need := range demand {
		if need <= 0 {
			continue
		}
		m := Movement{ItemID: itemID, Delta: -need, Reason: ReasonSale, RefType: &refType, RefID: &orderItemID}
		m.SetActor(actorID)
		if _, err := r.applyMovementTx(ctx, tx, tenantID, m, true, st.AutoOutOfStock); err != nil {
			return err
		}
	}
	return nil
}

// ReturnBookingSaleTx mengembalikan seluruh stok F&B yang terpotong untuk sebuah
// booking (dijumlahkan per item dari movement 'sale' baris order_item milik
// booking). Idempoten via ref booking + reason void_return.
func (r *Repository) ReturnBookingSaleTx(ctx context.Context, tx *sqlx.Tx, tenantID, bookingID uuid.UUID, actorID *uuid.UUID) error {
	st, err := r.moduleStateTx(ctx, tx, tenantID)
	if err != nil {
		return err
	}
	if !st.active() {
		return nil
	}
	type line struct {
		ItemID uuid.UUID `db:"item_id"`
		Qty    float64   `db:"qty"`
	}
	var lines []line
	if err := tx.SelectContext(ctx, &lines, `
		SELECT sm.item_id, -SUM(sm.delta)::numeric AS qty
		FROM stock_movements sm
		JOIN order_items oi ON oi.id = sm.ref_id
		WHERE sm.tenant_id = $1 AND sm.ref_type = 'order_item' AND sm.reason IN ('sale', 'void_return')
		  AND oi.booking_id = $2
		GROUP BY sm.item_id`, tenantID, bookingID); err != nil {
		return err
	}
	refType := "booking"
	for _, ln := range lines {
		if ln.Qty <= 0 {
			continue
		}
		m := Movement{ItemID: ln.ItemID, Delta: ln.Qty, Reason: ReasonVoidReturn, RefType: &refType, RefID: &bookingID}
		m.SetActor(actorID)
		if _, err := r.applyMovementTx(ctx, tx, tenantID, m, true, st.AutoOutOfStock); err != nil {
			return err
		}
	}
	return nil
}

// ReturnBookingItemTx mengembalikan sebagian (fraction 0..1) stok bersih yang
// terpotong untuk satu baris order_item booking - dipakai saat pesanan
// dikurangi/dihapus dari rincian. Dicatat ber-ref order_item + void_return,
// sehingga ReturnBookingSaleTx (batal booking) menghitung bersih & tak dobel.
func (r *Repository) ReturnBookingItemTx(ctx context.Context, tx *sqlx.Tx, tenantID, orderItemID uuid.UUID, fraction float64, actorID *uuid.UUID) error {
	if fraction <= 0 {
		return nil
	}
	if fraction > 1 {
		fraction = 1
	}
	st, err := r.moduleStateTx(ctx, tx, tenantID)
	if err != nil {
		return err
	}
	if !st.active() {
		return nil
	}
	type line struct {
		ItemID uuid.UUID `db:"item_id"`
		Qty    float64   `db:"qty"`
	}
	var lines []line
	if err := tx.SelectContext(ctx, &lines, `
		SELECT sm.item_id, -SUM(sm.delta)::numeric AS qty
		FROM stock_movements sm
		WHERE sm.tenant_id = $1 AND sm.ref_type = 'order_item' AND sm.ref_id = $2
		  AND sm.reason IN ('sale', 'void_return')
		GROUP BY sm.item_id`, tenantID, orderItemID); err != nil {
		return err
	}
	refType := "order_item"
	for _, ln := range lines {
		q := ln.Qty * fraction
		if q <= 0 {
			continue
		}
		m := Movement{ItemID: ln.ItemID, Delta: q, Reason: ReasonVoidReturn, RefType: &refType, RefID: &orderItemID}
		m.SetActor(actorID)
		if _, err := r.applyMovementTx(ctx, tx, tenantID, m, true, st.AutoOutOfStock); err != nil {
			return err
		}
	}
	return nil
}

// ---------- Pre-check ketersediaan (blokir stok minus di add-item) ----------

// CheckAvailable memastikan penambahan `qty` item tak melewati stok bila tenant
// melarang stok minus. Aman dipanggil untuk item apa pun: no-op bila modul mati,
// item tak ditemukan/tak dilacak, atau tenant mengizinkan stok minus.
func (r *Repository) CheckAvailable(ctx context.Context, tenantID, fnbItemID uuid.UUID, qty float64) error {
	if qty <= 0 {
		return nil
	}
	var st moduleState
	if err := r.db.GetContext(ctx, &st, moduleStateSQL, tenantID); err != nil {
		return nil // gagal baca setelan → jangan blokir operasional
	}
	// Inert bila modul off ATAU plan tak mendukung ATAU stok minus diizinkan.
	if !st.active() || st.AllowNegative {
		return nil
	}
	// Menu ber-resep → cek tiap bahan cukup untuk `qty` porsi.
	var recipeID uuid.UUID
	var yield float64
	err := r.db.QueryRowxContext(ctx, `
		SELECT id, yield_qty FROM recipes
		WHERE tenant_id = $1 AND item_id = $2 AND is_active`, tenantID, fnbItemID).Scan(&recipeID, &yield)
	if err == nil {
		if yield <= 0 {
			yield = 1
		}
		rows := []struct {
			Qty      float64 `db:"qty"`
			Unit     string  `db:"unit"`
			IngUnit  string  `db:"ingredient_unit"`
			StockQty float64 `db:"stock_qty"`
			Name     string  `db:"name"`
		}{}
		if err := r.db.SelectContext(ctx, &rows, `
			SELECT rl.qty, rl.unit, fi.unit AS ingredient_unit, fi.stock_qty, fi.name
			FROM recipe_lines rl JOIN fnb_items fi ON fi.id = rl.ingredient_id
			WHERE rl.recipe_id = $1`, recipeID); err != nil {
			return nil
		}
		for _, rl := range rows {
			needBase := convertToBase(rl.Qty, rl.Unit) / yield * qty
			stockBase := convertToBase(rl.StockQty, rl.IngUnit)
			if stockBase < needBase {
				return fmt.Errorf("%w: bahan %s kurang", ErrInsufficientStock, rl.Name)
			}
		}
		return nil
	}
	if err != sql.ErrNoRows {
		return nil // gagal baca resep → jangan blokir operasional
	}

	var row struct {
		Track bool    `db:"track_stock"`
		Qty   float64 `db:"stock_qty"`
	}
	if err := r.db.GetContext(ctx, &row, `
		SELECT track_stock, stock_qty FROM fnb_items WHERE id = $1 AND tenant_id = $2`,
		fnbItemID, tenantID); err != nil {
		return nil
	}
	if row.Track && row.Qty < qty {
		return ErrInsufficientStock
	}
	return nil
}

// rememberPurchaseUnitTx menyimpan satuan beli terakhir yg dipakai (preferensi
// input). Label kosong → abaikan; faktor <= 0 → 1.
func rememberPurchaseUnitTx(ctx context.Context, tx *sqlx.Tx, tenantID, itemID uuid.UUID, label string, factor float64) error {
	label = strings.TrimSpace(label)
	if label == "" {
		return nil
	}
	if factor <= 0 {
		factor = 1
	}
	_, err := tx.ExecContext(ctx,
		`UPDATE fnb_items SET purchase_unit = $3, purchase_factor = $4 WHERE id = $1 AND tenant_id = $2`,
		itemID, tenantID, label, factor)
	return err
}

// insertPurchaseExpenseTx mencatat restock sebagai pembelian di tabel expenses.
func insertPurchaseExpenseTx(ctx context.Context, tx *sqlx.Tx, tenantID, itemID uuid.UUID, actorID *uuid.UUID, req AdjustReq) (uuid.UUID, error) {
	p := req.Purchase
	var item struct {
		Name string `db:"name"`
		Unit string `db:"unit"`
	}
	if err := tx.GetContext(ctx, &item, `SELECT name, COALESCE(unit, '') AS unit FROM fnb_items WHERE id = $1 AND tenant_id = $2`, itemID, tenantID); err != nil {
		return uuid.Nil, err
	}
	amount := p.Amount
	if amount <= 0 {
		amount = int64(math.Round(req.Delta * req.UnitCost))
	}
	if amount <= 0 {
		return uuid.Nil, fmt.Errorf("total pembelian harus lebih dari 0")
	}
	method := strings.TrimSpace(p.PaymentMethod)
	if method == "" {
		method = "Cash"
	}
	qty := strconv.FormatFloat(req.Delta, 'f', -1, 64)
	if f := req.PurchaseFactor; f > 1 && strings.TrimSpace(req.PurchaseUnit) != "" {
		qty = strconv.FormatFloat(req.Delta/f, 'f', -1, 64) + " " + strings.TrimSpace(req.PurchaseUnit)
	} else if item.Unit != "" {
		qty += " " + item.Unit
	}
	notes := "Stok masuk " + qty
	if n := strings.TrimSpace(req.Note); n != "" {
		notes += " - " + n
	}
	id := uuid.New()
	_, err := tx.ExecContext(ctx, `
		INSERT INTO expenses (id, tenant_id, title, category, amount, expense_date, payment_method,
			vendor, notes, receipt_url, created_by_user_id, source)
		VALUES ($1,$2,$3,'Pembelian stok',$4,NOW(),$5,$6,$7,$8,$9,'inventory_restock')`,
		id, tenantID, "Pembelian stok: "+item.Name, amount, method,
		strings.TrimSpace(p.Vendor), notes, strings.TrimSpace(p.ReceiptURL), actorID)
	return id, err
}

// DeleteIngredient menghapus bahan baku. Ditolak bila masih dipakai resep
// (ErrIngredientInUse + daftar menu). Tanpa riwayat mutasi → hapus permanen;
// ada riwayat → diarsipkan (kind='archived', tak dilacak, tersembunyi) agar
// HPP penjualan lampau yang dihitung dari ledger tetap utuh.
func (r *Repository) DeleteIngredient(ctx context.Context, tenantID, itemID uuid.UUID) (archived bool, menus []string, err error) {
	var sellable bool
	if err := r.db.GetContext(ctx, &sellable,
		`SELECT is_sellable FROM fnb_items WHERE id = $1 AND tenant_id = $2`, itemID, tenantID); err != nil {
		if err == sql.ErrNoRows {
			return false, nil, fmt.Errorf("bahan tidak ditemukan")
		}
		return false, nil, err
	}
	if sellable {
		return false, nil, fmt.Errorf("item ini menu/produk - hapus dari halaman Menu")
	}
	if err := r.db.SelectContext(ctx, &menus, `
		SELECT DISTINCT fi.name FROM recipe_lines rl
		JOIN recipes rc ON rc.id = rl.recipe_id
		JOIN fnb_items fi ON fi.id = rc.item_id
		WHERE rl.ingredient_id = $1 AND rc.tenant_id = $2
		ORDER BY fi.name`, itemID, tenantID); err != nil {
		return false, nil, err
	}
	if len(menus) > 0 {
		return false, menus, ErrIngredientInUse
	}
	var moves int
	if err := r.db.GetContext(ctx, &moves,
		`SELECT COUNT(*) FROM stock_movements WHERE item_id = $1 AND tenant_id = $2`, itemID, tenantID); err != nil {
		return false, nil, err
	}
	if moves == 0 {
		_, err = r.db.ExecContext(ctx, `DELETE FROM fnb_items WHERE id = $1 AND tenant_id = $2`, itemID, tenantID)
	} else {
		archived = true
		_, err = r.db.ExecContext(ctx, `UPDATE fnb_items SET kind = 'archived', track_stock = false, is_available = false
			WHERE id = $1 AND tenant_id = $2`, itemID, tenantID)
	}
	if err == nil {
		r.invalidateMenuCache(ctx, tenantID)
	}
	return archived, nil, err
}

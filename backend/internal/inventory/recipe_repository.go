package inventory

import (
	"context"
	"database/sql"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// activeRecipeLinesTx mengambil baris resep AKTIF item dalam tx. nil bila item
// tak punya resep aktif (→ perlakuan stock-based Fase 1).
func (r *Repository) activeRecipeLinesTx(ctx context.Context, tx *sqlx.Tx, tenantID, itemID uuid.UUID) ([]RecipeLine, error) {
	var rec struct {
		ID    uuid.UUID `db:"id"`
		Yield float64   `db:"yield_qty"`
	}
	err := tx.GetContext(ctx, &rec, `
		SELECT id, yield_qty FROM recipes
		WHERE tenant_id = $1 AND item_id = $2 AND is_active`, tenantID, itemID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	lines := []RecipeLine{}
	if err := tx.SelectContext(ctx, &lines, `
		SELECT rl.ingredient_id, rl.qty, rl.unit,
			fi.unit AS ingredient_unit
		FROM recipe_lines rl
		JOIN fnb_items fi ON fi.id = rl.ingredient_id
		WHERE rl.recipe_id = $1`, rec.ID); err != nil {
		return nil, err
	}
	// Normalkan qty menjadi per-porsi (bagi yield) dalam satuan bahan (base).
	yield := rec.Yield
	if yield <= 0 {
		yield = 1
	}
	for i := range lines {
		// Kebutuhan per porsi dalam satuan DASAR bahan.
		lines[i].Qty = convertToBase(lines[i].Qty, lines[i].Unit) / yield
		lines[i].Unit = baseUnitOf(lines[i].IngredientUnit)
	}
	return lines, nil
}

// ---------- Recipe CRUD ----------

// GetRecipe mengambil resep item (+ baris + info bahan). nil bila item tak ber-resep.
func (r *Repository) GetRecipe(ctx context.Context, tenantID, itemID uuid.UUID) (*Recipe, error) {
	var rec Recipe
	err := r.db.GetContext(ctx, &rec, `
		SELECT id, item_id, is_active, yield_qty, note
		FROM recipes WHERE tenant_id = $1 AND item_id = $2`, tenantID, itemID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	lines, err := r.recipeLines(ctx, r.db, rec.ID)
	if err != nil {
		return nil, err
	}
	rec.Lines = lines
	rec.Portions = portionsFromLines(rec.YieldQty, lines)
	rec.HPPPerPortion = hppFromLines(rec.YieldQty, lines)
	rec.BottleneckName = bottleneckFromLines(rec.YieldQty, lines)
	var price float64
	if err := r.db.GetContext(ctx, &price,
		`SELECT price FROM fnb_items WHERE id = $1 AND tenant_id = $2`, itemID, tenantID); err == nil {
		rec.ItemPrice = int(price)
	}
	return &rec, nil
}

// bottleneckFromLines mengembalikan nama bahan yang paling membatasi porsi.
func bottleneckFromLines(yield float64, lines []RecipeLine) string {
	if yield <= 0 {
		yield = 1
	}
	name := ""
	min := -1.0
	for _, ln := range lines {
		needBase := convertToBase(ln.Qty, ln.Unit) / yield
		if needBase <= 0 {
			continue
		}
		stockBase := convertToBase(ln.StockQty, ln.IngredientUnit)
		portions := stockBase / needBase
		if min < 0 || portions < min {
			min = portions
			name = ln.IngredientName
		}
	}
	return name
}

// recipeLines memuat baris resep + snapshot info bahan (nama/satuan/stok/cost).
func (r *Repository) recipeLines(ctx context.Context, q sqlx.QueryerContext, recipeID uuid.UUID) ([]RecipeLine, error) {
	lines := []RecipeLine{}
	err := sqlx.SelectContext(ctx, q, &lines, `
		SELECT rl.id, rl.recipe_id, rl.ingredient_id, rl.qty, rl.unit, rl.note,
			fi.name AS ingredient_name, fi.unit AS ingredient_unit,
			fi.stock_qty, fi.cost_price
		FROM recipe_lines rl
		JOIN fnb_items fi ON fi.id = rl.ingredient_id
		WHERE rl.recipe_id = $1
		ORDER BY fi.name ASC`, recipeID)
	return lines, err
}

// portionsFromLines menghitung "cukup untuk N porsi" = min(floor(stok/kebutuhan)).
// Kebutuhan per porsi = convertToBase(qty,unit) / yield. -1 bila tanpa bahan.
func portionsFromLines(yield float64, lines []RecipeLine) float64 {
	if yield <= 0 {
		yield = 1
	}
	if len(lines) == 0 {
		return -1
	}
	min := -1.0
	for _, ln := range lines {
		needBase := convertToBase(ln.Qty, ln.Unit) / yield
		if needBase <= 0 {
			continue
		}
		stockBase := convertToBase(ln.StockQty, ln.IngredientUnit)
		portions := stockBase / needBase
		if min < 0 || portions < min {
			min = portions
		}
	}
	if min < 0 {
		return -1
	}
	// floor ke bilangan bulat porsi.
	return float64(int64(min))
}

// hppFromLines = Σ (kebutuhan_base per porsi × cost per satuan dasar bahan).
// cost_price bahan disimpan per satuan STOK bahan; stok bahan disimpan dalam
// satuan dasar (lihat CreateIngredient) → cost_price sudah per satuan dasar.
func hppFromLines(yield float64, lines []RecipeLine) float64 {
	if yield <= 0 {
		yield = 1
	}
	total := 0.0
	for _, ln := range lines {
		needBase := convertToBase(ln.Qty, ln.Unit) / yield
		total += needBase * ln.CostPrice
	}
	return total
}

// UpsertRecipe membuat/memperbarui resep item beserta barisnya (replace).
func (r *Repository) UpsertRecipe(ctx context.Context, tenantID, itemID uuid.UUID, req UpsertRecipeReq) (*Recipe, error) {
	// Validasi item jual milik tenant.
	var sellable bool
	if err := r.db.GetContext(ctx, &sellable,
		`SELECT is_sellable FROM fnb_items WHERE id = $1 AND tenant_id = $2`, itemID, tenantID); err != nil {
		if err == sql.ErrNoRows {
			return nil, fmt.Errorf("item tidak ditemukan")
		}
		return nil, err
	}
	if !sellable {
		return nil, fmt.Errorf("hanya item jual yang boleh punya resep")
	}
	if len(req.Lines) == 0 {
		return nil, fmt.Errorf("resep minimal punya satu bahan")
	}

	yield := 1.0
	if req.YieldQty != nil && *req.YieldQty > 0 {
		yield = *req.YieldQty
	}
	isActive := true
	if req.IsActive != nil {
		isActive = *req.IsActive
	}

	// Validasi tiap bahan: milik tenant, dilacak, bukan item ber-resep (anti sub-recipe),
	// satuan resep sekeluarga dgn satuan bahan.
	type ingRow struct {
		Track bool   `db:"track_stock"`
		Unit  string `db:"unit"`
	}
	seen := map[uuid.UUID]bool{}
	parsed := make([]struct {
		id   uuid.UUID
		qty  float64
		unit string
		note string
	}, 0, len(req.Lines))
	for _, ln := range req.Lines {
		ingID, err := uuid.Parse(strings.TrimSpace(ln.IngredientID))
		if err != nil {
			return nil, fmt.Errorf("ingredient_id invalid")
		}
		if ingID == itemID {
			return nil, fmt.Errorf("item tidak boleh jadi bahan bagi dirinya sendiri")
		}
		if seen[ingID] {
			return nil, fmt.Errorf("bahan duplikat dalam resep")
		}
		seen[ingID] = true
		if ln.Qty <= 0 {
			return nil, fmt.Errorf("qty bahan harus > 0")
		}
		var ing ingRow
		if err := r.db.GetContext(ctx, &ing,
			`SELECT track_stock, unit FROM fnb_items WHERE id = $1 AND tenant_id = $2`, ingID, tenantID); err != nil {
			if err == sql.ErrNoRows {
				return nil, fmt.Errorf("bahan tidak ditemukan")
			}
			return nil, err
		}
		// Anti sub-recipe: bahan tak boleh punya resep aktif.
		var hasRecipe bool
		if err := r.db.GetContext(ctx, &hasRecipe,
			`SELECT EXISTS(SELECT 1 FROM recipes WHERE tenant_id = $1 AND item_id = $2 AND is_active)`,
			tenantID, ingID); err != nil {
			return nil, err
		}
		if hasRecipe {
			return nil, fmt.Errorf("bahan tidak boleh item yang punya resep (sub-resep belum didukung)")
		}
		unit := strings.TrimSpace(ln.Unit)
		if unit == "" {
			unit = ing.Unit
		}
		if !sameFamily(unit, ing.Unit) {
			return nil, fmt.Errorf("satuan %q tidak sekeluarga dengan satuan bahan %q", unit, ing.Unit)
		}
		parsed = append(parsed, struct {
			id   uuid.UUID
			qty  float64
			unit string
			note string
		}{ingID, ln.Qty, unit, strings.TrimSpace(ln.Note)})
	}

	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var recipeID uuid.UUID
	if err := tx.GetContext(ctx, &recipeID, `
		INSERT INTO recipes (tenant_id, item_id, is_active, yield_qty, note)
		VALUES ($1,$2,$3,$4,$5)
		ON CONFLICT (tenant_id, item_id) DO UPDATE
			SET is_active = EXCLUDED.is_active, yield_qty = EXCLUDED.yield_qty,
				note = EXCLUDED.note, updated_at = now()
		RETURNING id`, tenantID, itemID, isActive, yield, strings.TrimSpace(req.Note)); err != nil {
		return nil, err
	}
	// Menu ber-resep aktif tak melacak stok sendiri (stok = turunan bahan baku).
	// Matikan track_stock item komposit agar tak muncul di layar Stok & tak
	// terpotong ganda. Nonaktifkan resep → biarkan owner set ulang manual.
	if isActive {
		// Barang jadi yang diubah jadi menu resep: nolkan sisa stok lewat mutasi
		// agar tercatat di kartu stok & angka lama tak muncul lagi bila kelak
		// dilacak ulang sebagai barang jadi.
		var leftover float64
		if err := tx.GetContext(ctx, &leftover,
			`SELECT CASE WHEN track_stock THEN stock_qty ELSE 0 END FROM fnb_items WHERE id = $1 AND tenant_id = $2`,
			itemID, tenantID); err != nil {
			return nil, err
		}
		if leftover != 0 {
			m := Movement{ItemID: itemID, Delta: -leftover, Reason: ReasonManual, Note: "Diubah jadi menu resep - sisa stok dinolkan"}
			if _, err := r.applyMovementTx(ctx, tx, tenantID, m, true, false); err != nil {
				return nil, err
			}
		}
		if _, err := tx.ExecContext(ctx,
			`UPDATE fnb_items SET track_stock = false WHERE id = $1 AND tenant_id = $2`,
			itemID, tenantID); err != nil {
			return nil, err
		}
	}
	// Replace lines.
	if _, err := tx.ExecContext(ctx, `DELETE FROM recipe_lines WHERE recipe_id = $1`, recipeID); err != nil {
		return nil, err
	}
	for _, p := range parsed {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO recipe_lines (recipe_id, ingredient_id, qty, unit, note)
			VALUES ($1,$2,$3,$4,$5)`, recipeID, p.id, p.qty, p.unit, p.note); err != nil {
			return nil, err
		}
		// Pastikan bahan dilacak stok (deduksi tak bermakna bila tidak).
		if _, err := tx.ExecContext(ctx,
			`UPDATE fnb_items SET track_stock = true WHERE id = $1 AND tenant_id = $2 AND NOT track_stock`,
			p.id, tenantID); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	r.invalidateMenuCache(ctx, tenantID)
	return r.GetRecipe(ctx, tenantID, itemID)
}

// DeleteRecipe menghapus resep item (kembali ke stock-based).
func (r *Repository) DeleteRecipe(ctx context.Context, tenantID, itemID uuid.UUID) error {
	res, err := r.db.ExecContext(ctx,
		`DELETE FROM recipes WHERE tenant_id = $1 AND item_id = $2`, tenantID, itemID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return fmt.Errorf("resep tidak ditemukan")
	}
	r.invalidateMenuCache(ctx, tenantID)
	return nil
}

// ListRecipeMenus = daftar menu ber-resep aktif + porsi efektif & HPP per porsi,
// untuk section "Menu berbasis resep" di layar Stok.
func (r *Repository) ListRecipeMenus(ctx context.Context, tenantID uuid.UUID) ([]RecipeMenu, error) {
	rows := []struct {
		ItemID          uuid.UUID `db:"item_id"`
		Name            string    `db:"name"`
		Category        string    `db:"category"`
		Yield           float64   `db:"yield_qty"`
		Qty             float64   `db:"qty"`
		Unit            string    `db:"unit"`
		IngUnit         string    `db:"ingredient_unit"`
		StockQty        float64   `db:"stock_qty"`
		Cost            float64   `db:"cost_price"`
		Name2Ingredient string    `db:"ingredient_name"`
		Price           float64   `db:"price"`
		IngredientID    uuid.UUID `db:"ingredient_id"`
	}{}
	if err := r.db.SelectContext(ctx, &rows, `
		SELECT r.item_id, fi.name, fi.category, fi.price, r.yield_qty,
			rl.qty, rl.unit, ing.unit AS ingredient_unit, ing.stock_qty, ing.cost_price,
			ing.name AS ingredient_name, rl.ingredient_id
		FROM recipes r
		JOIN fnb_items fi ON fi.id = r.item_id
		JOIN recipe_lines rl ON rl.recipe_id = r.id
		JOIN fnb_items ing ON ing.id = rl.ingredient_id
		WHERE r.tenant_id = $1 AND r.is_active
		ORDER BY fi.name`, tenantID); err != nil {
		return nil, err
	}
	type agg struct {
		menu   RecipeMenu
		minP   float64
		hasMin bool
		bnName string
	}
	order := []uuid.UUID{}
	m := map[uuid.UUID]*agg{}
	for _, row := range rows {
		a, ok := m[row.ItemID]
		if !ok {
			a = &agg{menu: RecipeMenu{ItemID: row.ItemID, Name: row.Name, Category: row.Category, Portions: -1, ItemPrice: int(row.Price)}}
			m[row.ItemID] = a
			order = append(order, row.ItemID)
		}
		yield := row.Yield
		if yield <= 0 {
			yield = 1
		}
		needBase := convertToBase(row.Qty, row.Unit) / yield
		a.menu.LineCount++
		a.menu.IngredientIDs = append(a.menu.IngredientIDs, row.IngredientID)
		a.menu.HPPPerPortion += needBase * row.Cost
		if needBase > 0 {
			stockBase := convertToBase(row.StockQty, row.IngUnit)
			p := stockBase / needBase
			if !a.hasMin || p < a.minP {
				a.minP = p
				a.hasMin = true
				a.bnName = row.Name2Ingredient
			}
		}
	}
	out := make([]RecipeMenu, 0, len(order))
	for _, id := range order {
		a := m[id]
		if a.hasMin {
			a.menu.Portions = float64(int64(a.minP))
			a.menu.BottleneckName = a.bnName
		}
		out = append(out, a.menu)
	}
	return out, nil
}

// ---------- Ingredient (bahan baku = fnb_items is_sellable=false) ----------

// CreateIngredient membuat bahan baku baru sebagai fnb_item non-jual terlacak.
func (r *Repository) CreateIngredient(ctx context.Context, tenantID uuid.UUID, actorID *uuid.UUID, req CreateIngredientReq) (Item, error) {
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return Item{}, fmt.Errorf("nama bahan wajib diisi")
	}
	unit := strings.TrimSpace(req.Unit)
	if unit == "" {
		unit = "g"
	}
	// Simpan dalam satuan dasar keluarga (mis. input kg → base g).
	baseUnit := baseUnitOf(unit)

	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return Item{}, err
	}
	defer tx.Rollback()

	var itemID uuid.UUID
	if err := tx.GetContext(ctx, &itemID, `
		INSERT INTO fnb_items
			(tenant_id, name, category, price, is_available, kind, unit,
			 track_stock, stock_qty, low_stock_threshold, cost_price, is_sellable,
			 purchase_unit, purchase_factor)
		VALUES ($1,$2,'Bahan Baku',0,true,$3,$4,true,0,$5,$6,false,$7,$8)
		RETURNING id`,
		tenantID, name, KindIngredient, baseUnit, req.LowStockThreshold, req.CostPrice,
		strings.TrimSpace(req.PurchaseUnit), positiveOr1(req.PurchaseFactor)); err != nil {
		return Item{}, err
	}
	// Stok awal via movement restock (konversi ke base).
	if req.InitialQty > 0 {
		delta := convertToBase(req.InitialQty, unit)
		m := Movement{ItemID: itemID, Delta: delta, Reason: ReasonRestock, Note: "stok awal bahan"}
		m.SetActor(actorID)
		if req.CostPrice > 0 {
			// cost per base = cost input / faktor.
			cb := req.CostPrice / unitInfo(unit).factor
			m.UnitCost = &cb
		}
		if _, err := r.applyMovementTx(ctx, tx, tenantID, m, true, false); err != nil {
			return Item{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return Item{}, err
	}
	return r.getItemByID(ctx, tenantID, itemID)
}

// UpdateIngredient mengubah konfigurasi bahan baku (nama, satuan, cost, ambang).
// Guard ganti satuan: bila keluarga berubah (mis. pcs → g), tolak jika bahan
// sudah punya mutasi stok atau sudah dipakai di baris resep - karena stok
// tersimpan dalam satuan dasar keluarga lama. Ganti dalam keluarga sama
// (mis. g → kg) selalu boleh: hanya satuan tampilan yang berubah.
func (r *Repository) UpdateIngredient(ctx context.Context, tenantID, itemID uuid.UUID, req UpdateIngredientReq) (Item, error) {
	cur, err := r.getItemByID(ctx, tenantID, itemID)
	if err != nil {
		return Item{}, err
	}
	if cur.Kind != KindIngredient {
		return Item{}, fmt.Errorf("item ini bukan bahan baku")
	}

	name := cur.Name
	if req.Name != nil {
		if n := strings.TrimSpace(*req.Name); n != "" {
			name = n
		}
	}

	unit := cur.Unit
	if req.Unit != nil {
		newUnit := baseUnitOf(strings.TrimSpace(*req.Unit))
		if newUnit == "" {
			newUnit = cur.Unit
		}
		if !sameFamily(newUnit, cur.Unit) {
			// Lintas keluarga → cek apakah aman.
			var movements int
			if err := r.db.GetContext(ctx, &movements,
				`SELECT COUNT(*) FROM stock_movements WHERE tenant_id = $1 AND item_id = $2`,
				tenantID, itemID); err != nil {
				return Item{}, err
			}
			var usedInRecipe int
			if err := r.db.GetContext(ctx, &usedInRecipe,
				`SELECT COUNT(*) FROM recipe_lines WHERE ingredient_id = $1`, itemID); err != nil {
				return Item{}, err
			}
			if movements > 0 || usedInRecipe > 0 {
				return Item{}, fmt.Errorf(
					"tak bisa ubah satuan dari %q ke %q: bahan sudah punya mutasi stok atau dipakai di resep. Buat bahan baru dengan satuan benar",
					cur.Unit, newUnit)
			}
		}
		unit = newUnit
	}

	// cost_price & low_stock_threshold disimpan sama seperti saat create
	// (nilai dari klien, tak dikonversi di sini).
	cost := cur.CostPrice
	if req.CostPrice != nil {
		cost = *req.CostPrice
	}
	var threshold *float64
	if req.ClearThreshold {
		threshold = nil
	} else if req.LowStockThreshold != nil {
		threshold = req.LowStockThreshold
	} else {
		threshold = cur.LowStockThreshold
	}

	pu, pf := cur.PurchaseUnit, cur.PurchaseFactor
	if req.PurchaseUnit != nil {
		pu = strings.TrimSpace(*req.PurchaseUnit)
		pf = 1
		if req.PurchaseFactor != nil {
			pf = *req.PurchaseFactor
		}
	}
	if unit != cur.Unit && !sameFamily(unit, cur.Unit) {
		pu, pf = "", 1 // satuan beli lama tak berlaku utk keluarga baru
	}
	if _, err := r.db.ExecContext(ctx, `
		UPDATE fnb_items
		SET name = $3, unit = $4, cost_price = $5, low_stock_threshold = $6,
			purchase_unit = $7, purchase_factor = $8
		WHERE id = $1 AND tenant_id = $2`,
		itemID, tenantID, name, unit, cost, threshold, pu, positiveOr1(pf)); err != nil {
		return Item{}, err
	}
	return r.getItemByID(ctx, tenantID, itemID)
}

// ListIngredients = daftar BAHAN BAKU (is_sellable=false) untuk picker resep.
// includeSellable=true juga menyertakan item jual terlacak (kasus "campuran":
// mis. air botol dijual sekaligus jadi bahan) - default false agar picker tidak
// dibanjiri menu jual. Item yang sudah punya resep aktif dikecualikan (anti
// sub-resep).
func (r *Repository) ListIngredients(ctx context.Context, tenantID uuid.UUID, search string, includeSellable bool) ([]Item, error) {
	items := []Item{}
	q := `
		SELECT id, name, category, kind, sku, unit, track_stock, stock_qty,
			low_stock_threshold, cost_price, purchase_unit, purchase_factor::float8 AS purchase_factor, is_available,
			is_sellable, COALESCE(price, 0)::float8 AS price,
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
	if includeSellable {
		q += ` AND (is_sellable = false OR track_stock = true)`
	} else {
		q += ` AND is_sellable = false`
	}
	args := []any{tenantID}
	if s := strings.TrimSpace(search); s != "" {
		args = append(args, "%"+s+"%")
		q += fmt.Sprintf(` AND name ILIKE $%d`, len(args))
	}
	q += ` ORDER BY is_sellable ASC, name ASC`
	err := r.db.SelectContext(ctx, &items, q, args...)
	return items, err
}

func positiveOr1(f float64) float64 {
	if f <= 0 {
		return 1
	}
	return f
}

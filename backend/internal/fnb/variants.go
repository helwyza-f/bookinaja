package fnb

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// ── Varian per menu (varian hibrida Fase 3) ───────────────────────────────────
//
// Tiap varian = baris fnb_items sendiri (harga/stok/resep/potong stok memakai
// mesin yg sudah ada), ditautkan ke menu induk di fnb_item_variants. Menu induk
// sendiri = varian default (baris tautan dgn variant_item_id = parent_item_id),
// jadi riwayat, stok & resep lama tetap utuh. Baris varian non-induk
// disembunyikan dari katalog; tampil sebagai Item.Variants pada induknya.

// VariantView = satu varian di katalog (overlay pada menu induk).
type VariantView struct {
	ID                uuid.UUID `db:"id" json:"id"`
	ParentID          uuid.UUID `db:"parent_item_id" json:"-"`
	Name              string    `db:"variant_name" json:"name"`      // label varian, mis. "1L"
	ItemName          string    `db:"name" json:"item_name"`         // nama baris, mis. "BW CLASSIC 1L"
	Price             float64   `db:"price" json:"price"`
	IsAvailable       bool      `db:"is_available" json:"is_available"`
	TrackStock        bool      `db:"track_stock" json:"track_stock"`
	StockQty          float64   `db:"stock_qty" json:"stock_qty"`
	LowStockThreshold *float64  `db:"low_stock_threshold" json:"low_stock_threshold,omitempty"`
	Unit              string    `db:"unit" json:"unit"`
	SortOrder         int       `db:"sort_order" json:"sort_order"`
	IsDefault         bool      `db:"is_default" json:"is_default"`
	HasRecipe         bool      `db:"-" json:"has_recipe"`
	RecipePortions    float64   `db:"-" json:"recipe_portions"`
	// Harga khusus opsi khusus varian ini (choice_id → delta).
	OptionOverrides map[string]float64 `db:"-" json:"option_overrides,omitempty"`
}

// hiddenVariantSQL = item yg merupakan varian non-induk (disembunyikan dari katalog).
const hiddenVariantSQL = `SELECT variant_item_id FROM fnb_item_variants WHERE variant_item_id <> parent_item_id`

// overlayVariants menempelkan daftar varian (≥2, termasuk induk) ke menu induk.
// Best-effort: gagal → item tanpa varian (tetap bisa dijual sbg menu biasa).
func (r *Repository) overlayVariants(ctx context.Context, tenantID uuid.UUID, items []Item) {
	if len(items) == 0 {
		return
	}
	rows := []VariantView{}
	if err := r.db.SelectContext(ctx, &rows, `
		SELECT fi.id, v.parent_item_id, v.name AS variant_name, fi.name, fi.price, fi.is_available,
			fi.track_stock, fi.stock_qty, fi.low_stock_threshold, fi.unit, v.sort_order,
			(v.variant_item_id = v.parent_item_id) AS is_default
		FROM fnb_item_variants v
		JOIN fnb_items fi ON fi.id = v.variant_item_id
		WHERE v.tenant_id = $1 AND fi.kind <> 'archived'
		ORDER BY v.parent_item_id, v.sort_order, fi.price`, tenantID); err != nil || len(rows) == 0 {
		return
	}
	// Info resep per varian: pakai overlayRecipes atas item tiruan.
	tmp := make([]Item, len(rows))
	for i, v := range rows {
		tmp[i] = Item{ID: v.ID}
	}
	r.overlayRecipes(ctx, tenantID, tmp)
	type ovRow struct {
		ItemID   uuid.UUID `db:"fnb_item_id"`
		ChoiceID string    `db:"choice_id"`
		Delta    float64   `db:"price_delta"`
	}
	ovs := []ovRow{}
	_ = r.db.SelectContext(ctx, &ovs, `
		SELECT o.fnb_item_id, o.choice_id::text AS choice_id, o.price_delta FROM option_choice_overrides o
		JOIN fnb_item_variants v ON v.variant_item_id = o.fnb_item_id AND v.variant_item_id <> v.parent_item_id
		WHERE o.tenant_id = $1`, tenantID)
	ovBy := map[uuid.UUID]map[string]float64{}
	for _, o := range ovs {
		if ovBy[o.ItemID] == nil {
			ovBy[o.ItemID] = map[string]float64{}
		}
		ovBy[o.ItemID][o.ChoiceID] = o.Delta
	}
	byParent := map[uuid.UUID][]VariantView{}
	for i, v := range rows {
		v.HasRecipe = tmp[i].HasRecipe
		v.RecipePortions = tmp[i].RecipePortions
		v.OptionOverrides = ovBy[v.ID]
		byParent[v.ParentID] = append(byParent[v.ParentID], v)
	}
	for i := range items {
		if vs := byParent[items[i].ID]; len(vs) >= 2 {
			items[i].Variants = vs
		}
	}
}

type VariantReq struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Price       float64 `json:"price"`
	IsAvailable *bool   `json:"is_available"`
	TrackStock  *bool   `json:"track_stock"`
}

type SaveVariantsReq struct {
	// Label varian induk/default, mis. "Reguler". Wajib bila ada varian.
	DefaultName string       `json:"default_name"`
	Variants    []VariantReq `json:"variants"` // selain induk; kosong = hapus semua varian
}

// SaveVariants menyetel varian sebuah menu dalam satu transaksi. Varian yang
// hilang dihapus bila belum pernah terjual/bergerak stok, selain itu diarsip.
func (r *Repository) SaveVariants(ctx context.Context, tenantID, parentID uuid.UUID, req SaveVariantsReq) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var parent struct {
		Name     string  `db:"name"`
		Category string  `db:"category"`
		Kind     string  `db:"kind"`
		Unit     string  `db:"unit"`
		ImageURL *string `db:"image_url"`
	}
	if err := tx.GetContext(ctx, &parent, `
		SELECT name, COALESCE(category,'') AS category, kind, unit, image_url
		FROM fnb_items WHERE id = $1 AND tenant_id = $2 AND is_sellable`, parentID, tenantID); err != nil {
		return errors.New("menu tidak ditemukan")
	}
	var isChild bool
	if err := tx.GetContext(ctx, &isChild, `
		SELECT EXISTS (SELECT 1 FROM fnb_item_variants WHERE variant_item_id = $1 AND parent_item_id <> $1)`, parentID); err != nil {
		return err
	}
	if isChild {
		return errors.New("varian tidak bisa punya varian lagi")
	}

	keep := map[uuid.UUID]bool{parentID: true}
	seenName := map[string]bool{}
	defName := strings.TrimSpace(req.DefaultName)
	if len(req.Variants) > 0 {
		if defName == "" {
			defName = "Reguler"
		}
		seenName[strings.ToLower(defName)] = true
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO fnb_item_variants (variant_item_id, parent_item_id, tenant_id, name, sort_order)
			VALUES ($1, $1, $2, $3, 0)
			ON CONFLICT (variant_item_id) DO UPDATE SET name = EXCLUDED.name, sort_order = 0`,
			parentID, tenantID, defName); err != nil {
			return err
		}
	}
	for i, v := range req.Variants {
		name := strings.TrimSpace(v.Name)
		if name == "" {
			return errors.New("nama varian wajib diisi")
		}
		if len(name) > 60 {
			return errors.New("nama varian terlalu panjang")
		}
		if seenName[strings.ToLower(name)] {
			return errors.New("nama varian tidak boleh kembar")
		}
		seenName[strings.ToLower(name)] = true
		if v.Price <= 0 {
			return errors.New("harga varian harus lebih dari 0")
		}
		available := v.IsAvailable == nil || *v.IsAvailable
		itemName := strings.TrimSpace(parent.Name + " " + strings.ToUpper(name))
		var vid uuid.UUID
		if id, err := uuid.Parse(strings.TrimSpace(v.ID)); err == nil {
			var linked bool
			if err := tx.GetContext(ctx, &linked, `
				SELECT EXISTS (SELECT 1 FROM fnb_item_variants WHERE variant_item_id = $1 AND parent_item_id = $2)`,
				id, parentID); err != nil {
				return err
			}
			if linked && id != parentID {
				vid = id
			} else if !linked && id != parentID {
				// Lebur menu yg sudah ada jadi varian (mis. "BW CLASSIC 1L" →
				// varian 1L): riwayat penjualan, stok & resepnya ikut, tanpa salin.
				var ok bool
				if err := tx.GetContext(ctx, &ok, `
					SELECT EXISTS (
						SELECT 1 FROM fnb_items fi
						WHERE fi.id = $1 AND fi.tenant_id = $2 AND fi.is_sellable AND fi.kind <> 'archived'
							AND NOT EXISTS (SELECT 1 FROM fnb_item_variants v WHERE v.variant_item_id = $1 OR v.parent_item_id = $1))`,
					id, tenantID); err != nil {
					return err
				}
				if !ok {
					return errors.New("menu yang digabung tidak valid (sudah punya/ menjadi varian)")
				}
				vid = id
			}
		}
		if vid == uuid.Nil {
			track := v.TrackStock != nil && *v.TrackStock
			if err := tx.GetContext(ctx, &vid, `
				INSERT INTO fnb_items (tenant_id, name, description, price, category, image_url, is_available, kind, unit, track_stock)
				VALUES ($1,$2,'',$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
				tenantID, itemName, v.Price, parent.Category, parent.ImageURL, available, parent.Kind, parent.Unit, track); err != nil {
				return err
			}
		} else {
			q := `UPDATE fnb_items SET name=$3, price=$4, category=$5, is_available=$6`
			args := []any{vid, tenantID, itemName, v.Price, parent.Category, available}
			if v.TrackStock != nil {
				q += `, track_stock=$7`
				args = append(args, *v.TrackStock)
			}
			if _, err := tx.ExecContext(ctx, q+` WHERE id=$1 AND tenant_id=$2`, args...); err != nil {
				return err
			}
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO fnb_item_variants (variant_item_id, parent_item_id, tenant_id, name, sort_order)
			VALUES ($1,$2,$3,$4,$5)
			ON CONFLICT (variant_item_id) DO UPDATE SET name = EXCLUDED.name, sort_order = EXCLUDED.sort_order`,
			vid, parentID, tenantID, name, i+1); err != nil {
			return err
		}
		keep[vid] = true
	}

	// Varian yang dibuang: hapus bila bersih, arsip bila punya riwayat.
	old := []uuid.UUID{}
	if err := tx.SelectContext(ctx, &old, `
		SELECT variant_item_id FROM fnb_item_variants WHERE parent_item_id = $1`, parentID); err != nil {
		return err
	}
	for _, id := range old {
		if keep[id] {
			continue
		}
		if err := removeVariantItemTx(ctx, tx, tenantID, id); err != nil {
			return err
		}
	}
	if len(req.Variants) == 0 {
		if _, err := tx.ExecContext(ctx, `DELETE FROM fnb_item_variants WHERE variant_item_id = $1`, parentID); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.InvalidateTenantCache(ctx, tenantID)
	return nil
}

// removeVariantItemTx: varian tanpa riwayat penjualan/stok dihapus; selainnya
// diarsip (tautan dipertahankan agar tetap tersembunyi dari katalog).
func removeVariantItemTx(ctx context.Context, tx *sqlx.Tx, tenantID, id uuid.UUID) error {
	var used bool
	if err := tx.GetContext(ctx, &used, `
		SELECT EXISTS (SELECT 1 FROM sales_order_items WHERE fnb_item_id = $1)
			OR EXISTS (SELECT 1 FROM stock_movements WHERE item_id = $1)
			OR EXISTS (SELECT 1 FROM order_items WHERE fnb_item_id = $1)
			OR EXISTS (SELECT 1 FROM recipe_lines WHERE ingredient_id = $1)`, id); err != nil {
		return err
	}
	if !used {
		_, err := tx.ExecContext(ctx, `DELETE FROM fnb_items WHERE id = $1 AND tenant_id = $2`, id, tenantID)
		return err
	}
	_, err := tx.ExecContext(ctx, `
		UPDATE fnb_items SET kind = 'archived', is_available = false, track_stock = false
		WHERE id = $1 AND tenant_id = $2`, id, tenantID)
	return err
}

// syncVariantNames menyamakan nama & kategori varian setelah menu induk diubah.
func (r *Repository) syncVariantNames(ctx context.Context, tenantID, parentID uuid.UUID) {
	_, _ = r.db.ExecContext(ctx, `
		UPDATE fnb_items fi
		SET name = TRIM(p.name || ' ' || UPPER(v.name)), category = p.category
		FROM fnb_item_variants v, fnb_items p
		WHERE v.variant_item_id = fi.id AND v.parent_item_id = $1 AND p.id = $1
			AND v.variant_item_id <> v.parent_item_id AND fi.tenant_id = $2`, parentID, tenantID)
}

// deleteVariantsOf menghapus/mengarsip varian non-induk sebelum induk dihapus.
func (r *Repository) deleteVariantsOf(ctx context.Context, tenantID, parentID uuid.UUID) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	ids := []uuid.UUID{}
	if err := tx.SelectContext(ctx, &ids, `
		SELECT variant_item_id FROM fnb_item_variants
		WHERE parent_item_id = $1 AND variant_item_id <> $1 AND tenant_id = $2`, parentID, tenantID); err != nil {
		return err
	}
	for _, id := range ids {
		if err := removeVariantItemTx(ctx, tx, tenantID, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (h *Handler) SaveVariants(c *gin.Context) {
	tID, ok := tenantFromCtx(c)
	if !ok {
		return
	}
	itemID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Menu tidak valid"})
		return
	}
	var req SaveVariantsReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data varian tidak valid"})
		return
	}
	if err := h.service.repo.SaveVariants(c.Request.Context(), tID, itemID, req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	h.service.emitMenuChanged(tID)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

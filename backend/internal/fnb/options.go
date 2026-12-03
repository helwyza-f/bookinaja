package fnb

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"

	"github.com/helwiza/backend/internal/fnboption"
	"github.com/helwiza/backend/internal/inventory"
)

// ── Opsi bersama menu (varian hibrida Fase 1) ────────────────────────────────

type OptionChoiceReq struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	PriceDelta float64 `json:"price_delta"`
	IsDefault  bool    `json:"is_default"`
	IsActive   *bool   `json:"is_active"`
	// Efek stok (Fase 2). nil = tak diubah; [] = hapus semua.
	Stock []OptionStockReq `json:"stock"`
}

type OptionStockReq struct {
	IngredientID string  `json:"ingredient_id"`
	Qty          float64 `json:"qty"`
	Unit         string  `json:"unit"`
}

type OptionLinkReq struct {
	FnbItemID string `json:"fnb_item_id"`
	Category  string `json:"category"`
	Exclude   bool   `json:"exclude"`
}

type OptionGroupReq struct {
	Name      string            `json:"name"`
	Required  bool              `json:"required"`
	MaxSelect int               `json:"max_select"`
	SortOrder int               `json:"sort_order"`
	IsActive  *bool             `json:"is_active"`
	Choices   []OptionChoiceReq `json:"choices"`
	Links     []OptionLinkReq   `json:"links"`
}

type OptionCatalog struct {
	Groups []fnboption.Group `json:"groups"`
	Links  []fnboption.Link  `json:"links"`
}

// overlayOptions menempelkan grup opsi yang berlaku ke tiap item (fresh, tak
// ikut cache katalog). Best-effort: gagal → item tanpa opsi.
func (r *Repository) overlayOptions(ctx context.Context, tenantID uuid.UUID, items []Item) {
	if len(items) == 0 {
		return
	}
	m, err := fnboption.ForTenant(ctx, r.db, tenantID)
	if err != nil || len(m) == 0 {
		return
	}
	for i := range items {
		if g, ok := m[items[i].ID]; ok {
			items[i].OptionGroups = g
		}
	}
}

// ListOptionCatalog → semua grup (termasuk nonaktif) + pilihan + tautan.
func (r *Repository) ListOptionCatalog(ctx context.Context, tenantID uuid.UUID) (*OptionCatalog, error) {
	out := &OptionCatalog{Groups: []fnboption.Group{}, Links: []fnboption.Link{}}
	if err := r.db.SelectContext(ctx, &out.Groups, `
		SELECT id, name, required, max_select, sort_order, is_active
		FROM option_groups WHERE tenant_id = $1 ORDER BY sort_order, name`, tenantID); err != nil {
		return nil, err
	}
	choices := []fnboption.Choice{}
	if err := r.db.SelectContext(ctx, &choices, `
		SELECT c.id, c.group_id, c.name, c.price_delta, c.is_default, c.sort_order, c.is_active
		FROM option_choices c JOIN option_groups g ON g.id = c.group_id
		WHERE g.tenant_id = $1 ORDER BY c.sort_order, c.name`, tenantID); err != nil {
		return nil, err
	}
	idx := map[uuid.UUID]int{}
	for i := range out.Groups {
		out.Groups[i].Choices = []fnboption.Choice{}
		idx[out.Groups[i].ID] = i
	}
	stock := []fnboption.ChoiceStock{}
	if err := r.db.SelectContext(ctx, &stock, `
		SELECT s.choice_id, s.ingredient_id, s.qty, s.unit, fi.name AS ingredient_name, fi.unit AS ingredient_unit
		FROM option_choice_stock s
		JOIN option_choices c ON c.id = s.choice_id
		JOIN option_groups g ON g.id = c.group_id
		JOIN fnb_items fi ON fi.id = s.ingredient_id
		WHERE g.tenant_id = $1 ORDER BY fi.name`, tenantID); err != nil {
		return nil, err
	}
	byChoice := map[uuid.UUID][]fnboption.ChoiceStock{}
	for _, st := range stock {
		byChoice[st.ChoiceID] = append(byChoice[st.ChoiceID], st)
	}
	for _, c := range choices {
		c.Stock = byChoice[c.ID]
		if i, ok := idx[c.GroupID]; ok {
			out.Groups[i].Choices = append(out.Groups[i].Choices, c)
		}
	}
	if err := r.db.SelectContext(ctx, &out.Links, `
		SELECT id, group_id, fnb_item_id, category, exclude
		FROM option_group_links WHERE tenant_id = $1`, tenantID); err != nil {
		return nil, err
	}
	return out, nil
}

func validateGroupReq(req *OptionGroupReq) error {
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		return errors.New("nama grup wajib diisi")
	}
	if len(req.Name) > 80 {
		return errors.New("nama grup terlalu panjang")
	}
	if req.MaxSelect < 0 {
		return errors.New("batas pilihan tidak valid")
	}
	if len(req.Choices) == 0 {
		return errors.New("tambahkan minimal satu pilihan")
	}
	defaults := 0
	for i := range req.Choices {
		c := &req.Choices[i]
		c.Name = strings.TrimSpace(c.Name)
		if c.Name == "" {
			return errors.New("nama pilihan wajib diisi")
		}
		if c.PriceDelta < 0 {
			return errors.New("tambahan harga tidak boleh minus")
		}
		if c.IsDefault {
			defaults++
		}
	}
	if req.MaxSelect == 1 && defaults > 1 {
		return errors.New("grup pilih-satu hanya boleh punya satu default")
	}
	return nil
}

// SaveOptionGroup membuat (gid nil) atau memperbarui grup beserta pilihan &
// tautannya dalam satu transaksi. Pilihan yang ber-id dipertahankan (diupdate),
// yang hilang dihapus (snapshot di order lama tetap utuh).
func (r *Repository) SaveOptionGroup(ctx context.Context, tenantID uuid.UUID, gid *uuid.UUID, req OptionGroupReq) (uuid.UUID, error) {
	if err := validateGroupReq(&req); err != nil {
		return uuid.Nil, err
	}
	active := true
	if req.IsActive != nil {
		active = *req.IsActive
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return uuid.Nil, err
	}
	defer tx.Rollback()

	var id uuid.UUID
	if gid == nil {
		if err := tx.GetContext(ctx, &id, `
			INSERT INTO option_groups (tenant_id, name, required, max_select, sort_order, is_active)
			VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
			tenantID, req.Name, req.Required, req.MaxSelect, req.SortOrder, active); err != nil {
			return uuid.Nil, err
		}
	} else {
		id = *gid
		res, err := tx.ExecContext(ctx, `
			UPDATE option_groups SET name=$3, required=$4, max_select=$5, sort_order=$6, is_active=$7, updated_at=now()
			WHERE id=$1 AND tenant_id=$2`, id, tenantID, req.Name, req.Required, req.MaxSelect, req.SortOrder, active)
		if err != nil {
			return uuid.Nil, err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return uuid.Nil, errors.New("grup opsi tidak ditemukan")
		}
	}

	keep := []uuid.UUID{}
	for i, c := range req.Choices {
		cActive := true
		if c.IsActive != nil {
			cActive = *c.IsActive
		}
		if cid, err := uuid.Parse(strings.TrimSpace(c.ID)); err == nil {
			res, err := tx.ExecContext(ctx, `
				UPDATE option_choices SET name=$3, price_delta=$4, is_default=$5, sort_order=$6, is_active=$7
				WHERE id=$1 AND group_id=$2`, cid, id, c.Name, c.PriceDelta, c.IsDefault, i, cActive)
			if err != nil {
				return uuid.Nil, err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				keep = append(keep, cid)
				if err := replaceChoiceStock(ctx, tx, tenantID, cid, c.Stock); err != nil {
					return uuid.Nil, err
				}
				continue
			}
		}
		var cid uuid.UUID
		if err := tx.GetContext(ctx, &cid, `
			INSERT INTO option_choices (group_id, name, price_delta, is_default, sort_order, is_active)
			VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, id, c.Name, c.PriceDelta, c.IsDefault, i, cActive); err != nil {
			return uuid.Nil, err
		}
		keep = append(keep, cid)
		if err := replaceChoiceStock(ctx, tx, tenantID, cid, c.Stock); err != nil {
			return uuid.Nil, err
		}
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM option_choices WHERE group_id=$1 AND NOT (id = ANY($2))`,
		id, uuidArray(keep)); err != nil {
		return uuid.Nil, err
	}

	if req.Links != nil {
		if err := replaceLinks(ctx, tx, tenantID, id, req.Links); err != nil {
			return uuid.Nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return uuid.Nil, err
	}
	return id, nil
}

// replaceChoiceStock mengganti efek stok satu pilihan (nil = biarkan apa adanya).
// Bahan harus milik tenant; satuan harus sekeluarga dgn satuan bahan.
func replaceChoiceStock(ctx context.Context, tx *sqlx.Tx, tenantID, choiceID uuid.UUID, stock []OptionStockReq) error {
	if stock == nil {
		return nil
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM option_choice_stock WHERE choice_id = $1`, choiceID); err != nil {
		return err
	}
	for _, st := range stock {
		ingID, err := uuid.Parse(strings.TrimSpace(st.IngredientID))
		if err != nil || st.Qty <= 0 {
			return errors.New("efek stok tidak valid")
		}
		var ingUnit string
		if err := tx.GetContext(ctx, &ingUnit, `SELECT unit FROM fnb_items WHERE id = $1 AND tenant_id = $2`, ingID, tenantID); err != nil {
			return errors.New("bahan efek stok tidak ditemukan")
		}
		unit := strings.TrimSpace(st.Unit)
		if unit == "" {
			unit = ingUnit
		}
		if !inventory.SameUnitFamily(unit, ingUnit) {
			return errors.New("satuan efek stok tidak cocok dengan satuan bahan")
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO option_choice_stock (choice_id, ingredient_id, qty, unit) VALUES ($1,$2,$3,$4)
			ON CONFLICT (choice_id, ingredient_id) DO UPDATE SET qty = EXCLUDED.qty, unit = EXCLUDED.unit`,
			choiceID, ingID, st.Qty, unit); err != nil {
			return err
		}
	}
	return nil
}

func uuidArray(ids []uuid.UUID) interface{} {
	out := make([]string, len(ids))
	for i, id := range ids {
		out[i] = id.String()
	}
	return "{" + strings.Join(out, ",") + "}"
}

func replaceLinks(ctx context.Context, tx *sqlx.Tx, tenantID, gid uuid.UUID, links []OptionLinkReq) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM option_group_links WHERE group_id=$1`, gid); err != nil {
		return err
	}
	seen := map[string]bool{}
	for _, l := range links {
		if raw := strings.TrimSpace(l.FnbItemID); raw != "" {
			itemID, err := uuid.Parse(raw)
			if err != nil {
				return errors.New("menu tautan tidak valid")
			}
			if seen["i:"+itemID.String()] {
				continue
			}
			seen["i:"+itemID.String()] = true
			res, err := tx.ExecContext(ctx, `
				INSERT INTO option_group_links (tenant_id, group_id, fnb_item_id, exclude)
				SELECT $1, $2, id, $4 FROM fnb_items WHERE id=$3 AND tenant_id=$1`,
				tenantID, gid, itemID, l.Exclude)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n == 0 {
				return errors.New("menu tautan tidak ditemukan")
			}
			continue
		}
		cat := strings.TrimSpace(l.Category)
		if cat == "" || seen["c:"+strings.ToLower(cat)] {
			continue
		}
		seen["c:"+strings.ToLower(cat)] = true
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO option_group_links (tenant_id, group_id, category) VALUES ($1,$2,$3)`,
			tenantID, gid, cat); err != nil {
			return err
		}
	}
	return nil
}

func (r *Repository) DeleteOptionGroup(ctx context.Context, tenantID, gid uuid.UUID) error {
	res, err := r.db.ExecContext(ctx, `DELETE FROM option_groups WHERE id=$1 AND tenant_id=$2`, gid, tenantID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("grup opsi tidak ditemukan")
	}
	return nil
}

// SetItemOptionGroups menyetel himpunan grup yang berlaku utk SATU menu (dari
// form menu). Grup lewat kategori yang tak diinginkan → baris exclude; grup
// yang diinginkan tapi tak lewat kategori → tautan langsung.
// OptionOverrideReq = harga khusus pilihan opsi utk satu menu.
type OptionOverrideReq struct {
	ChoiceID   string  `json:"choice_id"`
	PriceDelta float64 `json:"price_delta"`
	// ItemID = varian menu ini (kosong = berlaku utk menu & semua variannya).
	ItemID string `json:"item_id,omitempty"`
}

func (r *Repository) SetItemOptionGroups(ctx context.Context, tenantID, itemID uuid.UUID, groupIDs []string, overrides []OptionOverrideReq) error {
	var category string
	if err := r.db.GetContext(ctx, &category, `
		SELECT COALESCE(category,'') FROM fnb_items WHERE id=$1 AND tenant_id=$2`, itemID, tenantID); err != nil {
		return errors.New("menu tidak ditemukan")
	}
	want := map[uuid.UUID]bool{}
	for _, raw := range groupIDs {
		id, err := uuid.Parse(strings.TrimSpace(raw))
		if err != nil {
			return errors.New("grup opsi tidak valid")
		}
		want[id] = true
	}
	type row struct {
		ID    uuid.UUID `db:"id"`
		ByCat bool      `db:"by_cat"`
	}
	groups := []row{}
	if err := r.db.SelectContext(ctx, &groups, `
		SELECT g.id, EXISTS (
			SELECT 1 FROM option_group_links l
			WHERE l.group_id = g.id AND l.category IS NOT NULL AND lower(trim(l.category)) = lower(trim($2))
		) AS by_cat
		FROM option_groups g WHERE g.tenant_id = $1`, tenantID, category); err != nil {
		return err
	}
	known := map[uuid.UUID]bool{}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, g := range groups {
		known[g.ID] = true
		if _, err := tx.ExecContext(ctx, `DELETE FROM option_group_links WHERE group_id=$1 AND fnb_item_id=$2`, g.ID, itemID); err != nil {
			return err
		}
		switch {
		case want[g.ID] && !g.ByCat:
			_, err = tx.ExecContext(ctx, `INSERT INTO option_group_links (tenant_id, group_id, fnb_item_id) VALUES ($1,$2,$3)`, tenantID, g.ID, itemID)
		case !want[g.ID] && g.ByCat:
			_, err = tx.ExecContext(ctx, `INSERT INTO option_group_links (tenant_id, group_id, fnb_item_id, exclude) VALUES ($1,$2,$3,true)`, tenantID, g.ID, itemID)
		}
		if err != nil {
			return err
		}
	}
	for id := range want {
		if !known[id] {
			return errors.New("grup opsi tidak ditemukan")
		}
	}
	// Harga khusus per menu (nil = tak diubah; [] = hapus semua).
	if overrides != nil {
		// Hapus harga khusus menu ini + semua variannya, lalu tulis ulang.
		if _, err := tx.ExecContext(ctx, `
			DELETE FROM option_choice_overrides WHERE tenant_id=$2 AND (fnb_item_id=$1
				OR fnb_item_id IN (SELECT variant_item_id FROM fnb_item_variants WHERE parent_item_id=$1))`, itemID, tenantID); err != nil {
			return err
		}
		for _, o := range overrides {
			cid, err := uuid.Parse(strings.TrimSpace(o.ChoiceID))
			if err != nil || o.PriceDelta < 0 {
				return errors.New("harga khusus opsi tidak valid")
			}
			target := itemID
			if raw := strings.TrimSpace(o.ItemID); raw != "" {
				vid, err := uuid.Parse(raw)
				if err != nil {
					return errors.New("varian harga khusus tidak valid")
				}
				var ok bool
				if err := tx.GetContext(ctx, &ok, `
					SELECT EXISTS (SELECT 1 FROM fnb_item_variants WHERE variant_item_id=$1 AND parent_item_id=$2 AND tenant_id=$3)`,
					vid, itemID, tenantID); err != nil {
					return err
				}
				if !ok && vid != itemID {
					return errors.New("varian harga khusus tidak ditemukan")
				}
				target = vid
			}
			res, err := tx.ExecContext(ctx, `
				INSERT INTO option_choice_overrides (tenant_id, fnb_item_id, choice_id, price_delta)
				SELECT $1, $2, c.id, $4 FROM option_choices c JOIN option_groups g ON g.id = c.group_id
				WHERE c.id = $3 AND g.tenant_id = $1
				ON CONFLICT (fnb_item_id, choice_id) DO UPDATE SET price_delta = EXCLUDED.price_delta`, tenantID, target, cid, o.PriceDelta)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n == 0 {
				return errors.New("pilihan opsi tidak ditemukan")
			}
		}
	}
	return tx.Commit()
}

// ── Handler ──────────────────────────────────────────────────────────────────

func tenantFromCtx(c *gin.Context) (uuid.UUID, bool) {
	raw, ok := c.Get("tenantID")
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return uuid.Nil, false
	}
	id, err := uuid.Parse(raw.(string))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Tenant tidak valid"})
		return uuid.Nil, false
	}
	return id, true
}

func (h *Handler) ListOptionGroups(c *gin.Context) {
	tID, ok := tenantFromCtx(c)
	if !ok {
		return
	}
	out, err := h.service.repo.ListOptionCatalog(c.Request.Context(), tID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat opsi"})
		return
	}
	c.JSON(http.StatusOK, out)
}

func (h *Handler) saveOptionGroup(c *gin.Context, gid *uuid.UUID) {
	tID, ok := tenantFromCtx(c)
	if !ok {
		return
	}
	var req OptionGroupReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data opsi tidak valid"})
		return
	}
	id, err := h.service.repo.SaveOptionGroup(c.Request.Context(), tID, gid, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	h.service.emitMenuChanged(tID)
	c.JSON(http.StatusOK, gin.H{"id": id})
}

func (h *Handler) CreateOptionGroup(c *gin.Context) { h.saveOptionGroup(c, nil) }

func (h *Handler) UpdateOptionGroup(c *gin.Context) {
	gid, err := uuid.Parse(c.Param("gid"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Grup tidak valid"})
		return
	}
	h.saveOptionGroup(c, &gid)
}

func (h *Handler) DeleteOptionGroup(c *gin.Context) {
	tID, ok := tenantFromCtx(c)
	if !ok {
		return
	}
	gid, err := uuid.Parse(c.Param("gid"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Grup tidak valid"})
		return
	}
	if err := h.service.repo.DeleteOptionGroup(c.Request.Context(), tID, gid); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	h.service.emitMenuChanged(tID)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) SetItemOptionGroups(c *gin.Context) {
	tID, ok := tenantFromCtx(c)
	if !ok {
		return
	}
	itemID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Menu tidak valid"})
		return
	}
	var req struct {
		GroupIDs  []string            `json:"group_ids"`
		Overrides []OptionOverrideReq `json:"overrides"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data tidak valid"})
		return
	}
	if err := h.service.repo.SetItemOptionGroups(c.Request.Context(), tID, itemID, req.GroupIDs, req.Overrides); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	h.service.emitMenuChanged(tID)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

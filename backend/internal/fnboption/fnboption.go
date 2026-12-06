// Package fnboption = Opsi bersama menu (varian hibrida Fase 1).
//
// Grup opsi milik tenant (mis. "Wadah": Gelas +0 / Cup +2.750) dipasang ke menu
// tertentu atau ke satu kategori (dengan pengecualian per menu). Paket ini
// sengaja tanpa dependensi domain lain agar dipakai bersama katalog (fnb) dan
// order (sales) - satu sumber kebenaran utk "grup apa berlaku di menu X" dan
// "berapa harga pilihan ini".
package fnboption

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

type Choice struct {
	ID         uuid.UUID `db:"id" json:"id"`
	GroupID    uuid.UUID `db:"group_id" json:"group_id"`
	Name       string    `db:"name" json:"name"`
	PriceDelta float64   `db:"price_delta" json:"price_delta"`
	IsDefault  bool      `db:"is_default" json:"is_default"`
	SortOrder  int       `db:"sort_order" json:"sort_order"`
	IsActive   bool      `db:"is_active" json:"is_active"`
	// Efek stok pilihan (mis. Cup → 1 pcs cup 14oz). Hanya diisi di katalog admin.
	Stock []ChoiceStock `db:"-" json:"stock,omitempty"`
	// SoldOut: bahan yg dipotong pilihan ini sudah habis (modul stok aktif,
	// stok minus tak diizinkan) → tampil "Habis" & tak bisa dipilih di kasir.
	SoldOut bool `db:"-" json:"sold_out,omitempty"`
}

// ChoiceStock = bahan yang dipotong per 1 porsi bila pilihan ini dipilih.
type ChoiceStock struct {
	ChoiceID       uuid.UUID `db:"choice_id" json:"-"`
	IngredientID   uuid.UUID `db:"ingredient_id" json:"ingredient_id"`
	Qty            float64   `db:"qty" json:"qty"`
	Unit           string    `db:"unit" json:"unit"`
	IngredientName string    `db:"ingredient_name" json:"ingredient_name"`
	IngredientUnit string    `db:"ingredient_unit" json:"ingredient_unit"`
}

type Group struct {
	ID        uuid.UUID `db:"id" json:"id"`
	Name      string    `db:"name" json:"name"`
	Required  bool      `db:"required" json:"required"`
	MaxSelect int       `db:"max_select" json:"max_select"` // 0 = tanpa batas
	SortOrder int       `db:"sort_order" json:"sort_order"`
	IsActive  bool      `db:"is_active" json:"is_active"`
	Choices   []Choice  `db:"-" json:"choices"`
}

type Link struct {
	ID        uuid.UUID  `db:"id" json:"id"`
	GroupID   uuid.UUID  `db:"group_id" json:"group_id"`
	FnbItemID *uuid.UUID `db:"fnb_item_id" json:"fnb_item_id,omitempty"`
	Category  *string    `db:"category" json:"category,omitempty"`
	Exclude   bool       `db:"exclude" json:"exclude"`
}

// Selected = snapshot pilihan di baris order (sales_order_items.metadata.options).
type Selected struct {
	GroupID    string  `json:"group_id"`
	Group      string  `json:"group"`
	ChoiceID   string  `json:"choice_id"`
	Choice     string  `json:"choice"`
	PriceDelta float64 `json:"price_delta"`
}

func normCat(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

// loadActive memuat grup AKTIF tenant + pilihan aktifnya, terurut.
func loadActive(ctx context.Context, q sqlx.QueryerContext, tenantID uuid.UUID) (map[uuid.UUID]*Group, error) {
	groups := []Group{}
	if err := sqlx.SelectContext(ctx, q, &groups, `
		SELECT id, name, required, max_select, sort_order, is_active
		FROM option_groups WHERE tenant_id = $1 AND is_active
		ORDER BY sort_order, name`, tenantID); err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID]*Group, len(groups))
	if len(groups) == 0 {
		return out, nil
	}
	for i := range groups {
		groups[i].Choices = []Choice{}
		out[groups[i].ID] = &groups[i]
	}
	choices := []Choice{}
	if err := sqlx.SelectContext(ctx, q, &choices, `
		SELECT c.id, c.group_id, c.name, c.price_delta, c.is_default, c.sort_order, c.is_active
		FROM option_choices c JOIN option_groups g ON g.id = c.group_id
		WHERE g.tenant_id = $1 AND g.is_active AND c.is_active
		ORDER BY c.sort_order, c.name`, tenantID); err != nil {
		return nil, err
	}
	for _, c := range choices {
		if g, ok := out[c.GroupID]; ok {
			g.Choices = append(g.Choices, c)
		}
	}
	// Grup tanpa pilihan aktif tak berguna di kasir → buang.
	for id, g := range out {
		if len(g.Choices) == 0 {
			delete(out, id)
		}
	}
	return out, nil
}

type itemRef struct {
	ID       uuid.UUID `db:"id"`
	Category string    `db:"category"`
	// ApplyID = menu induk bila item ini varian (opsi & tautan ikut induk).
	ApplyID uuid.UUID `db:"apply_id"`
}

func (it itemRef) applyID() uuid.UUID {
	if it.ApplyID == uuid.Nil {
		return it.ID
	}
	return it.ApplyID
}

// overrideKey = harga khusus pilihan utk satu menu (induk).
type overrideKey struct{ item, choice uuid.UUID }

type override struct {
	FnbItemID  uuid.UUID `db:"fnb_item_id"`
	ChoiceID   uuid.UUID `db:"choice_id"`
	PriceDelta float64   `db:"price_delta"`
}

func loadOverrides(ctx context.Context, q sqlx.QueryerContext, tenantID uuid.UUID) (map[overrideKey]float64, error) {
	rows := []override{}
	if err := sqlx.SelectContext(ctx, q, &rows, `
		SELECT fnb_item_id, choice_id, price_delta FROM option_choice_overrides WHERE tenant_id = $1`, tenantID); err != nil {
		return nil, err
	}
	out := make(map[overrideKey]float64, len(rows))
	for _, r := range rows {
		out[overrideKey{r.FnbItemID, r.ChoiceID}] = r.PriceDelta
	}
	return out, nil
}

// applicable menghitung grup yang berlaku per item: tautan langsung (non-exclude)
// ATAU tautan kategori item, dikurangi tautan exclude utk item itu.
func applicable(items []itemRef, groups map[uuid.UUID]*Group, links []Link, overrides map[overrideKey]float64) map[uuid.UUID][]Group {
	byItem := map[uuid.UUID]map[uuid.UUID]bool{} // item → group → attach
	excluded := map[uuid.UUID]map[uuid.UUID]bool{}
	byCat := map[string][]uuid.UUID{}
	for _, l := range links {
		if _, ok := groups[l.GroupID]; !ok {
			continue
		}
		switch {
		case l.FnbItemID != nil && l.Exclude:
			if excluded[*l.FnbItemID] == nil {
				excluded[*l.FnbItemID] = map[uuid.UUID]bool{}
			}
			excluded[*l.FnbItemID][l.GroupID] = true
		case l.FnbItemID != nil:
			if byItem[*l.FnbItemID] == nil {
				byItem[*l.FnbItemID] = map[uuid.UUID]bool{}
			}
			byItem[*l.FnbItemID][l.GroupID] = true
		case l.Category != nil:
			k := normCat(*l.Category)
			byCat[k] = append(byCat[k], l.GroupID)
		}
	}
	out := map[uuid.UUID][]Group{}
	for _, it := range items {
		set := map[uuid.UUID]bool{}
		aid := it.applyID()
		for gid := range byItem[aid] {
			set[gid] = true
		}
		for _, gid := range byCat[normCat(it.Category)] {
			if !excluded[aid][gid] {
				set[gid] = true
			}
		}
		if len(set) == 0 {
			continue
		}
		list := make([]Group, 0, len(set))
		for gid := range set {
			g := *groups[gid]
			// Harga khusus per menu (induk): salin pilihan agar grup bersama tak berubah.
			if len(overrides) > 0 {
				cs := make([]Choice, len(g.Choices))
				copy(cs, g.Choices)
				for i := range cs {
					// Varian sendiri dulu, lalu menu induk.
					if v, ok := overrides[overrideKey{it.ID, cs[i].ID}]; ok {
						cs[i].PriceDelta = v
					} else if v, ok := overrides[overrideKey{aid, cs[i].ID}]; ok {
						cs[i].PriceDelta = v
					}
				}
				g.Choices = cs
			}
			list = append(list, g)
		}
		sort.SliceStable(list, func(a, b int) bool {
			if list[a].SortOrder != list[b].SortOrder {
				return list[a].SortOrder < list[b].SortOrder
			}
			return list[a].Name < list[b].Name
		})
		out[it.ID] = list
	}
	return out
}

// itemRefSQL: varian memakai kategori & tautan opsi menu induknya.
const itemRefSQL = `
	SELECT fi.id, COALESCE(p.category, fi.category, '') AS category,
		COALESCE(v.parent_item_id, fi.id) AS apply_id
	FROM fnb_items fi
	LEFT JOIN fnb_item_variants v ON v.variant_item_id = fi.id
	LEFT JOIN fnb_items p ON p.id = v.parent_item_id`

func loadLinks(ctx context.Context, q sqlx.QueryerContext, tenantID uuid.UUID) ([]Link, error) {
	links := []Link{}
	err := sqlx.SelectContext(ctx, q, &links, `
		SELECT id, group_id, fnb_item_id, category, exclude
		FROM option_group_links WHERE tenant_id = $1`, tenantID)
	return links, err
}

// ForTenant → grup opsi yang berlaku per item jual tenant (overlay katalog).
// soldOutChoices → pilihan yang bahannya (dilacak & pernah diisi) sudah habis.
// Hanya berlaku bila modul stok aktif & stok minus tak diizinkan. Best-effort.
func soldOutChoices(ctx context.Context, q sqlx.QueryerContext, tenantID uuid.UUID) map[uuid.UUID]bool {
	ids := []uuid.UUID{}
	if err := sqlx.SelectContext(ctx, q, &ids, `
		SELECT DISTINCT s.choice_id
		FROM option_choice_stock s
		JOIN fnb_items fi ON fi.id = s.ingredient_id
		JOIN tenants t ON t.id = fi.tenant_id
		WHERE fi.tenant_id = $1 AND fi.track_stock AND fi.stock_qty <= 0
		  AND t.inventory_enabled AND NOT t.inventory_allow_negative
		  AND EXISTS (SELECT 1 FROM stock_movements m WHERE m.item_id = fi.id)`, tenantID); err != nil {
		return nil
	}
	out := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		out[id] = true
	}
	return out
}

func markSoldOut(groups map[uuid.UUID]*Group, sold map[uuid.UUID]bool) {
	if len(sold) == 0 {
		return
	}
	for _, g := range groups {
		for i := range g.Choices {
			g.Choices[i].SoldOut = sold[g.Choices[i].ID]
		}
	}
}

func ForTenant(ctx context.Context, q sqlx.QueryerContext, tenantID uuid.UUID) (map[uuid.UUID][]Group, error) {
	groups, err := loadActive(ctx, q, tenantID)
	if err != nil || len(groups) == 0 {
		return map[uuid.UUID][]Group{}, err
	}
	markSoldOut(groups, soldOutChoices(ctx, q, tenantID))
	links, err := loadLinks(ctx, q, tenantID)
	if err != nil {
		return nil, err
	}
	items := []itemRef{}
	if err := sqlx.SelectContext(ctx, q, &items, itemRefSQL+`
		WHERE fi.tenant_id = $1 AND fi.is_sellable`, tenantID); err != nil {
		return nil, err
	}
	ov, err := loadOverrides(ctx, q, tenantID)
	if err != nil {
		return nil, err
	}
	return applicable(items, groups, links, ov), nil
}

// ForItem → grup opsi yang berlaku utk satu item (validasi order).
func ForItem(ctx context.Context, q sqlx.QueryerContext, tenantID, itemID uuid.UUID) ([]Group, error) {
	groups, err := loadActive(ctx, q, tenantID)
	if err != nil || len(groups) == 0 {
		return nil, err
	}
	links, err := loadLinks(ctx, q, tenantID)
	if err != nil {
		return nil, err
	}
	var it itemRef
	if err := sqlx.GetContext(ctx, q, &it, itemRefSQL+`
		WHERE fi.id = $1 AND fi.tenant_id = $2`, itemID, tenantID); err != nil {
		return nil, err
	}
	ov, err := loadOverrides(ctx, q, tenantID)
	if err != nil {
		return nil, err
	}
	return applicable([]itemRef{it}, groups, links, ov)[itemID], nil
}

// Resolve memvalidasi pilihan terhadap grup yang berlaku dan mengembalikan
// snapshot + total tambahan harga. Grup wajib tanpa pilihan → pakai pilihan
// default (agar klien lama / self-order tetap jalan); tanpa default → error.
// choiceIDs di luar grup yang berlaku ditolak.
func Resolve(groups []Group, choiceIDs []string) ([]Selected, float64, error) {
	want := map[uuid.UUID]bool{}
	for _, raw := range choiceIDs {
		id, err := uuid.Parse(strings.TrimSpace(raw))
		if err != nil {
			return nil, 0, errors.New("pilihan opsi tidak valid")
		}
		want[id] = true
	}
	selected := []Selected{}
	total := 0.0
	matched := 0
	for _, g := range groups {
		picked := []Choice{}
		for _, c := range g.Choices {
			if want[c.ID] {
				picked = append(picked, c)
			}
		}
		matched += len(picked)
		if len(picked) == 0 && g.Required {
			for _, c := range g.Choices {
				if c.IsDefault {
					picked = append(picked, c)
					if g.MaxSelect == 1 {
						break
					}
				}
			}
			if len(picked) == 0 {
				return nil, 0, fmt.Errorf("pilih %s dulu", g.Name)
			}
		}
		if g.MaxSelect > 0 && len(picked) > g.MaxSelect {
			return nil, 0, fmt.Errorf("%s maksimal %d pilihan", g.Name, g.MaxSelect)
		}
		for _, c := range picked {
			selected = append(selected, Selected{
				GroupID: g.ID.String(), Group: g.Name,
				ChoiceID: c.ID.String(), Choice: c.Name, PriceDelta: c.PriceDelta,
			})
			total += c.PriceDelta
		}
	}
	if matched != len(want) {
		return nil, 0, errors.New("pilihan opsi tidak berlaku untuk menu ini")
	}
	return selected, total, nil
}

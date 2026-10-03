# Spec: Inventory Fase 2 — Resep / Bahan Baku (BOM)

Status: **SELESAI / diimplement & merged ke main** (verifikasi 2026-09-27: migrasi 000105, `recipe_repository.go`+`units.go`, endpoint `/recipe`+`/recipe-menus`, mobile `recipe_editor_screen`; runtime belum diuji device)
Terakhir diperbarui: 2026-09-20
Prasyarat: **Fase 1 sudah live** (per-item stock, opname, rata-rata bergerak,
alert menipis, hook sale/void_return). Lihat `docs/inventory-stock-opname-spec.md`.
Migrasi berikutnya tersedia: **000105**.

Tujuan: menu olahan (mis. Kopi Latte) mengurangi **bahan baku** (biji, susu,
gelas) lewat **resep**, bukan stok item jual. Bekerja lintas mode tenant; no-op
untuk item tanpa resep.

---

## 0. Keputusan desain (RESOLVED — dikonfirmasi owner 2026-09-20)

| # | Topik | Keputusan | Konsekuensi |
|---|---|---|---|
| E1 | **Penyimpanan bahan baku** | **Reuse `fnb_items`** dgn `kind='ingredient'` + flag `is_sellable`. Bahan baku = baris fnb_items yang **tidak dijual** (disembunyikan dari kasir/etalase). | Semua mesin Fase 1 (movements, opname, rata-rata bergerak, alert, kartu stok) **dipakai ulang tanpa perubahan**. Tak ada tabel/handler paralel. Hanya tambah `recipes`+`recipe_lines`. |
| E2 | **Item campuran** | **Boleh**: satu item bisa `track_stock` (dijual langsung) **sekaligus** dipakai sebagai bahan di resep menu lain (mis. air botol dijual + jadi bahan es teh). | Deduksi resep & deduksi item-jadi hidup berdampingan; lihat E4 utk urutan. |
| E3 | **Konversi satuan** | **Didukung** untuk satu-keluarga: berat (`g` base; `kg`=1000), volume (`ml` base; `l`=1000), hitung (`pcs`). Faktor **baked-in code**, bukan per-tenant. Konversi lintas-keluarga (mis. g↔ml) **ditolak**. | Stok bahan disimpan dalam **satuan dasar** (g/ml/pcs). UI boleh input kg/l; dikonversi server-side. Resep qty boleh pakai satuan mana pun se-keluarga. |
| E4 | **Item punya resep DAN track_stock** | Resep **menang**: bila item punya resep aktif, penjualannya mengurangi **bahan baku** via resep; `stock_qty` item-jadi **diabaikan** untuk deduksi & ketersediaan. `track_stock` item-jadi tetap boleh dipakai untuk barang jadi non-resep. | Tidak ada dobel-kurang. Satu item = "resep-based" ATAU "stock-based" saat dijual, ditentukan ada/tidaknya resep. |
| E5 | **Ketersediaan item ber-resep** | Stok efektif = `min over bahan( floor(stock_bahan / qty_per_porsi_base) )` = "cukup untuk N porsi". Bila `allow_negative=false` & N=0 → item disable di kasir. | Badge kasir tampil "N porsi" bukan qty. |
| E6 | **Titik potong & idempotensi** | **Sama seperti Fase 1**: hook `sale` saat order completed/paid; `void_return` saat batal/soft-delete. Karena bahan = `fnb_items`, movement tetap ber-`item_id`; unique index `(tenant,ref_type,ref_id,item_id,reason)` yang ada **sudah cukup** (tiap bahan item_id beda). | **Tak perlu ubah `stock_movements`.** Idempotensi gratis. |
| E7 | **Valuasi resep (HPP)** | HPP porsi = `Σ qty_per_porsi_base × cost_price_bahan`. Rata-rata bergerak bahan sudah dari Fase 1. Angka margin nyusul di Fase 3; struktur sudah siap. | Snapshot `unit_cost` pada movement `sale` bahan = cost bahan saat itu → HPP historis akurat. |
| E8 | **Resep bertingkat (sub-recipe)** | **Di luar Fase 2.** Bahan baku tak boleh punya resep sendiri (tolak di validasi). | Cegah rekursi. Bisa dibuka nanti. |

---

## 1. Perubahan schema (migrasi 000105)

### 1.1 Kolom `fnb_items` (peran ingredient / non-jual)
```sql
ALTER TABLE fnb_items
  ADD COLUMN IF NOT EXISTS is_sellable boolean NOT NULL DEFAULT true;
-- kind sudah ada (Fase 1): tambah nilai valid 'ingredient'.
-- Bahan baku murni: is_sellable=false, kind='ingredient', track_stock=true.
-- Item campuran (dijual + jadi bahan): is_sellable=true, track_stock=true,
--   boleh muncul sbg recipe_line di menu lain.
CREATE INDEX IF NOT EXISTS idx_fnb_items_sellable
  ON fnb_items (tenant_id) WHERE is_sellable;
```
Catatan: `is_sellable=false` → **dikecualikan** dari:
- katalog kasir (`GET /fnb` untuk POS) & etalase publik,
- laporan penjualan/produk,
tapi **tetap** muncul di layar Inventory/Stok (punya stok & opname).

### 1.2 Resep
```sql
CREATE TABLE IF NOT EXISTS recipes (
  id         uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  item_id    uuid NOT NULL REFERENCES fnb_items(id) ON DELETE CASCADE, -- item JUAL
  is_active  boolean NOT NULL DEFAULT true,   -- nonaktif = kembali ke stock-based
  yield_qty  numeric(14,3) NOT NULL DEFAULT 1, -- 1 resep menghasilkan N porsi (biasanya 1)
  note       text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, item_id)
);

CREATE TABLE IF NOT EXISTS recipe_lines (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  recipe_id     uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  ingredient_id uuid NOT NULL REFERENCES fnb_items(id) ON DELETE RESTRICT, -- item BAHAN
  qty           numeric(14,3) NOT NULL CHECK (qty > 0), -- per 1 porsi (yield)
  unit          varchar(16) NOT NULL,   -- satuan qty (harus se-keluarga dgn unit bahan)
  note          text NOT NULL DEFAULT '',
  UNIQUE (recipe_id, ingredient_id)
);
CREATE INDEX IF NOT EXISTS idx_recipe_lines_ingredient
  ON recipe_lines (ingredient_id);   -- utk "resep apa saja yg pakai bahan ini"
```
Validasi aplikasi (bukan constraint DB):
- `item_id` harus `is_sellable=true` (yang dijual).
- `ingredient_id` harus **bukan** item yang punya resep aktif (cegah sub-recipe, E8).
- `ingredient_id` harus `track_stock=true` (kalau tidak, deduksi tak bermakna) —
  UI otomatis nyalakan track saat item dipilih jadi bahan.
- `unit` recipe_line harus **se-keluarga** dgn `unit` bahan (E3); tolak bila beda keluarga.

### 1.3 `stock_movements`
**Tidak berubah.** Bahan = `fnb_items`, jadi `item_id` movement menampung bahan
apa adanya. Reason tetap `sale`/`void_return`/`restock`/`opname_adjust`/`waste`/`manual`.
Untuk audit, `note` movement `sale` bahan boleh diisi "via resep: {nama menu} ×{qty}".

### 1.4 Down migration
Drop `recipe_lines`, `recipes`, kolom `is_sellable`. (Item bahan tetap tinggal
sebagai fnb_items; owner bisa hapus manual.)

---

## 2. Konversi satuan (E3)

Fungsi murni di `internal/inventory/units.go`:
```go
// keluarga & faktor ke satuan dasar.
var unitToBase = map[string]struct{ base string; factor float64 }{
  "g":  {"g", 1},   "kg": {"g", 1000},
  "ml": {"ml", 1},  "l":  {"ml", 1000},
  "pcs":{"pcs",1},  "porsi":{"pcs",1}, // dsb (extensible)
}
// ConvertToBase(qty, fromUnit) -> (qtyBase, baseUnit, err)
// SameFamily(a,b) -> bool
```
- **Stok bahan** disimpan dalam **satuan dasar** (`fnb_items.unit` bahan = base unit; g/ml/pcs).
- **Restock**: API terima `{qty, unit}` → konversi ke base sebelum `applyMovement`.
  (Beli 1 kg → qty=1, unit="kg" → +1000 g.)
- **Recipe line**: simpan `qty`+`unit` apa adanya; saat deduksi konversi ke base bahan.
- Satuan tak dikenal → treat as opaque count (factor 1, family = dirinya sendiri);
  konversi lintas satuan tak dikenal ditolak. Aman & tak blokir Fase 1 existing.

---

## 3. Backend

### 3.1 Modul & repo
Perluas `internal/inventory`:
- `recipe_repository.go`: CRUD resep (`GetRecipe(itemID)`, `UpsertRecipe`,
  `DeleteRecipe`, `ListRecipesForIngredient(ingredientID)`), semua tenant-scoped.
- `service.go`: validasi (§1.2), konversi (§2), expose `RecipeFor(itemID)` untuk hook.
- `units.go`: konversi.

### 3.2 Hook `sale` (perluas `applySaleTx`/`ApplySaleTx`)
Pseudocode saat item terjual qty `q`:
```
rec := activeRecipeFor(item_id)
if rec != nil {
    for line in rec.lines {
        base := convertToBase(line.qty, line.unit)      // per porsi
        need := base * q * ... (yield handling)
        applyMovementTx(ingredient_id, -need, reason=sale,
            ref=sales_order/booking, note="via resep {menu}")
    }
} else if item.track_stock {
    applyMovementTx(item_id, -q, reason=sale, ref=...)   // Fase 1 existing
}
```
- `void_return` = kebalikannya (perluas `ReturnSaleTx`/`ReturnBookingSaleTx`):
  bila item ber-resep, kembalikan tiap bahan; else kembalikan item.
- Idempotensi: unique `(tenant,ref_type,ref_id,item_id,reason)` — tiap bahan
  `item_id` unik → aman saat retry (E6). **Tak ubah index.**

### 3.3 Guard ketersediaan (E5, `CheckAvailable`)
Saat add item / sebelum settle bila `allow_negative=false`:
```
rec := activeRecipeFor(item_id)
if rec != nil {
    porsiMampu := +inf
    for line in rec.lines:
        base := convertToBase(line.qty, line.unit)
        porsiMampu = min(porsiMampu, floor(ingredient.stock_qty / base))
    if qtyDiminta > porsiMampu: tolak ("bahan {X} kurang, cukup {porsiMampu} porsi")
} else if item.track_stock:
    (cek Fase 1 existing)
```

### 3.4 Perluas `GET /fnb` (katalog kasir)
Untuk item ber-resep, sertakan:
- `has_recipe: true`, `recipe_portions: N` (stok efektif = §3.5),
- badge status kasir pakai N (bukan stock_qty).
Item `is_sellable=false` **tidak** dikirim ke katalog kasir.

### 3.5 Hitung porsi efektif
Helper `EffectivePortions(itemID)` = `min floor(stock_bahan/base_qty)` untuk badge
& laporan. Dihitung on-read (join recipes+lines+items), tak di-cache di Fase 2
(volume item kecil; optimasi nanti bila perlu).

---

## 4. API (endpoint baru)

Grup `adminArea.Group("/admin/inventory")` (operasional, gated modul + plan):

| Method | Path | Permission | Fungsi |
|---|---|---|---|
| GET | `/inventory/items/:id/recipe` | `inventory.read` | baca resep item (lines + nama/satuan bahan) |
| PUT | `/inventory/items/:id/recipe` | `inventory.adjust` | upsert resep (set lines; validasi §1.2) |
| DELETE | `/inventory/items/:id/recipe` | `inventory.adjust` | hapus resep (kembali stock-based) |
| GET | `/inventory/ingredients` | `inventory.read` | daftar bahan baku (fnb_items kind=ingredient / is_sellable=false) |
| POST | `/inventory/ingredients` | `inventory.adjust` | buat bahan baku baru (nama, unit, stok awal, cost) |

Catatan:
- Membuat bahan baku = INSERT `fnb_items` (`is_sellable=false, kind='ingredient',
  track_stock=true, price=0`) — reuse repo fnb + set flag. Bisa juga jadikan item
  jual biasa menjadi bahan lewat centang di picker resep.
- Endpoint `GET /inventory/items` (Fase 1) tambah filter `?role=ingredient|sellable|all`.

Body `PUT .../recipe`:
```json
{
  "yield_qty": 1,
  "lines": [
    {"ingredient_id":"...", "qty":18, "unit":"g",  "note":"biji"},
    {"ingredient_id":"...", "qty":150,"unit":"ml", "note":"susu"},
    {"ingredient_id":"...", "qty":1,  "unit":"pcs","note":"gelas"}
  ]
}
```

---

## 5. Mobile (UI/UX)

### 5.1 Editor menu — tab/section "Resep"
Di `fnb_menu_screen.dart`, saat modul inventory aktif, tambah section **"Resep bahan"**
(di bawah "Lacak stok"):
- Toggle **"Pakai resep bahan baku"**. ON → item jadi resep-based (E4): field stok
  langsung disembunyikan, ganti daftar bahan.
- Daftar baris bahan: pilih bahan (picker) + qty + satuan (dropdown se-keluarga).
- Tombol **"+ Tambah bahan"**; picker bahan menampilkan bahan baku + item track_stock
  lain, dgn tombol **"Buat bahan baru"** (nama+satuan) inline.
- Ringkasan: "HPP ± Rp{Σ qty×cost}" (bila cost bahan terisi) + "Cukup untuk {N} porsi".

### 5.2 Layar Stok — tab "Bahan baku"
Di `inventory_screen.dart`, tambah filter/segment: **Item Jual** | **Bahan Baku**.
Bahan baku pakai kartu & sheet yang sama (Terima/Rusak/Koreksi/Opname) — reuse penuh.

### 5.3 Kasir
Badge item ber-resep tampil **"{N} porsi"** / "Habis" berdasar `recipe_portions`.
Item is_sellable=false tak muncul (sudah difilter backend).

### 5.4 Model & repo
- `menu_item.dart`: tambah `hasRecipe`, `recipePortions`.
- `inventory.dart`: `Recipe`, `RecipeLine`, `Ingredient`.
- `inventory_repository.dart`: `getRecipe/putRecipe/deleteRecipe/ingredients/createIngredient`.

---

## 6. Laporan (perluas ReportKind.stok)

- **Nilai stok** kini termasuk bahan baku (Σ qty×cost).
- **HPP & margin per menu** (nyambung Fase 3): HPP = Σ bahan; margin = harga − HPP.
- **Konsumsi bahan** (opsional): total bahan terpakai periode (dari movement `sale`
  bahan) — berguna utk perencanaan belanja.

---

## 7. Edge case & test checklist

- [ ] Item ber-resep terjual → hanya bahan berkurang, `stock_qty` item tak tersentuh (E4).
- [ ] Item campuran (dijual + jadi bahan): jual langsung kurangi dirinya; jadi bahan di menu lain kurangi via resep — tak bentrok.
- [ ] Konversi: resep 18g, stok bahan dalam g → benar; beli 1kg → +1000g; resep pakai kg utk bahan bersatuan g → dikonversi; g↔ml ditolak.
- [ ] `allow_negative=false`: menu ditolak bila salah satu bahan kurang; pesan sebut bahan & porsi tersisa.
- [ ] Void/soft-delete order menu ber-resep → semua bahan kembali (idempoten).
- [ ] Retry settle → tak dobel-kurang bahan (unique ref per item_id).
- [ ] Sub-recipe ditolak: bahan yang punya resep tak bisa dipilih jadi bahan (E8).
- [ ] Bahan (is_sellable=false) tak muncul di katalog kasir/etalase/laporan penjualan.
- [ ] Nonaktifkan resep (is_active=false) → item kembali stock-based (pakai stock_qty bila track_stock).
- [ ] Opname & alert menipis berlaku utk bahan baku (reuse Fase 1).
- [ ] Hapus bahan yang masih dipakai resep → ditolak (FK RESTRICT) dgn pesan jelas.

---

## 8. Urutan implementasi (increment)

1. **Migrasi 000105**: kolom `is_sellable`, tabel `recipes`+`recipe_lines`, index.
2. **units.go**: konversi + test unit murni.
3. **recipe_repository.go + service**: CRUD + validasi (§1.2) + `RecipeFor`/`EffectivePortions`.
4. **Hook**: perluas `ApplySaleTx`/`ReturnSaleTx`/booking variants + `CheckAvailable` (§3.2–3.3).
5. **API**: endpoint resep + ingredients + filter role di items; perluas `GET /fnb` (`has_recipe`,`recipe_portions`); exclude is_sellable=false dari katalog/etalase.
6. **Mobile**: model+repo → editor resep (5.1) → tab bahan baku (5.2) → badge porsi kasir (5.3).
7. **Laporan**: nilai stok termasuk bahan; (HPP/margin bisa nyusul Fase 3).

Tiap langkah: `go build ./...` + `flutter analyze` bersih sebelum commit; push
langsung ke main (tanpa PR) sesuai preferensi owner.

---

## 9. Utang teknis / lanjutan

- Sub-recipe / resep bertingkat (E8) — dibuka bila ada kebutuhan.
- Konversi satuan custom per tenant (mis. "sachet"=X g) — sekarang baked-in.
- Cache `recipe_portions` bila jumlah item besar (sekarang on-read).
- Waste bahan baku granular per resep (sekarang waste manual per bahan).
- Integrasi PO/supplier utk restock bahan — belum dicakup.

# Spec: Inventory & Stock Opname (Katalog Jualan Universal)

Status: **SELESAI / diimplement & merged ke main** (verifikasi 2026-09-27: migrasi 000103, modul `internal/inventory`, hook `ApplySaleTx`/`ReturnSaleTx`, mobile `inventory_screen`; runtime belum diuji device)
Terakhir diperbarui: 2026-09-19
Pemilik keputusan: owner produk
Migrasi berikutnya tersedia: **000103** (000102 = cleanup direct_sale sudah dibuat)

Fitur **inventory (stok)** + **stock opname** untuk Bookinaja, bekerja di semua
mode tenant (`pos_only`, `booking_only`, `booking_pos`) dan beragam jenis usaha
(kafe, resto, ritel/toko, rental jasa/waktu). Roadmap bertahap **Fase 1 → 2 → 3**;
dokumen ini merinci ketiganya agar Fase 1 tak menutup jalan Fase 2/3.

Daftar isi:
1. Temuan verifikasi (basis desain)
2. Konsep & prinsip inti
3. Reframe fnb → katalog universal
4. Keputusan desain (resolved)
5. Model data + DDL (Fase 1)
6. Backend: service, hook point, idempotensi
7. API (endpoint + permission)
8. Alur end-to-end
9. Mobile (UI/UX)
10. Laporan
11. Fase 2 - Resep/Bahan Baku (BOM)
12. Fase 3 - Valuasi & HPP
13. Matriks per mode
14. Edge case & test checklist
15. Rollout / urutan implementasi
16. Utang teknis & catatan lanjutan

---

## 1. Temuan verifikasi codebase & produksi (basis desain)

1. **Mode resource `direct_sale`/`hybrid` sudah dihapus** (migrasi `000097`):
   `resources.operating_mode` dikunci `'timed'`. Resource = kapasitas waktu
   (booking), **tak pernah** butuh stok.
2. **`fnb_items` = katalog jualan TUNGGAL** (kasir mobile `MenuItem` ← fnb).
3. **Sisa `direct_sale` sudah dibersihkan** (PR cleanup, migrasi 000102): default
   `order_kind`→`menu`, `item_type`→`fnb`. Verifikasi produksi 2026-09-19: 0 baris
   `direct_sale`/`hybrid` di `order_kind`/`item_type`/`operating_mode`.

**Implikasi:** inventory menempel pada **satu tabel = `fnb_items`**. Resource
dikecualikan total.

Referensi kode yang dipakai spec ini:
- Katalog: `backend/internal/fnb/{model,handler,repository}.go`; rute `fnbGroup` di
  `router/protected/router.go:521`.
- Pola opt-in per-tenant: modul `cash` (`internal/cash`, setelan = kolom di tabel
  `tenants`, mis. `cash_drawer_enabled`), migrasi 076/077.
- Pola sesi + selisih: `cash.Session`/`cash.Movement` (`internal/cash/model.go`).
- Titik potong pembayaran: `sales.Repository.SettleCash` (repo.go:479),
  `ApplyManualSettlementPayment` (repo.go:760), `SetFulfillmentStatus` (dine-in/
  takeaway → 'ready'), gate `completesOnSettleSQL` (repo.go:477).
- Permission: `backend/internal/tenant/permissions.go`.
- Laporan mobile: `mobile/.../screens/reports_screen.dart` (`ReportKind`),
  `report_section_export.dart`.

---

## 2. Konsep & prinsip inti

### 2.1 Definisi
- **Inventory / stok**: jumlah barang fisik saat ini (masuk → keluar → sisa).
- **Stock opname**: hitung fisik berkala; bandingkan sistem vs fisik; rekam
  **selisih (variance)**; sesuaikan sistem ke fisik. = "Rekap Kas untuk barang".

### 2.2 Opt-in dua lapis (kunci lintas-mode)
1. **Modul per tenant** (`inventory_enabled`) - seperti modul cash. Default MATI.
2. **Flag `track_stock` per item** - hanya item yang dicentang yang dilacak.

Item `track_stock=false` → perilaku **persis seperti sekarang** (`is_available`
Ready/Habis). Zero regresi untuk tenant/booking/jasa.

### 2.3 Ledger-based
Stok = `SUM(delta)` dari `stock_movements`. Kolom cache `fnb_items.stock_qty`
di-maintain **dalam transaksi yang sama** dengan penulisan movement (bukan trigger,
agar eksplisit & mudah diuji). Sumber kebenaran tetap ledger - cache bisa
di-rebuild kapan saja: `stock_qty = COALESCE(SUM(delta),0)`.

---

## 3. Reframe `fnb_items` → Katalog Produk universal

Tabel & endpoint **tetap `fnb_*`** (hindari migrasi berisiko + wiring luas). Yang
berubah:
- **UI label mode-aware**: F&B lihat "Menu", ritel lihat "Produk/Katalog".
  Diturunkan dari `app_mode` + `kind` item (tanpa ubah schema kata "fnb").
- **Tambah dimensi kolom** (lihat DDL §5).

---

## 4. Keputusan desain (RESOLVED)

| # | Topik | Keputusan |
|---|---|---|
| D1 | Tipe kuantitas | `NUMERIC(14,3)` - **mendukung pecahan** (kg/ml/timbangan & bahan baku Fase 2). UI boleh membatasi step per item lewat `unit` (mis. `pcs` → step 1). |
| D2 | Titik potong stok (`sale`) | Saat order **menjadi `completed`/`paid`** (bukan saat dibuat). Reuse gate `completesOnSettleSQL` + `SetFulfillmentStatus`. Order gagal-bayar tak menggerus stok. |
| D3 | Selama opname berjalan | **Tidak** mengunci penjualan. `system_qty` di-snapshot saat baris diisi; `variance` & `opname_adjust` dihitung saat **tutup** terhadap `stock_qty` live (rekonsiliasi via movement bertimestamp). |
| D4 | Stok habis | **Opsi per tenant** `inventory_allow_negative` (default `false` = blokir jual saat ≤0; `true` = izinkan minus + peringatan). |
| D5 | Valuasi (Fase 3) | **Rata-rata bergerak (weighted moving average)**. Hindari FIFO/lot di awal. |
| D6 | Permission | `inventory.read` / `inventory.adjust` / `inventory.opname`. Adjust & opname **owner-only default**, bisa diberikan ke staf. Read boleh diberikan luas. |
| D7 | Auto habis | `inventory_auto_out_of_stock` (opsional per tenant): saat `stock_qty ≤ 0` set `is_available=false` otomatis; saat restock >0 balik `true` bila sebelumnya di-auto-nol-kan. |
| D8 | Multi-outlet | Di luar cakupan (1 tenant = 1 lokasi). Disiapkan jalur: bila perlu, tambah `location_id` ke movements + cache per lokasi. |

---

## 5. Model data + DDL (Fase 1)

### 5.1 Setelan tenant (mirror pola cash)
```sql
-- migrasi 000103 (up)
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS inventory_enabled            boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS inventory_allow_negative     boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS inventory_auto_out_of_stock  boolean NOT NULL DEFAULT false;
```

### 5.2 Kolom katalog (`fnb_items`)
```sql
ALTER TABLE fnb_items
  ADD COLUMN IF NOT EXISTS kind                 varchar(16)  NOT NULL DEFAULT 'other',
  ADD COLUMN IF NOT EXISTS sku                  varchar(64),
  ADD COLUMN IF NOT EXISTS unit                 varchar(16)  NOT NULL DEFAULT 'pcs',
  ADD COLUMN IF NOT EXISTS track_stock          boolean      NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stock_qty            numeric(14,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS low_stock_threshold  numeric(14,3),
  ADD COLUMN IF NOT EXISTS cost_price           numeric(14,2) NOT NULL DEFAULT 0;

-- kind: 'food' | 'drink' | 'retail' | 'service' | 'other'
-- SKU unik per tenant BILA diisi (partial unique)
CREATE UNIQUE INDEX IF NOT EXISTS uniq_fnb_items_tenant_sku
  ON fnb_items (tenant_id, sku) WHERE sku IS NOT NULL AND sku <> '';
-- alert menipis cepat
CREATE INDEX IF NOT EXISTS idx_fnb_items_low_stock
  ON fnb_items (tenant_id) WHERE track_stock AND low_stock_threshold IS NOT NULL;
```

### 5.3 Ledger mutasi stok
```sql
CREATE TABLE IF NOT EXISTS stock_movements (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  item_id       uuid NOT NULL REFERENCES fnb_items(id) ON DELETE CASCADE,
  delta         numeric(14,3) NOT NULL,          -- + masuk / - keluar
  reason        varchar(24) NOT NULL,            -- restock|sale|void_return|opname_adjust|waste|manual
  ref_type      varchar(24),                     -- sales_order|booking|opname|null
  ref_id        uuid,
  unit_cost     numeric(14,2),                   -- utk valuasi (rata-rata bergerak)
  note          text NOT NULL DEFAULT '',
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_name    text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_movements_reason_check
    CHECK (reason IN ('restock','sale','void_return','opname_adjust','waste','manual'))
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_item
  ON stock_movements (tenant_id, item_id, created_at DESC);

-- IDEMPOTENSI: satu (ref_type, ref_id, item, reason) hanya boleh sekali
-- (cegah dobel-kurang saat retry webhook/settlement). NULL ref = manual/opname.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_stock_movements_ref
  ON stock_movements (tenant_id, ref_type, ref_id, item_id, reason)
  WHERE ref_id IS NOT NULL;
```

### 5.4 Sesi opname (mirror cash.Session)
```sql
CREATE TABLE IF NOT EXISTS stock_opname_sessions (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  status      varchar(12) NOT NULL DEFAULT 'open',   -- open|closed|cancelled
  started_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  started_by_name text NOT NULL DEFAULT '',
  started_at  timestamptz NOT NULL DEFAULT now(),
  closed_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  closed_at   timestamptz,
  note        text NOT NULL DEFAULT '',
  CONSTRAINT stock_opname_status_check CHECK (status IN ('open','closed','cancelled'))
);
-- Maks 1 sesi opname 'open' per tenant.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_opname_open_per_tenant
  ON stock_opname_sessions (tenant_id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS stock_opname_lines (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  session_id   uuid NOT NULL REFERENCES stock_opname_sessions(id) ON DELETE CASCADE,
  item_id      uuid NOT NULL REFERENCES fnb_items(id) ON DELETE CASCADE,
  system_qty   numeric(14,3) NOT NULL,     -- snapshot stok saat baris diinput
  counted_qty  numeric(14,3),              -- fisik (diisi staf); NULL = belum
  variance     numeric(14,3),             -- diisi saat tutup: counted - stok_live
  note         text NOT NULL DEFAULT '',
  UNIQUE (session_id, item_id)
);
```

### 5.5 Down migration
Drop tabel opname (lines→sessions), `stock_movements`, kolom `fnb_items`, kolom
`tenants`. (Data stok hilang saat rollback - dokumentasikan.)

---

## 6. Backend: service, hook point, idempotensi

Modul baru `internal/inventory` (service + repository + handler), pola sama seperti
`internal/cash`.

### 6.1 Primitive: `applyMovement(tx, m)`
Semua perubahan stok lewat satu fungsi, dalam transaksi:
1. INSERT `stock_movements` (kena unique idempotensi bila ref diisi → `ON CONFLICT DO NOTHING`, deteksi apakah benar-benar tersisip).
2. UPDATE `fnb_items.stock_qty = stock_qty + delta` untuk item (baris yang sama dikunci `FOR UPDATE`).
3. Bila D7 `inventory_auto_out_of_stock`: set `is_available` sesuai `stock_qty>0`.
4. (Fase 3) update `cost_price` rata-rata bergerak saat `reason='restock'`:
   `cost_price = (stock_qty_lama*cost_lama + delta*unit_cost) / (stock_qty_lama+delta)`.

### 6.2 Hook `sale` (kurang stok)
Titik: transisi order → `completed`/`paid` (D2). Untuk tiap `sales_order_items`
yang item-nya `track_stock`:
- `applyMovement(delta=-qty, reason='sale', ref_type='sales_order', ref_id=order.id)`.
- Idempoten via unique index (ref+item+reason) → aman saat retry.
- **Guard stok minus (D4)**: bila `inventory_allow_negative=false`, checkout **memvalidasi lebih awal** (saat add item / sebelum settle) menolak qty > stok tersedia; validasi kedua di titik potong sebagai jaring pengaman.
Implementasi menempel di: `SettleCash`, `ApplyManualSettlementPayment`, dan
`SetFulfillmentStatus`→'ready' (dine-in/takeaway). Idempotensi memastikan hanya
salah satu yang efektif mengurangi.

### 6.3 Hook `void_return` (kembalikan stok)
Saat order/booking dibatalkan **atau** di-soft-delete **setelah** pernah `sale`:
- Untuk tiap item yang punya movement `sale` pada order itu → `applyMovement(delta=+qty, reason='void_return', ref_type='sales_order', ref_id=order.id)`.
- Idempoten (ref+item+reason unik). WAJIB, sejalan aturan soft-delete laporan.

### 6.4 Jalur keluar lain
- **Booking add-on F&B** (`order_items` terkait booking): perlakukan sama - kurang saat booking terbayar/selesai, kembalikan saat batal.
- **Order online / self-order**: titik potong = konfirmasi/lunas (D2), bukan saat order dibuat.

### 6.5 Opname (buka → isi → tutup)
- **Buka**: buat `stock_opname_sessions` (guard 1 open/tenant). Tak menyalin baris (item bisa banyak) - baris dibuat saat diisi.
- **Isi baris**: untuk tiap item, simpan `system_qty = stock_qty saat itu` + `counted_qty`. Boleh diisi bertahap.
- **Tutup**: untuk tiap baris berisi `counted_qty`, hitung `variance = counted_qty − stock_qty(live)`; bila `variance ≠ 0` → `applyMovement(delta=variance, reason='opname_adjust', ref_type='opname', ref_id=session.id)`. Set sesi `closed`. (D3: tidak mengunci penjualan; variance dihitung terhadap live saat tutup.)
- **Batal**: sesi `cancelled`, tanpa movement.

---

## 7. API (endpoint + permission)

Grup baru `adminArea.Group("/inventory")` (mirror `fnbGroup`/`cashGroup`).
Semua butuh modul aktif (`inventory_enabled`) - middleware/guard kembalikan 409/404
bila mati.

| Method | Path | Permission | Fungsi |
|---|---|---|---|
| GET | `/inventory/settings` | `inventory.read` | baca setelan tenant |
| PUT | `/inventory/settings` | `settings.content` / owner | ubah enable/allow_negative/auto_oos |
| GET | `/inventory/items` | `inventory.read` | daftar item + stok + status (aman/menipis/habis) |
| POST | `/inventory/movements` | `inventory.adjust` | restock / waste / manual (delta + reason + unit_cost + note) |
| GET | `/inventory/items/:id/movements` | `inventory.read` | kartu stok (riwayat) |
| GET | `/inventory/opname/current` | `inventory.read` | sesi opname terbuka + baris |
| POST | `/inventory/opname/open` | `inventory.opname` | buka sesi |
| PUT | `/inventory/opname/line` | `inventory.opname` | upsert baris (item + counted_qty) |
| POST | `/inventory/opname/close` | `inventory.opname` | tutup + generate adjust |
| POST | `/inventory/opname/cancel` | `inventory.opname` | batalkan sesi |
| GET | `/inventory/report` | `inventory.read` | ringkasan stok + nilai (Fase 3) untuk laporan |

Kolom stok juga ikut di response `GET /fnb` (agar katalog kasir tahu qty/status)
dan diterima di `POST/PUT /fnb` (set `track_stock`, `unit`, `kind`, `sku`,
`low_stock_threshold`, `cost_price`, restock awal opsional).

### 7.1 Permission (`tenant/permissions.go`)
Tambah:
```go
PermissionInventoryRead   = "inventory.read"
PermissionInventoryAdjust = "inventory.adjust"   // restock/waste/manual
PermissionInventoryOpname = "inventory.opname"
```
Preset: `read` boleh masuk preset staf yang punya `pos.read`/`fnb.read`; `adjust`
& `opname` **default MATI** (owner-only), bisa diberikan manual. Backfill migrasi
opsional: beri `inventory.read` ke role yang sudah punya `fnb.read`.

---

## 8. Alur end-to-end (Fase 1)

1. **Aktifkan modul**: owner nyalakan Inventory di Setelan → pilih kebijakan stok
   minus & auto-habis.
2. **Tandai item**: di editor katalog, centang "Lacak stok", isi satuan, stok awal
   (restock), ambang menipis, harga beli (opsional).
3. **Restock**: layar "Terima stok" → +qty (+harga beli) → movement `restock`.
4. **Jual**: checkout POS/online/booking-addon → saat lunas/selesai → movement
   `sale` (−qty). Bila stok minus dilarang & qty > stok → checkout menolak.
5. **Void/Hapus**: order dibatalkan/dihapus → movement `void_return` (+qty).
6. **Opname**: buka sesi → hitung fisik → tutup → `opname_adjust` menyamakan.
7. **Alert**: item ≤ ambang → badge di katalog + notifikasi inbox/push (opsional).

---

## 9. Mobile (UI/UX)

Reuse komponen & pola yang ada (kartu, rekap kas, section laporan).

- **Setelan Inventory** (baru, gated modul): toggle aktif, stok minus, auto-habis.
- **Editor item katalog** (`fnb` editor): tambah field "Lacak stok" (switch) →
  saat ON tampilkan satuan (`unit`), stok saat ini (read-only), ambang menipis,
  harga beli; + tombol "Terima stok".
- **Badge stok di katalog kasir**: chip qty + warna (aman/menipis/habis). Bila
  `allow_negative=false` & stok 0 → item disable / tak bisa +.
- **Layar "Terima stok" (Restock)**: pilih item, qty, harga beli, catatan.
- **Layar Stock Opname** (pola Rekap Kas): daftar item terlacak, input hitungan
  fisik per item, ringkasan selisih, tombol Tutup (konfirmasi) → hasil.
- **Section Laporan "Stok"** (`ReportKind.stok`, muncul bila modul aktif): lihat §10.

Semua layar hanya muncul bila `inventory_enabled` & user punya izin terkait.

---

## 10. Laporan (menyatu ke hub Laporan)

`ReportKind.stok` (mode-aware, gated modul + `inventory.read`):
- **Stok saat ini**: item, qty, satuan, status, nilai stok (Σ qty×cost, Fase 3).
- **Kartu stok**: riwayat movement per item (masuk/keluar/penyesuaian + aktor).
- **Hasil opname**: selisih per sesi (audit, pola seperti "Transaksi Dihapus").
- **Waste / paling tergerus** (opsional).
Export PDF/Excel via `report_section_export` yang ada.

---

## 11. Fase 2 - Resep / Bahan Baku (BOM)

Untuk F&B: menu jadi mengurangi **bahan baku**, bukan stok item jual.

```sql
CREATE TABLE inventory_ingredients (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  unit varchar(16) NOT NULL DEFAULT 'gr',      -- gr|ml|pcs|...
  stock_qty numeric(14,3) NOT NULL DEFAULT 0,
  low_stock_threshold numeric(14,3),
  cost_price numeric(14,2) NOT NULL DEFAULT 0
);
CREATE TABLE recipes (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES fnb_items(id) ON DELETE CASCADE,
  UNIQUE (tenant_id, item_id)
);
CREATE TABLE recipe_lines (
  recipe_id uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  ingredient_id uuid NOT NULL REFERENCES inventory_ingredients(id) ON DELETE RESTRICT,
  qty_per_unit numeric(14,3) NOT NULL,          -- 1 latte = 18gr kopi + 200ml susu
  PRIMARY KEY (recipe_id, ingredient_id)
);
```
- `stock_movements` diperluas dengan kolom opsional `ingredient_id` (atau tabel
  `ingredient_movements` sejajar - putuskan saat implement; rekomendasi: kolom
  nullable + `item_id` nullable, tepat satu terisi).
- Saat item ber-resep terjual: untuk tiap `recipe_lines`, kurangi bahan
  `delta = -qty_jual × qty_per_unit` (reason `sale`, ref sales_order).
- Item bisa **campuran**: `track_stock` sederhana (barang jadi) ATAU punya resep
  (bahan baku). Bila punya resep, `track_stock` item diabaikan; stok efektif =
  min(floor(bahan/i)) - ditampilkan sebagai "cukup untuk N porsi".
- Alert & opname berlaku untuk bahan baku juga.

Kompleksitas: konversi satuan, waste bahan, resep bertingkat (sub-recipe) →
di luar Fase 2 awal.

---

## 12. Fase 3 - Valuasi & HPP

Tanpa tabel baru signifikan:
- **Rata-rata bergerak** (D5) di-maintain saat `restock` (§6.1).
- **Nilai stok** = Σ(`stock_qty` × `cost_price`) item + bahan baku.
- **HPP terjual** = Σ(qty × cost_price saat jual) → simpan snapshot `unit_cost`
  pada movement `sale` agar historis akurat.
- **Margin per produk** → nyambung ke laporan Laba/Rugi yang ada.
- Laporan: kartu "Nilai stok", "HPP & margin", "Perputaran stok" (opsional).

---

## 13. Matriks penerapan per mode / jenis usaha

| Tenant | Contoh | Modul | Item terlacak |
|---|---|---|---|
| booking_only (jasa/waktu) | Rental PS, futsal, salon | Mati (default) | – |
| booking_only + snack | Rental PS jual minuman | Nyala (opt-in) | Snack/minuman saja |
| pos_only ritel | Toko, butik | Nyala | Per-SKU (mayoritas) |
| pos_only F&B | Kafe, warung, resto | Nyala | Menu (F1) / bahan baku (F2) |
| booking_pos | Biliar + kafe | Nyala | F&B & barang; resource dikecualikan |

Resource (waktu) **tak pernah** masuk inventory. Hanya `fnb_items`.

---

## 14. Edge case & test checklist

- [ ] Item `track_stock=false` → tak ada movement, perilaku lama utuh.
- [ ] Modul mati → endpoint inventory 404/409, UI tersembunyi, checkout normal.
- [ ] `sale` idempoten: retry settle/webhook tak dobel-kurang (unique ref).
- [ ] `void_return` hanya untuk order yang pernah `sale`; batal sebelum lunas → tanpa return.
- [ ] Soft-delete order terbayar → stok kembali (`void_return`).
- [ ] Stok minus dilarang: checkout menolak qty > stok; diizinkan: boleh minus + peringatan.
- [ ] Order dine-in bayar sebelum 'ready' → stok dipotong saat 'ready' (bukan dobel saat settle).
- [ ] Opname tutup saat ada penjualan berjalan → variance dihitung terhadap stok live, konsisten.
- [ ] Auto-habis: stok 0 → is_available false; restock → true (bila di-auto sebelumnya).
- [ ] Rebuild cache `stock_qty` dari ledger = sama dengan cache.
- [ ] Pecahan (kg/ml) tersimpan & tampil benar (NUMERIC 14,3).
- [ ] Permission: staf tanpa `inventory.adjust` tak bisa restock; tanpa `inventory.opname` tak bisa tutup opname.
- [ ] Timezone: snapshot & laporan pakai zona tenant.

---

## 15. Rollout / urutan implementasi (Fase 1)

1. Migrasi `000103`: kolom `tenants` + `fnb_items` + tabel `stock_movements`,
   `stock_opname_sessions/lines` (§5).
2. Permission keys + (opsional) backfill `inventory.read`.
3. Modul `internal/inventory`: `applyMovement`, restock/waste/manual, opname
   open/line/close/cancel, guard idempotensi & stok minus, auto-habis.
4. Hook `sale`/`void_return` di `SettleCash`, `ApplyManualSettlementPayment`,
   `SetFulfillmentStatus`, cancel/soft-delete order, booking add-on F&B.
5. API grup `/inventory` + perluas `GET/POST/PUT /fnb` (kolom stok).
6. Mobile: setelan, editor item (track_stock/unit/threshold/cost + restock),
   badge katalog kasir, layar restock, layar opname, section Laporan "Stok".
7. Reframe UI Menu→Katalog (mode-aware) - kosmetik, bisa menyusul.

Fase 2 & 3 menyusul sebagai milestone terpisah (§11–§12).

---

## 16. Utang teknis & catatan lanjutan

- Rename UI "Menu/F&B" → "Katalog/Produk" mode-aware (kosmetik).
- Multi-outlet (D8) bila dibutuhkan: `location_id` di movements + cache per lokasi.
- Sub-recipe / konversi satuan bahan baku (Fase 2 lanjutan).
- Integrasi supplier / PO (pembelian) - belum dicakup; movement `restock`
  saat ini manual.

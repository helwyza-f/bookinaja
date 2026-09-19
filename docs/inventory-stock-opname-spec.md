# Spec: Inventory & Stock Opname (Katalog Jualan Universal)

Status: **DRAFT / belum diimplement**
Terakhir diperbarui: 2026-09-19
Pemilik keputusan: owner produk

Dokumen ini menganalisis dan menspesifikasikan fitur **inventory (stok)** dan
**stock opname** untuk Bookinaja, yang harus bekerja di semua mode tenant
(`pos_only`, `booking_only`, `booking_pos`) dan beragam jenis usaha (kafe, resto,
ritel/toko, rental jasa/waktu).

Target bertahap: **Fase 1 → Fase 2 → Fase 3** (semua sudah masuk roadmap; dokumen
ini membingkai ketiganya agar Fase 1 tak menutup jalan Fase 2/3).

---

## 0. Temuan verifikasi codebase (basis desain)

Sebelum mendesain, klaim arsitektur diverifikasi langsung ke kode:

1. **"Direct sale" sebagai mode resource / jenis barang sudah dihapus.**
   Migrasi `000097_resource_operating_mode_timed_only.up.sql` memaksa semua
   `resources.operating_mode = 'timed'` dan mengunci constraint ke `'timed'` saja.
   Komentar migrasi: *"Barang yang dijual langsung tanpa jadwal masuk lewat Menu
   (fnb), bukan resource — mirror kasir yang cuma jual satu jenis katalog."*
   → Resource = **kapasitas waktu (booking)**, bukan barang. Tidak pernah butuh stok.

2. **`fnb_items` sudah menjadi katalog jualan TUNGGAL untuk kasir.**
   Kasir mobile (`models/menu_item.dart` → `MenuItem`) memuat item dari fnb
   (`is_available`, kategori via `utils/fnb_category.dart`). Tidak ada katalog kedua.

3. **Sisa "direct_sale" yang masih ada BUKAN katalog**, hanya label internal:
   - `sales_orders.order_kind` default `'direct_sale'` (migrasi 000060) — label
     pembukuan untuk sales order generik (non-menu, non-booking).
   - `sales_order_items.item_type` default `'direct_sale'` — sisa lama.
   Keduanya tidak memunculkan produk yang bisa dijual dari UI. Aman; jadwalkan
   pembersihan/rename terpisah (lihat §9).

**Implikasi:** Inventory hanya perlu menempel pada **satu tabel katalog =
`fnb_items`**. Resource dikecualikan total. Ini menyederhanakan seluruh desain.

### 0.1 Verifikasi data produksi (2026-09-19)

Query langsung ke DB produksi (`bookinaja_db`) mengonfirmasi tak ada sisa
`direct_sale`/`hybrid` di data — cleanup 100% aman:

| Kolom | Nilai ditemukan | Baris |
|---|---|---|
| `sales_orders.order_kind` | `menu` | 40 (satu-satunya) |
| `sales_order_items.item_type` | `fnb` | 56 (satu-satunya) |
| `resources.operating_mode` | `timed` | 2 (satu-satunya) |

Tak ada baris `direct_sale`/`booking` di `order_kind`, tak ada `direct_sale` di
`item_type`, tak ada `direct_sale`/`hybrid` di `operating_mode`. Cabang kompat
`direct_sale` di kode adalah dead code. Default kolom lama (`order_kind`
DEFAULT `direct_sale`, `item_type` DEFAULT `direct_sale`) tak pernah terpakai —
aplikasi selalu menulis `menu`/`fnb`. Cleanup dilakukan di PR terpisah
("cleanup direct_sale") sebelum implementasi inventory (lihat §9).

---

## 1. Konsep: inventory vs stock opname

- **Inventory / stok** = jumlah barang fisik saat ini. Sistem mencatat aliran:
  masuk (beli/restock) → keluar (terjual/rusak) → sisa.
- **Stock opname** = penghitungan fisik berkala. Staf menghitung barang nyata,
  membandingkan dengan catatan sistem, merekam **selisih (variance)**, lalu
  menyesuaikan sistem ke fisik.

Analog langsung dengan **Rekap Kas** yang sudah ada (sesi kas → hitung fisik laci
→ selisih → tutup). Stock opname = "rekap kas untuk barang". Pola, mental model,
dan komponen UI bisa di-reuse.

---

## 2. Prinsip inti (yang bikin cocok di semua mode)

### 2.1 Opt-in dua lapis
1. **Modul inventory opt-in per tenant** — seperti modul `cash` (migrasi 076/077).
   Tenant jasa/booking murni tinggal matikan → UI bersih, nol beban.
2. **Flag `track_stock` per item** — tiap item katalog bisa dilacak atau tidak.
   "Es Teh" dilacak; "Biaya kemasan"/"Jasa antar" tidak. Satu fitur melayani
   ritel, kafe, resto, sampai rental-yang-jual-snack, tanpa memaksa siapa pun.

Item `track_stock=false` → berperilaku **persis seperti sekarang**
(`is_available` boolean Ready/Habis). Zero regresi.

### 2.2 Ledger-based (bukan kolom qty tunggal yang di-UPDATE)
Stok = `SUM(delta)` dari tabel `stock_movements`. Alasannya sama dengan filosofi
soft-delete & audit yang sudah dipakai: bisa diaudit, ditelusuri, dipulihkan, dan
konsisten. Kolom `stock_qty` cache boleh ada untuk performa (di-maintain lewat
trigger/aplikasi), tapi sumber kebenaran = ledger.

### 2.3 Kebijakan stok habis per tenant
Setelah stok 0: **default blokir jual**, tapi tenant bisa mengaktifkan "izinkan
stok minus" (umum di kafe: jual dulu, sesuaikan saat opname). Pengaturan per
tenant. (Keputusan diambil: **opsi per tenant**.)

---

## 3. Reframe: `fnb_items` → Katalog Produk universal

`fnb_items` secara konsep sudah katalog umum; yang kurang hanya **penamaan** dan
**dimensi jenis + stok**. Rencana:

- **Naming/positioning (UI):** "Menu" → "Katalog / Produk" (label mode-aware:
  tenant F&B tetap boleh lihat "Menu", ritel lihat "Produk"). Tabel & endpoint
  boleh tetap `fnb_*` untuk hindari migrasi berisiko; cukup alias di UI.
- **Tambah dimensi (kolom baru di `fnb_items`):**
  - `kind` VARCHAR — `food` | `drink` | `retail` | `service` | `other`
    (default `other`; dipakai untuk label/ikon & aturan default stok, mis.
    `service` biasanya `track_stock=false`).
  - `sku` VARCHAR NULL — kode barang ritel (opsional, unik per tenant bila diisi).
  - `unit` VARCHAR — satuan jual (`pcs`, `porsi`, `botol`, `cup`, …); default `pcs`.
  - `track_stock` BOOL default false.
  - `stock_qty` NUMERIC default 0 (cache dari ledger).
  - `low_stock_threshold` NUMERIC NULL — ambang alert.
  - `cost_price` NUMERIC default 0 — HPP untuk nilai stok & margin (Fase 3).

> Catatan: `price` sudah ada; `is_available` tetap dipertahankan sebagai override
> manual (mis. habis padahal stok sistem >0, atau menu dimatikan sementara).

---

## 4. Model data (bertahap)

### Fase 1 — Simple per-item stock
```
fnb_items  (+ kolom §3)

stock_movements                      -- ledger, seperti cash movements
  id, tenant_id, item_id,
  delta NUMERIC,                     -- + masuk / - keluar
  reason VARCHAR,                    -- 'restock' | 'sale' | 'void_return'
                                     -- | 'opname_adjust' | 'waste' | 'manual'
  ref_type VARCHAR NULL,            -- 'sales_order' | 'booking' | 'opname' | ...
  ref_id UUID NULL,
  unit_cost NUMERIC NULL,           -- utk valuasi (opsional Fase 1, wajib Fase 3)
  note TEXT, actor_user_id, actor_name,
  created_at

stock_opname_sessions
  id, tenant_id, status ('open'|'closed'),
  started_by, started_at, closed_at, note

stock_opname_lines
  id, session_id, item_id,
  system_qty NUMERIC,               -- snapshot saat sesi dibuka
  counted_qty NUMERIC NULL,         -- diisi staf
  variance NUMERIC,                 -- counted - system
  note
```

### Fase 2 — Resep / Bahan Baku (BOM)
```
inventory_ingredients               -- bahan baku (bukan item jual)
  id, tenant_id, name, unit ('gr','ml','pcs'),
  stock_qty, low_stock_threshold, cost_price

recipes                             -- 1 item katalog → banyak bahan
  id, tenant_id, item_id (fnb_items),
recipe_lines
  recipe_id, ingredient_id, qty_per_unit  -- mis. 1 latte = 18gr kopi + 200ml susu
```
Saat item bertakaran-resep terjual: kurangi **bahan baku**, bukan item jual.
`stock_movements` diperluas agar bisa merujuk `ingredient_id` (atau tabel
`ingredient_movements` terpisah — putuskan saat Fase 2).

### Fase 3 — Valuasi & HPP
Tak butuh tabel baru signifikan; memanfaatkan `unit_cost`/`cost_price`:
- Nilai stok saat ini = Σ(stock_qty × cost_price).
- HPP terjual & margin per produk → nyambung ke laporan Laba/Rugi yang ada.
- Metode kos: mulai dari **rata-rata / harga beli terakhir** (hindari FIFO/lot
  di awal — kompleks).

---

## 5. Alur (Fase 1)

1. **Terima/Restock**: staf input "+50 Es Teh (harga beli X)" → movement
   `restock` (+50, unit_cost=X). `stock_qty` naik.
2. **Penjualan auto-kurang**: checkout POS → tiap item `track_stock` membuat
   movement `sale` (−qty, ref sales_order). Berlaku untuk semua jalur keluar:
   kasir walk-in, dine-in/takeaway, order online (fnb_published/self-order),
   dan F&B yang ditambahkan ke booking.
3. **Void/Hapus order → kembalikan stok**: bila order dibatalkan/di-soft-delete,
   buat movement `void_return` (+qty). **WAJIB** — kalau tidak, opname selalu
   selisih (isu paralel dengan variance kas pada transaksi tunai terhapus).
4. **Stock opname**: buka sesi → sistem snapshot `system_qty` semua item terlacak
   → staf isi `counted_qty` → selisih tampil (kelebihan/kekurangan) → tutup sesi
   → movement `opname_adjust` menyamakan sistem ke fisik. Persis pola "selisih
   shift" kas.
5. **Alert menipis**: `stock_qty ≤ low_stock_threshold` → badge di katalog +
   (opsional) notifikasi via inbox/push tenant yang sudah ada.
6. **Auto habis (opsional per tenant)**: `stock_qty = 0` → set `is_available=false`
   otomatis (bisa dinyalakan/dimatikan tenant).

---

## 6. Matriks penerapan per mode / jenis usaha

| Tenant | Contoh | Modul inventory | Item terlacak |
|---|---|---|---|
| booking_only (jasa/waktu) | Rental PS, futsal, salon | Mati (default) | – |
| booking_only + jual snack | Rental PS jual minuman | Nyala (opt-in) | Hanya snack/minuman |
| pos_only ritel | Toko kelontong, butik | Nyala | Per-SKU (mayoritas item) |
| pos_only F&B | Kafe, warung, resto | Nyala | Menu (Fase 1) / bahan baku (Fase 2) |
| booking_pos | Biliar + kafe | Nyala | F&B & barang; resource dikecualikan |

Kunci: resource (waktu) **tak pernah** masuk inventory. Hanya `fnb_items`.

---

## 7. Integrasi & gotcha (dari pola app yang sudah ada)

- **Konsistensi dengan soft-delete**: order terhapus mengembalikan stok
  (`void_return`). Sejalan dengan aturan laporan yang menyaring transaksi
  terhapus. (lihat memory: slot-locking-rule, cash-drawer-feature)
- **Idempotensi**: satu order jangan mengurangi stok dua kali (mis. saat retry
  webhook/settlement). Gunakan `ref_type+ref_id+reason` unik atau state guard.
- **Booking add-on F&B** juga jalur keluar stok (order_items terkait booking).
- **Order online / self-order**: pastikan jalur pembayaran otomatis (Midtrans,
  manual verify) tetap memicu movement `sale` di titik yang benar (saat order
  dikonfirmasi, bukan saat dibuat, agar order gagal-bayar tak menggerus stok).
- **Stok minus**: hormati flag per tenant (§2.3). Bila blokir, checkout menolak
  item melebihi stok dengan pesan jelas.
- **Permission granular**: tambah izin baru selaras skema `tenant/permissions.go`:
  `inventory.read`, `inventory.adjust` (restock/waste/manual), `inventory.opname`.
  Default owner-only untuk adjust & opname; staf read opsional. (lihat pola
  transaksi.delete owner-only)
- **Multi-outlet**: di luar cakupan awal (1 tenant = 1 lokasi stok). Bila nanti
  perlu, tambahkan `location_id` di movements.
- **Timezone & tutup buku**: snapshot opname & laporan pakai zona tenant, konsisten
  dengan laporan lain.

---

## 8. Laporan (menyatu ke hub Laporan yang ada)

Tambah section (pola `ReportKind`) — hanya muncul bila modul inventory nyala:
- **Stok saat ini**: qty, status (aman/menipis/habis), nilai stok (Fase 3).
- **Kartu stok (movement history)** per item: masuk/keluar/penyesuaian.
- **Hasil opname**: daftar selisih per sesi (audit, seperti "Transaksi Dihapus").
- **Produk paling tergerus / waste** (opsional).
Export PDF/Excel mengikuti `report_section_export` yang ada.

---

## 9. Pembersihan utang teknis (terpisah, non-blok)

- Rename/deprecate label `direct_sale` yang tersisa (`order_kind` default,
  `sales_order_items.item_type`) agar tak membingungkan — tidak mendesak, tidak
  memblok fitur ini.
- Reframe UI "Menu/F&B" → "Katalog/Produk" (mode-aware) bersamaan Fase 1.

---

## 10. Keputusan yang sudah diambil

- Cakupan: **Fase 1 → 2 → 3** (bertahap, dokumen ini membingkai ketiganya).
- Item terlacak: **hanya katalog `fnb_items`** (di-reframe jadi katalog universal);
  direct-sale tak dipakai lagi; resource dikecualikan.
- Stok habis: **opsi per tenant** (default blokir, bisa izinkan minus).

## 11. Keputusan yang MASIH terbuka (untuk sebelum implement Fase 1)

1. **`stock_qty` boleh pecahan?** (mis. 0.5 kg) atau integer saja di Fase 1?
   (Pecahan penting untuk ritel timbangan & Fase 2 bahan baku.)
2. **Titik potong stok untuk order online**: saat order dibuat (hold) atau saat
   dibayar/dikonfirmasi? (Rekomendasi: saat dikonfirmasi/dibayar.)
3. **Snapshot opname**: kunci penjualan item saat sesi opname terbuka, atau biarkan
   jalan lalu rekonsiliasi via movement bertimestamp? (Rekomendasi: biarkan jalan.)
4. **Valuasi kos** Fase 3: rata-rata bergerak vs harga beli terakhir?
5. **Permission**: apakah staf kasir boleh restock, atau owner-only?

---

## 12. Urutan implementasi Fase 1 (draft)

1. Migrasi: kolom `fnb_items` (§3) + tabel `stock_movements`, `stock_opname_*`;
   setting tenant `inventory_enabled`, `allow_negative_stock`, `auto_out_of_stock`.
2. Permission keys + backfill role.
3. Service stok: restock/waste/manual, hook `sale` di checkout + jalur bayar,
   hook `void_return` di cancel/soft-delete, guard idempotensi & stok minus.
4. Opname: buka/isi/tutup sesi + movement penyesuaian.
5. API + wiring mobile: editor item (track_stock, unit, threshold, cost),
   badge stok di katalog kasir, layar restock cepat, layar opname (pola rekap kas),
   section Laporan stok.
6. Reframe UI Menu→Katalog (mode-aware).

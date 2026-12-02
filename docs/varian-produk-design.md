# Rancangan: Varian & Opsi Produk (model hibrida)

Status: Fase 1–3 DIBANGUN (2026-12-02)
Pemicu: BW Coffee — mulai Desember, minuman pakai **Cup +Rp2.750** dan **Gelas** tetap harga lama, pelanggan yang memilih.
Data uji: tenant staging `bw-coffee` (clone prod, akun helwyza).

## 1. Dua jenis "varian"

| | **A. Opsi bersama (grup)** | **B. Varian per menu** |
|---|---|---|
| Contoh | Wadah (Gelas/Cup), level gula, es, extra shot, topping | Ukuran (Reguler/250ml/1L), rasa produk retail |
| Harga | Tambahan sama di banyak menu | Harga beda per menu |
| Resep / stok | Potong stok tambahan (cup, shot) | Resep beda per ukuran / stok sendiri per varian |
| Diatur di | Satu tempat, dipasang ke kategori/menu | Di dalam form menu |

**Keputusan:** hibrida. A dibangun di Fase 1. B dibangun di Fase 3. Bundling/combo ditunda, item bundling tetap seperti sekarang.

## 2. Fase 1 — Opsi bersama (SUDAH DIBANGUN)

### Skema (migrasi 000183)

- `option_groups`: name, required, max_select (1 = pilih satu, 0 = bebas), sort_order, is_active.
- `option_choices`: name, price_delta (≥0), is_default, sort_order, is_active.
- `option_group_links`: pasang ke `fnb_item_id` **atau** `category`.
  - `exclude=true` hanya berlaku untuk baris menu. Gunanya: lepaskan grup dari menu itu walau kategorinya terpasang.

### Aturan "grup berlaku di menu X"

Sumber kebenaran: paket `internal/fnboption`, dipakai bersama katalog dan order.

- Grup berlaku jika ada tautan langsung non-exclude, **atau** tautan ke kategori menu itu tanpa exclude untuk menu tersebut.
- Hanya grup aktif dengan pilihan aktif yang dihitung.

### Harga & order

Klien mengirim `choice_ids` di:
- `POST /sales-orders/menu` (per item);
- `POST /sales-orders/:id/items`;
- self-order (jalur service yang sama).

Server lalu:
- memvalidasi pilihan (wajib, maks, milik grup yang berlaku);
- menghitung `unit_price = harga katalog + Σ tambahan`;
- menulis snapshot ke `sales_order_items.metadata.options` (`[{group_id, group, choice_id, choice, price_delta}]`).

Aturan tambahan:
- **Grup wajib tanpa pilihan** → server memakai pilihan default. Klien lama dan self-order tetap jalan, misalnya otomatis Gelas.
- **Nama item tidak diubah** (opsi hanya ada di metadata), jadi laporan "item terlaris" tidak terpecah.
- **Ubah qty baris** tanpa menyebut opsi → pilihan lama dipertahankan.

### API admin

- `GET/POST /fnb/option-groups`, `PUT/DELETE /fnb/option-groups/:gid`: grup + pilihan + tautan disimpan dalam satu transaksi.
- `PUT /fnb/:id/options {group_ids}`: dari form menu, server menyusun tautan langsung atau exclude.
- `GET /fnb` dan menu publik ikut membawa `option_groups` per item (overlay, tidak di-cache).

### UI (web = mobile)

- **Menu → Opsi**: daftar grup. Form grup berisi nama, wajib, pilih-satu/banyak, aktif, pilihan (+Rp, default), dan pasang ke kategori.
  - Web: `/admin/fnb/opsi`.
  - Mobile: `MenuOptionsScreen`.
- **Form menu → bagian "Opsi"**: saklar per grup (otomatis menyala bila lewat kategori). Mematikan grup yang datang dari kategori = pengecualian untuk menu itu.
- **Kasir**:
  - menu ber-opsi membuka pemilih (default terpilih, harga ikut, ada qty);
  - setiap kombinasi jadi baris sendiri di keranjang (`BW CLASSIC · Cup`);
  - batas stok dihitung lintas kombinasi.
- **Tambah ke pesanan terbuka (mobile)**: menu ber-opsi juga lewat pemilih.
  - Baris kini membawa `fnb_item_id`, jadi stoknya ikut terpotong.
- **Nota (web/mobile, WA/thermal)**: baris `  + Cup` di bawah item.
- **Detail pesanan**: pilihan tampil di bawah nama item.

### Setup BW Coffee (sekali, oleh tenant/admin)

1. Buat grup **Wadah**: wajib, pilih 1. Pilihan: Gelas +0 (default), Cup +2.750.
2. Pasang ke kategori Coffee, Barista Signature, Milk-based.
3. Nonaktifkan item lama `add on cup 14oz`.

## 3. Fase 2 (SUDAH DIBANGUN)

- **Pesan di meja (pelanggan)**: web landing (`menu-order.tsx`) dan app (`dinein_menu_screen`) memakai pemilih yang sama.
  - Keranjang dibagi per kombinasi.
  - Detail pesanan pelanggan menampilkan pilihan.
- **Efek stok per pilihan** (migrasi 000184 `option_choice_stock`):
  - di Kelola opsi tiap pilihan punya tombol "+ Potong stok" (bahan + qty), misalnya Cup → 1 pcs cup 14oz;
  - `inventory.ApplySaleTx` menambahkan kebutuhan dari `metadata.options` × qty baris, dalam agregasi demand yang sama dengan resep.
- **Laporan per pilihan**: `option_mix` di `/reports/sales-insight` → bagian "Pilihan opsi" di Laporan Terlaris (web dan mobile), juga ikut di ekspor.
- **Tambahan opsi tidak kena diskon**:
  - aturan harga (happy hour) diterapkan pada subtotal **tanpa** tambahan opsi;
  - konteks promo juga mengecualikan tambahan opsi;
  - preview harga menerima `option_extra`.
- **Hub POS web**: tambah item ke pesanan terbuka memakai pemilih opsi, dan baris kini membawa `fnb_item_id` (stok terpotong).

Belum: harga khusus per menu untuk satu pilihan (override Δ). Ditunda ke Fase 3.

## 4. Fase 3 — Varian per menu (SUDAH DIBANGUN)

Model (migrasi 000185):
- **Tiap varian = baris `fnb_items` sendiri**, ditautkan lewat `fnb_item_variants(variant_item_id, parent_item_id, name, sort_order)`.
  - Harga, **stok per varian**, **resep per varian**, potong stok, opname, dan laporan memakai mesin yang sudah ada.
  - Kolom `fnb_items` tidak diubah, jadi aman untuk swap blue-green.
- **Menu induk = varian default** (baris tautan ke dirinya sendiri, misalnya "Reguler").
  - Riwayat, stok, dan resep lama tetap utuh.
  - Klien lama yang memesan induk tetap dapat varian default.
- Varian non-induk disembunyikan dari katalog dan tampil sebagai `item.variants` (≥2) pada induknya.
- Opsi (Wadah dan sejenisnya) mengikuti induk: tautan, kategori, dan harga khusus.
- **Lebur menu lama**: `PUT /fnb/:id/variants` menerima id menu lepas yang sudah ada.
  - Menu itu ditautkan jadi varian tanpa disalin, jadi riwayat, stok, dan resepnya ikut.
  - Tombol "Gabungkan menu" ada di form menu.
- Varian yang dibuang: dihapus bila bersih, **diarsip** bila punya riwayat penjualan/stok.
- Hapus menu induk ikut menghapus atau mengarsip variannya.

Harga khusus opsi per menu: tabel `option_choice_overrides`, lewat `PUT /fnb/:id/options {group_ids, overrides}`. Dipakai di resolver server (`fnboption`) dan overlay katalog.

UI (web = mobile):
- **Form menu**:
  - bagian **Varian**: label default, baris varian berisi harga, Ready, Lacak stok, dan Atur resep (untuk varian yang sudah tersimpan);
  - tombol tambah varian dan "Gabungkan menu";
  - bagian **Opsi** dapat input "harga khusus di menu ini" per pilihan.
- **Kasir, pesan di meja, dan tambah-ke-pesanan (web & mobile)**:
  - pemilih menampilkan **Varian** dulu (wajib pilih 1, harga varian), lalu opsi;
  - kartu menu menampilkan rentang harga;
  - baris keranjang memakai item varian (nama "BW CLASSIC 1L", stok varian).

Laporan "Terlaris" tetap per baris item, jadi varian tampil terpisah ("BW CLASSIC" vs "BW CLASSIC 1L").

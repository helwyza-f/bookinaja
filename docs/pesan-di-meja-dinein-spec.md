# Pesan di Meja — Self-Order Dine-In (Spec)

> Status: **v0.1 draft** · Sasaran tenant: **pos_only & booking_pos (F&B)** · Sisi: **Customer + Admin** · Stack: **Go · Flutter · Postgres**

Self-order dine-in di aplikasi customer Bookinaja: pelanggan yang sudah di lokasi memindai QR di meja, memesan F&B, dan pesanannya masuk langsung ke kasir tenant — tanpa antre di kasir.

---

## 1. Ringkasan — satu app, dua mode

Aplikasi customer selama ini adalah **marketplace booking** (temukan bisnis → pesan resource/sesi → bayar). **Pesan di Meja** menambah mode kedua untuk bisnis F&B: pelanggan yang **sudah duduk di meja** memindai QR, membuka menu tenant, dan mengirim pesanan yang muncul di POS lane kasir. Ini bukan alur "discover & book" — ini "sudah di lokasi → scan → pesan".

Sebagian besar infrastruktur **sudah ada** (sales order, POS lane admin, detail order customer, realtime, menu F&B). Yang **baru** terutama: konsep meja, endpoint buat-order dari customer, dan discovery terpisah.

**Kenapa terpisah dari discovery booking:** feed discovery saat ini mensyaratkan `is_published = true` **dan** tenant punya `resources`. pos_only tak punya keduanya (tak ada konsep "tayang", resource = unit booking). Jadi F&B/dine-in butuh jalur sendiri.

---

## 2. Keputusan terkunci

| Aspek | Keputusan | Catatan |
|---|---|---|
| **Pintu masuk** | QR meja + section discovery | QR sebagai pintu utama; browse "Makan di tempat" menyusul (Fase 2). |
| **Akun** | Wajib login | Order terikat akun → tracking, notifikasi, riwayat, loyalti. |
| **Pembayaran** | Di meja **dan** in-app | Bon terbuka disettle kasir, **atau** bayar QRIS/transfer + verifikasi. |
| **Deep link** | `bookinaja://` + subdomain | QR pakai skema deep-link yang sudah didukung app; tenant tetap `slug.bookinaja.com`. |

---

## 3. Alur inti — dari meja ke kasir

1. **Scan QR di meja** — QR meng-encode `tenant + meja` lewat token acak. App resolve token → konteks tenant & nomor meja.
2. **Login (bila belum)** — WhatsApp OTP atau email. Setelah login, kembali ke menu dengan meja tetap terisi.
3. **Menu & keranjang** — katalog F&B tenant (UI mirip kasir admin). Pilih item, atur qty, catatan.
4. **Kirim pesanan** — backend membuat `sales_order` status `open` dengan `table_label` + `channel=dinein`.
5. **Masuk POS lane kasir** — event `order.created` → kartu muncul di POS lane admin dengan **nomor meja**. Kasir siapkan.
6. **Bayar** — di meja (kasir settle bon) **atau** in-app (QRIS/transfer + upload bukti → verifikasi admin).

> Discovery "Makan di tempat" adalah pintu alternatif ke langkah 3 (pilih tenant terdekat tanpa scan) — lihat Fase 2.

---

## 4. Data model — yang baru & yang berubah

| Objek | Status | Field kunci | Catatan |
|---|---|---|---|
| `tenant_tables` | **Baru** | `id · tenant_id · label · qr_token · is_active` | Satu baris per meja. `qr_token` acak & unik → di-encode ke QR. |
| `sales_orders` | **Perluas** | `+ table_id · + table_label · + channel` | `channel = 'dinein' \| 'kasir'`. `customer_id` sudah ada. |
| tenant · discoverable F&B | **Baru** | `fnb_published` (atau reuse `is_published`) | Menandai tenant siap terima order dine-in di feed "Makan di tempat" (Fase 2). |
| `fnb_items` | **Pakai ulang** | — | Menu F&B tenant sudah ada; dibaca via endpoint menu publik/customer. |

---

## 5. Backend (Go) — endpoint

| Endpoint | Status | Fungsi |
|---|---|---|
| `GET /customer/tables/:qr_token` | **Baru** | Resolve QR → `{ tenant, table_label }`. Validasi token aktif. |
| `GET /customer/tenants/:id/menu` | **Baru** | Menu F&B tenant untuk customer (item aktif + harga + kategori). |
| `POST /customer/orders` | **Baru** | Buat order dine-in: `{ tenant_id, table_id, items[] }` → sales_order `open`. |
| `GET /customer/orders/:id` | **Ada** | Detail order milik customer (item, total, status, riwayat bayar). |
| `POST /customer/orders/:id/pay` | **Ada\*** | Ajukan pembayaran manual (QRIS/transfer + bukti). \*sejalur infra booking. |
| `GET /customer/discover/dinein` | **Fase 2** | Feed "Makan di tempat": tenant F&B published + dekat customer. |
| `CRUD /tenant/tables` | **Baru** | Admin kelola meja + generate/putar QR token. |

> ⚠️ **Guard wajib:** `POST /customer/orders` harus **menolak** order untuk tenant yang app_mode-nya mematikan penjualan, dan memastikan **meja milik tenant yang sama**. Tanpa ini, muncul order orphan (mirip celah pos_only di discovery yang dibahas terpisah).

---

## 6. Mobile (Flutter) — layar

### Customer
- **Pemindai QR** — buka kamera, resolve token, masuk menu. Fallback: input kode meja manual.
- **Menu & keranjang tenant** — katalog F&B (pakai ulang pola katalog kasir), header menampilkan nama tenant + meja.
- **Detail order** — sudah ada; tambah state "dikirim ke dapur", tampilkan meja, tombol bayar (di meja / in-app).
- **Section "Makan di tempat"** di Discover — *Fase 2*.

### Admin
- **Kelola meja** — buat/nonaktifkan meja, tampilkan & cetak QR per meja.
- **POS lane / detail order** — tampilkan **nomor meja** + badge "dine-in" pada kartu order (perluasan kecil dari yang ada).

---

## 7. Pembayaran — dua jalur, satu order

### Bayar di meja (default)
Bon terbuka; pelanggan bayar ke kasir seperti biasa.
1. Order dibuat status **open** (bon berjalan).
2. Kasir menyiapkan & menambah item bila perlu.
3. Pelanggan bayar (tunai/QRIS) di kasir → kasir **settle & tutup bon**.

### Bayar in-app (opsional)
Pakai infra pembayaran manual yang sudah ada.
1. Pelanggan pilih **QRIS/transfer** di app, upload bukti.
2. Status → **menunggu verifikasi**; kasir verifikasi bukti.
3. Terverifikasi → bon lunas; kasir tinggal menyerahkan pesanan.

---

## 8. Realtime — sudah tersambung

Order dine-in memakai jalur event yang sama dengan order kasir: `order.created`, `order.fnb_added`, `order.completed`, `payment.*` — dipublish ke channel `tenant:<id>:orders` (admin) dan `customer:<id>:orders` (pelanggan). POS lane admin & detail order customer **auto-refresh** tanpa pull-to-refresh.

Tak perlu channel baru — cukup pastikan endpoint create menerbitkan `order.created` seperti order kasir.

---

## 9. Rencana rilis — bertahap

### Fase 1 — MVP: inti "scan & pesan"
- **DB:** `tenant_tables` + `sales_orders.table_id/channel`
- **Backend:** resolve-QR, get-menu, create-order (+ guard), CRUD meja
- **Customer:** scan QR → menu → keranjang → kirim (login) → detail & bayar
- **Admin:** kelola meja + generate QR; POS lane tampilkan meja#

### Fase 2 — Discovery "Makan di tempat"
- **Backend:** feed dine-in (published + geolokasi) + flag discoverable pos_only
- **Customer:** section discovery baru + alur tanpa-scan (pilih tenant → pilih meja)
- **Publish flow** untuk pos_only (saat ini belum ada konsep "tayang")

---

## 10. Pertanyaan terbuka & risiko

- **[?] Tanpa-scan pilih meja:** di Fase 2, kalau customer browse (bukan scan), bagaimana ia menentukan meja? (pilih manual di app, atau dine-in tanpa meja / take-away?)
- **[?] Booking_pos + F&B:** apakah tenant booking_pos juga muncul di "Makan di tempat", atau F&B mereka hanya via sesi booking?
- **[?] Satu meja, banyak pelanggan:** beberapa orang di satu meja — satu bon bersama atau bon per akun?
- **[!] Penyalahgunaan QR:** token acak + bisa diputar (rotate) per meja mencegah order iseng dari luar lokasi. Pertimbangkan rate-limit per akun.
- **[!] Order orphan:** guard app_mode di create-order wajib (lihat §5).

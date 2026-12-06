# Modul Laporan v2 - Rencana Implementasi Lengkap

Status: draft • Target: mobile (admin) + backend (tenant reports) • Penulis: tim
Bookinaja • Terakhir diperbarui: 2026-09-07

> **Progres implementasi (2026-09-07):**
> - ✅ **Fase 1 penuh** - hub Laporan, period bar (preset+custom+navigasi), KPI+Δ%,
>   section Penjualan/Transaksi/Piutang/Biaya/Pelanggan/Kas, transaksi tappable +
>   load-more + filter, CSV lengkap, konsolidasi kas (DailyReportScreen dihapus),
>   Z-report util bersama. + unit test (`test/reports_test.dart`).
> - ✅ **Fase 2 backend** - endpoint `/reports/{timeseries,payment-breakdown,
>   product-mix}`; summary revenue diperluas (`booking_total`/`pos_total`,
>   `avg_order_value`, `customers_count`, `prev_summary`).
> - ✅ **Fase 2 mobile** - tren bar harian, per-kanal & per-metode & product-mix
>   dari endpoint asli (bukan agregasi cash 30-request), toggle produk qty/omzet +
>   kategori, KPI Pelanggan/Kanal, Δ% 1-request.
> - ✅ **Fase 3 - F3.2** komparasi periode berdampingan (kartu lipat).
> - ⏳ **Fase 3 sisa** (butuh keputusan/dependensi): F3.1 PDF (paket `pdf`+`printing`),
>   F3.3 heatmap jam sibuk (endpoint hour×dow baru), F3.4 target omzet (persistensi +
>   scope produk), F3.5 email terjadwal (scheduler + email infra + notif).

> Tujuan dokumen: menyatukan dua permukaan laporan yang sekarang terpisah
> (`ReportsScreen` di billing + `DailyReportScreen` di kas) menjadi **satu hub
> Laporan** yang jauh lebih lengkap, akurat, dan dapat ditindaklanjuti - dengan
> jalur bertahap yang aman (Fase 1 nyaris tanpa backend baru).

---

## 1. Latar belakang & masalah

### 1.1 Kondisi sekarang
- **`ReportsScreen`** (`mobile/.../screens/reports_screen.dart`): tab periode
  (Hari ini / 7 hari / Bulan ini), hero Laba kotor, 4 KPI (Omzet, Biaya,
  Diterima, Piutang), daftar Transaksi + Biaya. Sumber: `/reports/revenue` &
  `/reports/expenses`.
- **`DailyReportScreen`** (`mobile/.../screens/daily_report_screen.dart`):
  Z-report per business-day - penerimaan per metode bayar, produk terjual,
  transaksi selesai/belum bayar, cetak thermal. Dibuka **dari sheet kas**
  (`showCashSheet` → "Lihat laporan harian"). Sumber: cash `DailyReport`.

### 1.2 Masalah yang teridentifikasi
1. **Dua laporan terpisah** untuk data yang sama → membingungkan, duplikasi.
2. **Count vs daftar tak sinkron**: label `TRANSAKSI {b.transaksi}` memakai
   `summary.entries` (COUNT total periode), sedangkan daftar dibatasi
   `page_size=100`. "TRANSAKSI 340" padahal hanya 100 baris tampil, tanpa
   pagination/lihat-semua. **CSV export** juga hanya 100 baris cache.
3. **Baris transaksi/biaya tak bisa di-tap** ke detail (padahal kolom `id`
   sudah ditambahkan ke `/reports/revenue`).
4. **Data kaya tak dipakai**: `/reports/transactions`, `/reports/customers`,
   `/reports/ledger`, dan breakdown metode/produk (DailyReport) belum disurface.
5. **Tak ada tren, komparasi, per-kanal, AOV** - laporan terasa statis.
6. **Rentang tanggal tak terlihat**, pay pill menampilkan enum mentah untuk
   status non-standar, daftar non-lazy (perf di low-end).

### 1.3 Endpoint backend yang SUDAH ada (tenant, `RequirePermission(reports.read)`)
| Endpoint | Handler | Dipakai app? |
|---|---|---|
| `GET /reports/revenue` | `ListTenantRevenueReport` | ✅ (revenue+txn rows) |
| `GET /reports/expenses` | `ListTenantExpenseReport` | ✅ |
| `GET /reports/transactions` | `ListTenantTransactionReport` | ❌ |
| `GET /reports/customers` | `ListTenantCustomerReport` | ❌ |
| `GET /reports/ledger` | `ListTenantLedgerEntries` | ❌ |
| `GET /reports/midtrans-notifications` | - | ❌ |
| cash `DailyReport` (`?date=`) | `CashHandler.DailyReport` | ✅ (di layar kas) |

Catatan: `/reports/revenue` mem-`UNION` `bookings` + `sales_orders`, kini
membawa kolom `id` per baris (commit `feat(reports): sertakan id ...`). Summary
mengembalikan `total` (omzet), `paid` (diterima), `outstanding` (piutang),
`entries` (COUNT total). `page_size` default 50, maks 200.

---

## 2. Prinsip & tujuan

Satu hub **Laporan** yang menjawab 6 pertanyaan owner:
1. **Berapa untung?** - laba kotor, margin, tren.
2. **Dari mana uangnya?** - per kanal (booking/kasir/self-order), per metode bayar.
3. **Apa yang laku?** - produk terlaris (qty & omzet), kategori.
4. **Siapa pelanggan?** - top customer, baru vs berulang.
5. **Apa yang belum lunas?** - piutang, order terbuka, actionable.
6. **Kas sehat?** - shift, selisih, kas masuk/keluar.

Prinsip desain:
- **Satu sumber kebenaran** - kas = operasi; laporan = di Laporan.
- **Akurat & jujur** - count cocok dengan data; jangan tampilkan angka yang tak
  bisa ditelusuri.
- **Actionable** - tiap baris bisa ditindaklanjuti (tap → detail; piutang →
  tuntaskan).
- **Bertahap & aman** - Fase 1 pakai data existing; backend baru menyusul.
- **Konsisten** - pakai design-kit (`BK.*`, `BKCard`, `Pill`, skeleton, mascot).

---

## 3. Arsitektur layar

```
LaporanScreen (route fullscreen, owner-only / reports.read)
├── PeriodBar
│     preset: Hari ini · Kemarin · 7 hari · 30 hari · Bulan ini · Custom(📅)
│     + navigasi ‹ prev / next › (mundur-maju 1 unit periode; tak boleh future)
│     + tampilkan rentang aktual ("1–7 Sep 2026")
│
├── RingkasanHeader (selalu)
│     Hero: Laba kotor / Rugi (hijau/merah) + Δ% vs periode sebelumnya
│     KPI grid (2×4): Omzet · Diterima · Piutang · Biaya ·
│                     Transaksi · Item terjual · AOV · Pelanggan
│
└── SectionTabs (segmented, scrollable content)
      1. Penjualan  - tren harian (bar), omzet per kanal, penerimaan per metode
      2. Produk     - terlaris by qty + by omzet, per kategori
      3. Transaksi  - daftar tappable + filter status + "N dari total" + load-more
      4. Piutang    - order/booking belum lunas (tap → tuntaskan)
      5. Biaya      - daftar + breakdown kategori + biaya:omzet
      6. Pelanggan  - top customer, baru vs berulang
      7. Kas*       - ringkasan shift, selisih, kas masuk/keluar, Cetak Z-report
                      (*hanya bila cash.anyFeatureOn)

Aksi global (AppBar): Export CSV lengkap · Cetak Z-report · (Fase 3) PDF
```

Tablet: dua kolom untuk daftar (seperti sekarang); ringkasan full-width dengan
`maxWidth: kContentMaxWidth`.

---

## 4. State & data flow

### 4.1 Controller
`ReportsControllerV2` (evolusi dari `ReportsController`):
- `period: ReportPeriod` + `customRange: (from,to)?`.
- Cache per-`(section, periodKey)` → `Map<String, AsyncValue<T>>`.
- `ensureLoaded(section, period)` - lazy per tab (jangan fetch semua sekaligus).
- `refresh(section, period)`.
- Pagination transaksi: simpan `page`, `hasMore`, `rows` akumulatif.
- Δ% vs periode lalu: fetch summary periode `prev` (range yang sama, digeser).

`periodKey(period, range)` = string stabil untuk cache (mis. `today`,
`custom:2026-09-01..2026-09-07`).

### 4.2 Repository (mobile)
`ReportsRepository` ditambah:
- `revenueSummary({from,to})` - hanya summary (untuk KPI + Δ%), murah.
- `transactions({from,to,page,pageSize,status?,type?})` → rows + total + hasMore.
- `customers({from,to})` → top customers.
- `productMix({from,to})` - Fase 1 pakai cash DailyReport (agregasi harian);
  Fase 2 endpoint khusus.
- `paymentBreakdown({from,to})` - Fase 1 agregasi DailyReport per hari; Fase 2
  endpoint khusus.
- `exportCsvAllPages({from,to})` - loop halaman sampai habis untuk CSV lengkap.

### 4.3 Backend (Fase 2, ringan)
Tambah ke `revenueReportBaseSQL`/summary atau endpoint baru:
- `GET /reports/timeseries?from&to&bucket=day` → `[{day, revenue, received, txn}]`.
- `GET /reports/product-mix?from&to` → `[{name, category, qty, revenue}]`.
- `GET /reports/payment-breakdown?from&to` → `[{method, amount, count}]`.
- Perluas `summary` revenue: `by_channel` (booking/kasir/dinein/takeaway),
  `avg_order_value`, `customers_count`.
- (opsional) `prev_summary` di respons yang sama untuk Δ% tanpa 2 request.

Semua reuse `scanReportRows` (map dinamis) + filter `buildReportWhere`.

---

## 5. Spesifikasi per-section

### 5.1 Ringkasan (header)
- **Hero Laba**: `diterima − biaya` (cash-basis, sama seperti sekarang), warna
  hijau/merah, subteks "Diterima Rp… − Biaya Rp…", chip Δ% vs periode lalu.
- **KPI grid** (kartu kecil, ikon + label + nilai):
  - Omzet (`revenue.total`), Diterima (`paid`), Piutang (`outstanding`),
    Biaya (`expenses.total`), Transaksi (`entries`), Item terjual (produk),
    **AOV** = omzet / transaksi (guard bagi-nol), Pelanggan (customers_count).
  - Tiap KPI opsional Δ% kecil vs periode lalu.

### 5.2 Penjualan
- **Tren harian**: bar chart per hari dalam rentang (omzet). Fase 1: fallback
  hitung dari daftar transaksi (group by tanggal) bila timeseries belum ada.
- **Per kanal**: Booking vs Kasir vs Self-order (dinein/takeaway). Sumber:
  `type` + `channel` pada baris; tampilkan bar/stack + persentase.
- **Penerimaan per metode**: dari DailyReport (Fase 1 agregasi per hari) →
  Cash/Transfer/QRIS/E-wallet, nilai + %.

### 5.3 Produk
- **Terlaris**: daftar top-N by qty dan toggle by omzet. Fase 1: qty dari
  DailyReport; omzet Fase 2.
- **Per kategori**: agregasi kategori (butuh kategori item; ada di menu F&B).

### 5.4 Transaksi
- `/reports/transactions` (atau revenue rows) - **tappable**:
  - `type == 'pos'` → `KasirOrderDetailScreen(orderId: id)`.
  - `type == 'booking'` → `BookingDetailScreen` (butuh minimal Booking; kalau
    detail perlu fetch, buka via id → layar detail booking yang memuat sendiri).
- **Header**: "Menampilkan {rows.length} dari {total}".
- **Filter**: status (Lunas/DP/Belum bayar), tipe (Booking/Kasir).
- **Load-more**: tombol/infinite scroll → `page++`.
- **Pay pill** dimanusiakan (reuse `_humanPaymentStatus`).

### 5.5 Piutang
- Daftar order/booking `outstanding > 0` (filter dari transactions/revenue).
- Tiap baris → detail dengan aksi **Tuntaskan pembayaran**.
- Ringkas total piutang di atas.

### 5.6 Biaya
- Daftar biaya (`/reports/expenses`) tappable → detail/edit (jika ada).
- **Breakdown kategori** (bar) + rasio **Biaya : Omzet**.

### 5.7 Pelanggan
- `/reports/customers` - top customer by belanja/kunjungan.
- **Baru vs berulang** (bila backend menyediakan; else Fase 2).

### 5.8 Kas (opsional)
- Ringkasan shift aktif: modal awal, penjualan tunai, kas masuk/keluar, kas
  seharusnya, selisih terakhir.
- **Cetak Z-report** thermal (pindahkan dari `DailyReportScreen`).
- Link "Buka/Tutup shift" → `showCashSheet`.

---

## 6. Konsolidasi kas → laporan

1. Pindahkan konten `DailyReportScreen` (penerimaan per metode, produk terjual,
   transaksi selesai/belum bayar, **cetak thermal**) menjadi **tab "Kas/Hari
   ini"** di Laporan (atau bagian "Penerimaan per metode" + "Produk" di section
   Penjualan/Produk untuk periode "Hari ini").
2. Di `showCashSheet`, ubah tombol **"Lihat laporan harian"** agar membuka
   **LaporanScreen** (periode Hari ini), bukan `DailyReportScreen`.
3. Setelah semua referensi pindah, **hapus** `DailyReportScreen` (atau jadikan
   thin-wrapper deprecated). Kas hanya menyisakan operasi shift.
4. Pertahankan kemampuan **cetak Z-report thermal** - logika `_print()` dipindah
   ke util bersama (`utils/z_report_print.dart`) dan dipanggil dari Laporan.

---

## 7. Rencana bertahap (tasks)

### Fase 1 - Konsolidasi + kelengkapan pakai data EXISTING (tanpa backend baru)
Dampak besar, risiko rendah. (Baris-tappable butuh deploy kolom `id` yang sudah
di-push.)

- [ ] **F1.1** Refactor `ReportsController` → cache per-`(section,period)` +
      pagination transaksi + Δ% (2× summary).
- [ ] **F1.2** `ReportsRepository`: `transactions(page)`, `customers()`,
      `revenueSummary()`, `exportCsvAllPages()`, agregasi DailyReport untuk
      metode+produk pada rentang (loop harian bila >1 hari).
- [ ] **F1.3** Period bar baru: tambah Kemarin/30 hari/Custom + navigasi prev/next
      + tampilkan rentang tanggal.
- [ ] **F1.4** Ringkasan: KPI grid diperluas (AOV, Item, Pelanggan) + chip Δ%.
- [ ] **F1.5** Section Transaksi: "N dari total", filter status/tipe, load-more,
      **baris tappable** → detail, pay pill manusiawi.
- [ ] **F1.6** Section Penerimaan per metode + Produk terjual (dari DailyReport)
      untuk periode aktif.
- [ ] **F1.7** Section Pelanggan (dari `/reports/customers`).
- [ ] **F1.8** Section Piutang (filter outstanding) + aksi tuntaskan.
- [ ] **F1.9** CSV export lengkap (semua halaman).
- [ ] **F1.10** Konsolidasi kas: `showCashSheet` → buka Laporan; pindah cetak
      Z-report; deprecate `DailyReportScreen`.
- [ ] **F1.11** Perf: daftar transaksi lazy (`ListView.builder`/Sliver) atau
      cap + load-more.

### Fase 2 - Backend ringan + insight
- [ ] **F2.1** Endpoint `timeseries`, `product-mix`, `payment-breakdown`.
- [ ] **F2.2** Perluas summary revenue: `by_channel`, `avg_order_value`,
      `customers_count`, (opsional) `prev_summary`.
- [ ] **F2.3** Section Penjualan: tren bar + per-kanal dari endpoint asli.
- [ ] **F2.4** Produk by omzet + per kategori.
- [ ] **F2.5** Δ% dari `prev_summary` (hemat 1 request).

### Fase 3 - Nice-to-have
- [ ] **F3.1** Export PDF ringkasan (share).
- [ ] **F3.2** Komparasi periode berdampingan (this vs last).
- [ ] **F3.3** Jam sibuk (heatmap hari×jam).
- [ ] **F3.4** Target/goal omzet + progress.
- [ ] **F3.5** Penjadwalan email laporan (butuh backend + notif).

---

## 8. File yang tersentuh (perkiraan)

Mobile:
- `screens/reports_screen.dart` - dirombak jadi hub bersection.
- `screens/daily_report_screen.dart` - dilebur / deprecated.
- `screens/cash_session_sheet.dart` - arahkan "Lihat laporan" ke Laporan.
- `state/reports_controller.dart` - cache/pagination/Δ%.
- `repositories/reports_repository.dart` - endpoint tambahan + export all.
- `models/report.dart` - model transaksi/customer/produk/metode + TxnRow.type/channel.
- `utils/report_export.dart` - export semua halaman.
- `utils/z_report_print.dart` (baru) - cetak Z-report bersama.
- `ui/` - komponen chart bar sederhana (inline, tanpa lib berat) + KPI tile.

Backend (Fase 2):
- `internal/billing/repository.go` / `handler.go` / `router` - endpoint baru +
  perluasan summary.

---

## 9. Edge cases & aturan

- **Bagi nol**: AOV, %, Δ% saat basis 0 → tampilkan "-", jangan `NaN`/`-100%`.
- **Δ% pagi hari**: periode berjalan vs periode lalu penuh bisa menyesatkan →
  beri label "sejauh ini" atau bandingkan rentang setara (mis. jam berjalan).
- **Timezone**: rentang harian pakai timezone tenant (backend sudah begitu di
  analytics/reports). Mobile kirim `from/to` tanggal lokal tenant.
- **Izin**: seluruh Laporan gated `reports.read` (owner). Section Kas juga butuh
  fitur kas aktif.
- **Mode aplikasi**: `pos_only` → sembunyikan kanal Booking; `booking_only` →
  sembunyikan Kasir/produk; `booking_pos` → semua.
- **Data besar**: transaksi/pelanggan **paginated**; jangan render ribuan baris.
- **Offline/gagal**: tiap section punya state error + retry sendiri (jangan
  gagalkan seluruh layar).
- **Cetak**: bila printer tak terhubung → pesan jelas (reuse pola receipt).

---

## 10. Pengujian

- **Unit**: agregasi DailyReport lintas hari; hitung AOV/Δ%/persen (edge nol);
  `periodKey`; parsing rows (id/type/channel/status).
- **Widget**: period bar (batas future, custom range); load-more transaksi;
  section error/empty; gating per app_mode & izin.
- **Manual/QA**: 3 mode aplikasi × (kosong / sedikit / >100 transaksi); pindah
  workspace; tablet vs HP; cetak Z-report; export CSV lengkap; tap baris → detail.

---

## 11. Rollout

1. Backend kolom `id` (sudah di `main`) → deploy agar baris tappable hidup.
2. Mobile Fase 1 di branch → build AAB internal → uji → rilis.
3. Fase 2 backend + mobile menyusul (fitur di-flag/deteksi kapabilitas agar
   mobile lama tak error bila endpoint baru belum ada).
4. Hapus `DailyReportScreen` setelah konsolidasi stabil.

---

## 12. Definisi selesai (Fase 1)

- Satu layar Laporan menggantikan dua permukaan; kas hanya operasi.
- Count daftar akurat + load-more + CSV lengkap.
- Baris transaksi tappable ke detail.
- Ada penerimaan per metode, produk terjual, pelanggan, piutang.
- Period fleksibel (preset + custom + navigasi) dengan rentang terlihat.
- `flutter analyze` bersih; gating mode/izin benar; tablet & HP rapi.

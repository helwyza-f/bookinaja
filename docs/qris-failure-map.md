# Peta kegagalan QRIS otomatis (QiosPay) - pesanan kasir & pelanggan

Status per 2026-12-15 (develop `d236c6da`). Fakta teknis yang membentuk semua skenario:

- **QR tidak bisa dibatalkan.** QiosPay tak punya API cancel; tiap QR hidup 30 menit sejak dibuat.
- **Tiap "Tampilkan QR" dengan nominal sama memakai ulang QR yang sama** (attempt segar < 30 mnt).
  Nominal berubah (tambah/kurang item, promo) → **QR baru dibuat, QR lama tetap hidup**.
- **Satu pesanan bisa punya beberapa QR hidup sekaligus**, semua bisa dibayar.
- Webhook lunas **menambah** nominal QR yang dibayar ke `paid_amount` (sejak fix B1; dulu set = grand_total).
- Lunas diketahui lewat webhook + polling layar QR (`statusProbe`) + realtime/push.

Legenda: ✅ sudah aman · ⚠️ sebagian · ❌ belum ditangani

## A. Kasir membatalkan / mengganti metode

| # | Skenario lapangan | Yang terjadi sekarang | Status | Antisipasi |
|---|---|---|---|---|
| A1 | QR tampil, pelanggan sudah bayar, kasir terlanjur tekan **Batal** | Saat Batal & sebelum bayar ulang, status dicek → ditutup sbg lunas QRIS | ✅ (d236c6da) | - |
| A2 | QR tampil → pelanggan pilih **tunai**, kasir batal QR & terima tunai, **QR tak di-scan** | Lunas tunai. QR lama kedaluwarsa sendiri 30 mnt | ✅ | Info "QR lama masih bisa dibayar hingga HH:MM" sudah tampil |
| A3 | Sama dgn A2 tapi pelanggan **tetap scan QR lama** | Tercatat **kelebihan bayar** + notifikasi staf "Pembayaran ganda" | ✅ (d236c6da) | Kasir refund kelebihan dari detail pesanan |
| A4 | Kasir batal QR → pilih **QRIS EDC / transfer manual** | Sama seperti A2/A3 | ✅ | - |
| A5 | Kasir tutup aplikasi / HP mati saat QR tampil, pelanggan bayar | QR dibuat dgn `close_on_paid` (bon tak dibiarkan terbuka) → webhook lunas langsung menutup bon di server | ✅ (A5) | - |

## B. Pesanan berubah setelah QR dibuat

| # | Skenario | Yang terjadi | Status | Antisipasi |
|---|---|---|---|---|
| B1 | QR Rp5.000 tampil → kasir **tambah item** (jadi Rp8.000) → QR baru Rp8.000 | 2 QR hidup. QR lama Rp5.000 dibayar → dibayar Rp5.000, **sisa Rp3.000** tetap tagihan + notifikasi staf "Pembayaran QRIS belum penuh" | ✅ (fix B1) | Kasir tampilkan QR baru utk sisa |
| B2 | Sama dgn B1, **kedua QR dibayar** | Dibayar 13.000, kelebihan bayar 5.000 + notifikasi pembayaran ganda | ✅ | Refund kelebihan |
| B3 | QR tampil → kasir **kurangi item** / pasang promo (jadi Rp4.000), pelanggan bayar QR lama Rp5.000 | Dibayar 5.000 > total 4.000 → tampil kelebihan bayar Rp1.000 | ✅ (fix B1) | Refund kelebihan |
| B4 | Promo/poin diterapkan setelah QR dibuat | Server menolak promo bila sudah lunas; bila belum → sama dgn B3 | ✅ (fix B1) | - |

## C. Pembatalan pesanan

| # | Skenario | Yang terjadi | Status | Antisipasi |
|---|---|---|---|---|
| C1 | QR tampil → pesanan **dibatalkan** (belum dibayar) → pelanggan tetap scan | Pesanan tetap batal, dana tercatat → "Dibatalkan · perlu refund" + notifikasi staf; menu "Kembalikan dana" di detail (mobile) | ✅ (fix C1) | Web belum punya UI refund pesanan |
| C2 | Pesanan lunas QRIS lalu **Batalkan & refund** | Refund dicatat, saldo QRIS tetap milik tenant | ✅ | - |

## D. Sistem / jaringan

| # | Skenario | Yang terjadi | Status | Antisipasi |
|---|---|---|---|---|
| D1 | Webhook QiosPay telat/hilang | Polling layar QR + rekonsiliasi (`bookinajapay/reconcile.go`) | ⚠️ | Pastikan reconcile berkala jalan utk attempt pending < 30 mnt |
| D2 | Webhook dikirim ulang (retry) | Attempt sudah `paid` → tak dihitung ganda | ✅ | - |
| D3 | Pelanggan bayar **nominal salah** (ketik manual / app bank membulatkan) | QiosPay tak akan "paid" → pending sampai kedaluwarsa | ⚠️ | Tak bisa dicocokkan otomatis; kasir verifikasi manual dari mutasi |
| D4 | Pelanggan bayar setelah QR **kedaluwarsa** | Umumnya ditolak e-wallet; bila lolos → dana di QiosPay tanpa pesanan | ⚠️ | Laporan platform: dana masuk tanpa attempt (buku kas) |
| D5 | Kasir buka dua HP / web+HP, QR dibuat di keduanya (nominal sama) | Dipakai ulang QR yg sama | ✅ | - |
| D6 | Pelanggan scan QR di **layar pelanggan** (self-order) & kasir sekaligus | Nominal sama → QR sama; beda nominal → sama dgn B1 | ✅ | - |

## E. Pengalaman pelanggan

| # | Skenario | Status | Antisipasi |
|---|---|---|---|
| E1 | Nominal scan ≠ total aplikasi (kode verifikasi) | ✅ web + mobile (59f054f5) | - |
| E2 | Pelanggan bayar tapi layar kasir belum berubah | ✅ (E2) | Polling 4 dtk + tombol "Cek pembayaran" (mobile & web) |
| E3 | Pelanggan minta refund pembayaran QRIS | ✅ | Refund tunai/transfer oleh tenant, dana QRIS tetap dicairkan |

## Prioritas perbaikan

1. ~~**B1**~~ selesai - webhook menambah nominal QR yg dibayar (juga B2, B3, B4, D6).
2. ~~**C1**~~ selesai - pesanan batal tetap batal, dana perlu dikembalikan.
3. **Batalkan QR lama di sistem** saat QR baru dibuat (attempt lama → `superseded`) supaya mudah dilacak di riwayat, walau QR fisiknya tetap bisa dibayar (hasilnya tetap tercatat benar setelah fix 1).
4. ~~**A5**~~ selesai - bon kasir ditutup server saat QR lunas.
5. ~~**E2**~~ selesai - tombol "Cek pembayaran".
6. ~~Web: polling QR pesanan menganggap bayar sebagian sbg lunas~~ selesai - pesanan pakai `fullPayment` (DP booking tetap longgar).

## F. HP server QiosPay offline (dana masuk, tak terdeteksi)

- **F1 · Klaim QRIS manual** ✅ - kasir (web + mobile) tombol "Pelanggan sudah bayar, tapi belum terdeteksi?" di layar QR → foto bukti → pesanan dianggap terbayar (event "Pembayaran QRIS (manual) · menunggu konfirmasi"), attempt `claimed`, saldo tenant BELUM dikredit. Tabel `bpay_qris_claims` (migr 203).
- **F2 · Antrean admin** ✅ - panel admin Bookinaja Pay tab "QRIS manual" + notif grup ops. Setujui = kredit ledger via pipeline settlement; Tolak = paid_amount dikurangi, bon dibuka lagi, event payment klaim dihapus, tenant dapat notif aplikasi.
- **F3 · Webhook/rekonsiliasi menyusul** ✅ - attempt `claimed` yg lunas di QiosPay → klaim otomatis approved, ledger dikredit sekali (guard kredit dobel per source_ref).
- **F5 · Klaim booking (DP & pelunasan)** ✅ - pelanggan (web `/user/me/bookings/:id`, mobile layar bayar) / staf (`POST /admin/bookings/:id/qris-claim`) klaim → booking diproses spt lunas lewat pipeline settlement, kredit ledger berstatus `held` (tak dihitung saldo). Setujui = held→settled; Tolak = kredit dihapus + booking dipulihkan dari `prev_state` (migr 204). Webhook expired utk QR yg sudah diklaim/lunas diabaikan.
- **F4 · Alert HP offline** ⏳ - tunggu jawaban QiosPay (ada webhook status HP?).

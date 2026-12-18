# Ringkasan sesi 2026-12-15 — Refund, QRIS Bookinaja Pay (QiosPay), klaim manual

Branch `develop` (kerja langsung, tanpa feature branch). Staging = VPS yang sama dgn prod (2GB) → jangan deploy bersamaan; push hanya setelah run develop sebelumnya selesai.

## 1. Refund & laci kasir
Keputusan bisnis:
- Dana QRIS salah bayar tetap milik tenant & tetap dicairkan; tenant refund pakai uang sendiri (tunai dari laci / transfer).
- Default refund: booking = Transfer, pesanan = Tunai. Refund tunai WAJIB shift terbuka.
- Kode unik QiosPay dibayar pelanggan (tak dipotong dari tagihan).

Implementasi:
- `platform/cashdrawer` (`RecordRefundTx`, kind `refund`) → mutasi laci; Z-Report & sesi kas mengurangi refund (`Totals.Refund`).
- `bpay.RecordTenantRefundTx` → catatan debit `bpay_refund` (saldo tak dipotong).
- Refund pesanan (termasuk pesanan batal yg masih pegang dana) & booking (`MarkRefunded` + pilihan metode).
- Migr 202: `sales_orders.payment_status` boleh `refunded`.
- Web + mobile: sheet refund booking (Transfer/Tunai), baris "Refund tunai" di Z-Report.

## 2. QRIS QiosPay — perilaku & perbaikan
Fakta QiosPay: QR hidup 30 mnt, tak ada API cancel/refund, nominal sama = QR dipakai ulang, nominal beda = QR baru (lama tetap hidup). `invoice.expired` dikirim utk tiap QR yg tak dibayar (normal).

Perbaikan:
- Layar QR web+mobile tampil nominal scan (tagihan + kode verifikasi) + tombol "Cek pembayaran".
- Webhook pesanan: QR lama yg dibayar MENAMBAH nominal (`ApplySalesOrderGatewayPayment`: paid/partial/duplicate/cancelled), bayar dobel/di pesanan batal → notif staf; bon ditutup server bila `close_on_paid`.
- Layar QR pesanan (web) lunas hanya bila sisa 0 (`fullPayment`).
- Bug webhook 500: `$3` ambigu (cast `::numeric`); `invoice.expired` pesanan tak lagi menulis `payment_status=expired` (cukup tandai attempt); expired utk QR booking yg sudah lunas/diklaim diabaikan.
- Riwayat pesanan: ref QRIS pendek `#XXXXXX`.
- Peta kegagalan lengkap: `docs/qris-failure-map.md` (A–F).

## 3. Bookinaja Pay operasional
- Notif ke owner tenant: TANPA WA sama sekali, cukup aplikasi (inbox+push).
- Pengingat pencairan 08.00 WIB ke grup ops: ringkasan + 1 pesan per tenant siap-salin (bank, nomor, nama, nominal polos, berita) via `opsnotify.NotifyMany`. Tenant ditahan (belum verifikasi/ganti nomor) tak dikirimi data transfer. Tetap "Tandai terkirim" di panel.
- Rekonsiliasi QiosPay tiap 30 mnt; temuan recovered/mismatch/error dikirim ke grup ops (sekali per order). Hanya menghitung kredit `settled`.
- Callback URL toko di dashboard QiosPay = cadangan utk tagihan manual dashboard; sementara diisi staging `https://dev-api.bookinaja.com/api/webhooks/qiospay` → GANTI ke `https://api.bookinaja.com/...` saat Bookinaja Pay naik prod.

## 4. Klaim QRIS manual (HP server QiosPay offline)
Tabel `bpay_qris_claims` (migr 203, 204). Kode: `backend/internal/platform/midtrans/qris_claim.go`.
- **Pesanan kasir**: link "Pelanggan sudah bayar, tapi belum terdeteksi?" di layar QR kasir (web `QrisClaimPanel`, mobile `showQrisClaimSheet`) → foto bukti → paid_amount bertambah, attempt `claimed`, ledger BELUM dikredit. Setujui = settlement pipeline; Tolak = paid_amount dikurangi, bon dibuka lagi, event payment klaim dihapus.
- **Booking DP & pelunasan**: pelanggan (web `/user/me/bookings/:id`, mobile layar bayar) atau staf (detail booking web+mobile, izin pos.cash.settle) → booking diproses spt lunas, kredit ledger `held` (tak masuk saldo). Setujui = held→settled; Tolak = kredit dihapus + booking dipulihkan dari `prev_state`.
- Webhook/rekonsiliasi menyusul → klaim auto-approve, guard kredit dobel.
- Admin panel Bookinaja Pay: tab "QRIS manual" (bukti, nominal cari di mutasi, setujui/tolak) + notif grup ops.
- Endpoint: `POST /admin/sales-orders/:id/qris-claim`, `POST /admin/bookings/:id/qris-claim`, `POST /user/me/bookings/:id/qris-claim`, `POST /customer/bookings/:id/qris-claim`, `GET/POST /platform/bookinaja-pay/qris-claims[/:id/approve|reject]`.

## 5. Infra / deploy
- Workflow staging: build api/fe/admin berurutan, `command_timeout 25m`, `docker builder prune --filter until=72h`.
- SSH staging: host alias `bookinaja-staging` (key `~/.ssh/bookinaja_staging`).
- Alert server load muncul tiap deploy (build di VPS bersama prod). Opsi permanen: build image di GitHub Actions lalu pull, atau pisah VPS staging.

## Pending / belum dikerjakan
- Tanya QiosPay: (1) notifikasi saat HP offline dibaca ulang setelah online? (2) ada webhook/API status HP? (3) bayar setelah expired tercatat? → menentukan F4 (alert HP offline).
- Web belum punya UI refund pesanan (mobile sudah).
- Pesanan yg di-refund lalu dihapus: mutasi refund laci tetap ada.
- Semua perubahan mobile butuh build AAB baru.
- Belum dites e2e di staging: klaim QRIS (pesanan & booking), approve/tolak.

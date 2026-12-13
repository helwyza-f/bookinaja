# Smoke Test E2E — develop vs main (2026-12-13)

Cakupan: semua commit `develop` yang belum ada di `main` (rilis terakhir PR #169, 2026-12-10) + redesign sheet "Coba demo" (belum commit).

**Lingkungan:** staging — web `https://dev.bookinaja.com`, API `https://dev-api.bookinaja.com/api/v1`
Pastikan staging sudah menjalankan `develop` terbaru dan migrasi `000198_account_apple_subject` sudah jalan.

Run app mobile ke staging:

```bash
cd mobile/bookinaja
flutter run -d emulator-5554 --dart-define=API_BASE_URL=https://dev-api.bookinaja.com/api/v1 --dart-define=LINK_HOST=dev.bookinaja.com
```

**Wajib lulus sebelum merge:** A1–A5, D22, C16.

---

## A. Keamanan booking — OTP nomor terdaftar

**Form booking publik (web, halaman tenant)**

- [x] A1. Nomor **baru** → nama wajib, booking berhasil
- [x] A2. Nomor **terdaftar** tanpa login → nama read-only, muncul field OTP + tombol minta kode, booking terkunci sampai OTP valid
- [ ] A2a. OTP masuk via **WhatsApp resmi (WABA)**; di atas cap harian / WABA gagal → fallback Fonnte (cek log audit OTP di admin platform: provider `whatsapp_waba` / `fonnte`)
- [x] A2b. Setelah "Minta kode", tombol jadi hitung mundur "Ulang 60d" dan nonaktif; setelah 0 → "Kirim ulang".
- [x] A3. OTP salah → ditolak
- [x] A4. Login sebagai pemilik nomor → booking tanpa OTP
- [x] A5. Booking dengan nomor orang lain tidak memberi akses ke akun tersebut

**Booking manual (web admin & mobile)**

- [ ] A6. Nomor terdaftar → nama terkunci; nomor baru / tanpa nama → nama wajib
- [x] A7. Ganti nomor → nama dibersihkan
- [x] A8. Submit tanpa nama → error rapi (400), bukan 500

## B. Sewa harian / mingguan / bulanan / tahunan

- [x] B9. Buat booking sewa harian & bulanan (web publik, admin, mobile)
- [x] B10. Label "1 bulan" / "1 hari" (bukan "720 jam" / "sesi"); jadwal tampil dengan tanggal selesai (bukan 14:00–14:00)
- [x] B11. Sewa lintas hari muncul di **setiap hari** yang ditempati — kalender & okupansi (web admin + mobile)
- [x] B12. Detail booking publik & `user/me/bookings/[id]` menampilkan "Sewa N bulan"

## C. Demo

- [x] C13. Web `/demos`: filter Booking / Kasir / Booking + Kasir; kartu Kafe, Resto, Toko, Apartemen & Kos tampil
- [x] C14. Tombol/link website demo mengarah ke domain **staging**, bukan prod
- [x] C15. Login owner demo `?demo=1` berfungsi
- [x] C16. Mobile "Coba demo tanpa daftar": pilih jenis → pilih bisnis → "Masuk demo" → masuk dashboard (cek juga tampilan sheet baru)
- [x] C17. Sesi demo: Akun owner, Ajak teman, Ganti workspace tersembunyi → diganti ajakan "Daftar bisnis gratis"; kartu setup verifikasi email tidak muncul
- [x] C18. Setelah reset demo (`backend/scripts/demo/demo_reset.sql`): tenant kasir punya penjualan 7 hari & stok menu pulih; paket harian office-demo tidak kosong

## D. App mobile khusus bisnis

- [x] D19. Install baru → slide onboarding → izin notifikasi diminta **setelah** onboarding selesai
- [x] D20. Landing: Daftar bisnis gratis / Masuk / Coba demo; tidak ada jalur customer
- [ ] D21. Layar masuk / daftar / lupa password: tampilan baru, alur lengkap sampai daftar bisnis berhasil
- [ ] D22. **Sign in with Apple** (iOS): akun baru, login ulang, akun yang sudah tertaut
- [ ] D23. Masuk dengan Google tetap berfungsi
- [x] D24. Deep link QR meja / `/t/...` dibuka di **website**, bukan di app

## E. Pricing & lain-lain

- [x] E25. Ubah harga paket di admin platform → `/pricing` langsung berubah tanpa redeploy
- [x] E26. Baris "Bayar sekali, tanpa perpanjangan" tercentang untuk paket Lifetime
- [x] E27. 6 artikel blog baru bisa dibuka

---

## Catatan hasil

| Poin | Status | Catatan |
|------|--------|---------|
| A4 | ✅ Lulus | Customer login → form tanpa OTP, nomor terisi, booking EB29F466 dibuat & langsung ke detail booking |
| A5 | ✅ Lulus | POST /public/bookings tanpa sesi, nomor terdaftar → requires_otp, access_token kosong, tanpa redirect_url; detail & exchange 401 |
| A6 | ⚠️ Sebagian | Web admin lulus penuh. Mobile: nama terkunci utk nomor terdaftar ✅; "nama wajib utk nomor baru" belum teruji (app menolak nomor tes palsu: cek WhatsApp) |
| A7 | ✅ Lulus | Web & mobile: nama auto-fill dikosongkan saat nomor diganti (nama ketikan manual tetap, disengaja) |
| A8 | ✅ Lulus | Tanpa nama + nomor baru → 400 "Isi nama untuk membuat akun dengan nomor ini" (publik & manual) |
| D19 | ✅ Lulus | Install baru (data app dibersihkan): onboarding → Lewati → izin notifikasi baru muncul |
| B9 | ⚠️ Sebagian | Web publik: paket Harian/Bulanan/Tahunan tampil "/ HARI", "/ BULAN", "/ TAHUN". Booking bulanan 2 bln via manual admin OK (Studio 1A, 20 Des). Mobile belum dites |
| B10 | ✅ Lulus (web) | Durasi "1–12 BULAN"; rangkuman & detail admin tampil tanggal selesai ("14:00 - 14:00, 18 Feb") |
| B11 | ✅ Lulus (web) | Sewa harian Maya Lestari (12→13 Des) muncul di kalender 12 & 13; okupansi Studio 1B blok menyambung sampai 14:00 |
| B12 | ⚠️ Temuan → diperbaiki (bf98e693) | `user/me/bookings/[id]`: jam "14:00 - 14:00, 11 Mar" ✅, tapi rincian tertulis "2 Sesi · Rp 6.500.000" utk paket bulanan. Kini label satuan dari durasi paket ("2 Bulan"); ikut diperbaiki: harga mulai di katalog publik & dialog perpanjang di POS (sebelumnya "Sesi" utk selain per jam). Uji ulang setelah deploy |
| — | Temuan → diperbaiki (belum deploy) | "1 bulan" = 30 hari: 13 Des → 12 Jan, 2 bln dari 20 Des → 18 Feb (bukan bulan kalender 13 Jan / 20 Feb). Kini bulan/tahun kalender di backend (create & preview), form publik web, dan app; admin web sudah memakai addMonths. Perpanjang sesi: kini juga bulan kalender, dan sewa harian–tahunan bisa diperpanjang (sebelumnya selalu ditolak "MAX EXTENSION" karena batas 23:59) |
| — | Temuan | Detail admin booking masa depan: "WAKTU TUNGGU 158:31:32" (jam:menit:detik ratusan jam, sulit dibaca) |
| C15 | ✅ Lulus | Login demo /admin/login?tenant=gaming-demo&demo=1 |
| — | Temuan → diperbaiki (belum deploy) | Web admin menerima nomor tanpa cek WhatsApp, mobile menolak. Kini booking manual web juga cek /public/validate-phone untuk nomor baru |
| — | Temuan → diperbaiki | Sheet Coba demo: kartu tanpa banner kini terang tanpa gradasi gelap, tagline yg mengulang nama disembunyikan |
| C13 | ✅ Lulus | Filter Semua 6 / Booking 3 / Kasir 1 / Booking + Kasir 2; filter Kasir hanya menampilkan Kafe, Resto & Toko |
| C14 | ✅ Lulus | /demos/apartment-rental: Buka Website Demo → apartemen-demo.dev.bookinaja.com, Dashboard Owner → dev.bookinaja.com |
| C16 | ✅ Lulus (Android) | Coba demo → Booking → Bookinaja Residence (berfoto) → Masuk demo → dashboard tanpa kartu setup. Catatan: staging hanya punya 3 tenant demo (apartemen, gaming, kafe), jadi kategori Booking berisi 1; prod punya 6 |
| C17 | ✅ Lulus | Lainnya: kartu "Kamu sedang mencoba demo" + Daftar bisnis gratis + Keluar; Ajak teman & Ganti workspace tidak ada; Pengaturan lanjutan tanpa Akun owner. Minor: subjudul menu masih "Mode aplikasi, akun owner, umpan balik, log" |
| C18 | ✅ Lulus (staging) | kafe-demo: 105 penjualan 7 hari terakhir (7 hari berbeda), 10 menu berstok, tidak ada yang habis. office-demo tidak ada di staging |
| D20 | ✅ Lulus (Android) | Landing: Daftar bisnis gratis / Masuk / Coba demo tanpa daftar; tidak ada jalur customer |
| A1 | ⚠️ Temuan → diperbaiki (5b030c92) | Nomor baru tanpa nama → 400 ✅. Tapi booking yang gagal karena slot bentrok tetap membuat akun customer, jadi percobaan berikutnya dengan nomor yang sama diminta OTP. Kini slot dicek sebelum akun dibuat. Uji ulang setelah deploy |
| A2 | ✅ Lulus (web staging) | Nomor terdaftar: nama terkunci, field OTP + "Minta kode", Simpan & Lanjut nonaktif sampai terverifikasi |
| A2a | ⏳ Tidak bisa diuji | Kode terkirim (otp_logs: whatsapp, sent), tapi log tidak mencatat provider WABA/Fonnte; WABA belum aktif |
| A2b | 🟡 Sebagian | Setelah Minta kode → "Ulang 60d" nonaktif dan menghitung mundur ✅; tampilan "Kirim ulang" di detik 0 belum dilihat |
| A3 | ✅ Lulus | Kode salah → "kode verifikasi belum sesuai", tombol tetap nonaktif. Kode benar → "Nomor terverifikasi", booking 6 hari dibuat dan langsung masuk ke detail booking akun |
| D24 | ✅ Lulus (Android) | `https://bookinaja.com/t/...` dan `/table/...` tidak ditangkap app (tidak ada intent filter); `https://dev.bookinaja.com/t/kafe-demo` terbuka di Chrome |
| A1 (ulang) | ✅ Lulus setelah 5b030c92 | Nomor baru: percobaan pertama bentrok → 409, percobaan kedua di tanggal kosong langsung dapat `redirect_url` (tanpa OTP) |
| B12 (ulang) | ✅ Lulus | `/user/me/bookings/[id]`: "BULANAN 2 Bulan · Rp 6.500.000". Booking bulanan baru 2 bulan dari 10 Jul 14:00 berakhir 10 Sep 14:00 (bulan kalender). Booking lama yang dibuat sebelum perubahan tetap memakai tanggal selesai lamanya |
| E25 | ✅ Lulus | Diuji saat hotfix #171: ubah harga di DB + revalidasi dari container API → /pricing langsung berubah |
| E26 | ✅ Lulus | /pricing staging: baris "Bayar sekali, tanpa perpanjangan" = Starter -, Pro -, Lifetime ✓ |
| E27 | ✅ Lulus | 6 artikel blog baru (cuci mobil, spa, les, bakery, laporan keuangan cafe, mini soccer) → 200 |
| D21, D23 | ⏳ Perlu pemilik akun | Daftar bisnis butuh klik link verifikasi di email, dan login Google butuh akun Google asli; harus dicoba langsung oleh pemilik akun |
| A2b (ulang) | ✅ Lulus | Selama hitung mundur tombol "Ulang Nd" nonaktif; di detik 0 berubah jadi "Kirim ulang" dan aktif |
| A6 | 🟡 Sebagian (Android) | Nomor terdaftar: nama yang sudah diketik admin diganti nama tersimpan ("Uji A2b") dan dikunci, dengan "Pelanggan terdaftar. Nama sesuai data pelanggan." ✅. Nomor baru: nomor fiktif ditolak cek WhatsApp ("Nomor WhatsApp tidak valid"), jadi "nama wajib utk nomor baru" perlu dicoba dengan nomor WA asli |
| B9 | ✅ Lulus | Web publik (harian 6 hari, A3) dan app admin (BULANAN, 14 Des 14:00 → 14 Jan 14:00, "Sewa 1 bulan", maks 12 bulan, tagihan Rp6.500.000, DP Rp2.600.000). Minor: header beranda app masih "Min, 13 Des" setelah lewat tengah malam sampai app dibuka ulang |

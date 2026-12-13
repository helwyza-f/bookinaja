# Handoff: form booking "nomor dulu" (2026-12-10)

Status: **di develop + staging, BELUM merge ke main/prod** (user minta tahan dulu).
Commit: `f91c7bce` (fitur) + `8b13e3bb` (kasus nomor terdaftar tanpa nama).

## Latar
Di form booking publik web, nama auto-fill dari nomor WA bisa diubah customer,
dikhawatirkan menimpa nama pemilik nomor. Hasil cek: backend `customer.Upsert`
memang tidak pernah menimpa nama yang sudah ada, tapi UX-nya membingungkan dan
nama orang lain tampil di form.

## Yang diubah
- **Web** `frontend/src/app/(dashboard)/[tenant]/(public)/bookings/[id]/page.tsx`
  - Default cuma kolom nomor WA. Cek WA aktif + cek terdaftar (`/public/validate-customer`).
  - Terdaftar: satu keterangan hijau "Nomor terdaftar. Booking masuk ke akunmu.", tanpa kolom nama, tanpa menampilkan nama.
  - Belum terdaftar: keterangan "Nomor belum terdaftar. Isi nama, akunmu dibuat otomatis." + kolom Nama (wajib).
  - Toast "Senang melihatmu kembali, {nama}" dan label "Nama tersimpan" dihapus (biar pesan tidak dobel).
  - Payload `customer_name` dikirim kosong bila nomor terdaftar. Setelah submit tetap diarahkan ke akun (`/user/verify?code=…`, sudah ada).
- **Backend** `backend/internal/reservation/{model.go,service.go}` (`Service.Create`)
  - `customer_name` tidak lagi `binding:"required"`.
  - Nomor terdaftar & nama tersimpan tidak kosong → selalu pakai nama tersimpan.
  - Nomor baru tanpa nama → error "Nomor ini belum terdaftar, isi nama untuk membuat akun".
  - Berlaku juga untuk admin `/bookings/manual` (path sama).
- **Mobile**: tidak diubah. Booking customer di app wajib login OTP, nama/nomor dari akun.

## Verifikasi di staging (API, tenant `gaming-private-room`)
| Alur | Kasus | Hasil |
|---|---|---|
| Publik | terdaftar, nama kosong | OK, nama tetap |
| Publik | terdaftar, "NAMA PALSU" | OK, nama tetap "der" |
| Publik | baru, nama kosong | ditolak (pesan di atas) |
| Publik | baru, ada nama | akun dibuat |
| Admin | terdaftar, nama lain | OK, nama tetap |
| Admin | baru, ada nama | dibuat |
| Admin | baru, nama kosong | ditolak |

5 booking tes sudah di-soft-delete. Pelanggan tes tersisa di staging:
`081200009991` (Tes Baru), `081200009992` (Walkin Admin).

## Belum dicek / lanjutan
- Tampilan form web di browser (dev.bookinaja.com/<slug>/bookings/<resource_id>).
- Halaman admin web "booking baru" masih auto-fill nama dari nomor (memang perlu untuk admin).
- Catatan keamanan (belum dikerjakan): `/public/validate-customer` publik masih membalas nama
  pelanggan untuk nomor apa pun; booking tamu menandai `phone_verified_at` tanpa OTP.
- Setelah oke: PR develop→main, merge **sendirian** (jangan barengan deploy lain).

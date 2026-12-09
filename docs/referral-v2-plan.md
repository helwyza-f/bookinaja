# Referral v2: "Ajak teman, kalian berdua dapat 1 bulan gratis"

Status: **backend + web + admin platform selesai & live di staging; mobile selesai (commit lokal, ikut AAB berikutnya)** (2026-12-07, migrasi 000192). Deep link `bookinaja://r/KODE` belum.
Endpoint: owner `GET /admin/referral`, `POST /admin/referral/claim`, `PUT /admin/referral/code`; publik `GET /public/referral/:code`; platform `GET /platform/referrals`, `POST /platform/referrals/assign`, `PUT /platform/referrals/settings`.
Pemicu: tenant Whitebox Studio Rental (prod) - mayoritas dari 48 pelanggannya
adalah vendor (fotografer, MUA, vendor wisuda) yang cocok jadi tenant Bookinaja.
Rencana: minta Whitebox mereferalkan Bookinaja ke vendor-vendornya.

## Kondisi sekarang (v1) & alasan diganti

- Kode referral per tenant (`tenants.referral_code`, dari slug) → link
  `/register?ref=KODE` → disimpan di **localStorage** → dibaca saat workspace dibuat
  (`account/service.go` CreateWorkspace, `req.ReferralCode` → `referred_by_tenant_id`).
- Hadiah: **Rp100.000 tunai sekali** saat yang diajak bayar langganan pertama
  (`CreateReferralRewardIfEligible` di `platform/midtrans/repository.go` & `billing/repository.go`,
  tabel `referral_rewards`), dicairkan via `referral_withdrawal_requests` + transfer manual admin.
- Web saja (`settings/referral/page.tsx`); mobile tidak ada.
- **Pemakaian prod: 0** (0 tenant ter-refer, 0 reward, 0 penarikan) → aman dipensiunkan tanpa migrasi data.

Masalah: atribusi rapuh (localStorage, tak ada kolom ketik kode, tak jalan di mobile/beda device),
pencairan tunai = beban operasional, hanya pengajak yang untung, hadiah sekali, pengajak tak bisa lihat status.

## Keputusan yang sudah diambil

- **Tanpa pencairan tunai.** Hadiah = perpanjangan masa langganan, otomatis.
- **Dua arah, sama-sama untung:**
  - Pengajak: **+1 bulan paket yang sedang dipakai** (Pro → Pro, Starter → Starter).
  - Yang diajak: **+1 bulan pada paket yang dibayar** (bayar 1 bln dapat 2; tahunan dapat 13 bln).
- Dipicu saat **pembayaran langganan pertama** yang diajak berhasil (bukan saat daftar) → anti akun palsu.
- Batas: **maks 12 bulan hadiah per pengajak per 12 bulan berjalan** (kelebihan dicatat `capped`).
- Jalur komisi tunai untuk partner/reseller = **program terpisah, nanti** bila dibutuhkan
  (tabel withdrawal lama bisa dipakai ulang).

Harga (prod, `platform_feature_settings.plan_pricing`): Starter Rp99.999/bln, Pro Rp199.999/bln.

## Keputusan tambahan (dijawab user 2026-12-07)

1. Kredit pengajak saat ia **masih trial / langganan habis** → disimpan `pending`, diterapkan
   otomatis saat ia bayar langganan berikutnya.
2. Kode **dari nama bisnis**, huruf besar (mis. `WHITEBOX`), boleh diubah owner 1x; kode lama tetap alias.
3. Kode bisa dimasukkan **saat daftar** dan **belakangan dari dalam app** (menu Lainnya / Pengaturan
   Referral), selama tenant **belum pernah punya pengajak**. Kode sendiri ditolak.
4. **Admin platform bisa memasangkan (assign) pengajak** ke tenant atas permintaan pelanggan
   (dicatat siapa admin yang memasang).

## Revisi 2026-12-07: kode per owner (disetujui user)

- Kode undangan milik **akun owner** (tabel `referral_owners`, migrasi 000193), satu kode untuk semua bisnisnya.
  Saat pertama dibuat diambil dari kode bisnis tempat owner membuka halaman Ajak teman; kode per bisnis lama tetap berlaku.
- Owner memilih **bisnis penerima bonus** (`reward_tenant_id`, bawaan = bisnis tempat halaman pertama dibuka);
  dibaca saat teman membayar, kredit pending ikut pindah saat pilihan diganti. `PUT /admin/referral/reward-tenant`.
- Kuota 12 bln/12 bln dihitung **per owner**. Ubah kode 1x per owner.
- **Bonus pengajak hanya untuk owner baru**: bila owner bisnis yang diajak sudah pernah tercatat sebagai yang diajak
  lewat bisnis lain → status `repeat` (pengajak 0 bln, yang diajak tetap +1 bln).
- Tenant lama tanpa akun owner (alur `/register` lama) tetap per bisnis.

## Rancangan teknis

### Aturan
- Sekali per tenant yang diajak (`referred_tenant_id` UNIQUE). Trial, lifetime deal admin, perpanjangan berikutnya tidak memicu.
- "Pembayaran pertama" = belum ada order langganan `paid` sebelum order ini.
- Self-referral ditolak (workspace milik akun yang sama dengan pengajak).
- Pengajak aktif → `subscription_current_period_end += 1 bulan`. Pengajak trial/habis → kredit `pending`
  diterapkan di pembayaran berikutnya.
- Kode diisi belakangan / di-assign admin: hadiah dipicu oleh **pembayaran langganan pertama setelah
  atribusi** (tenant yang sudah pernah bayar tetap bisa diajak; idempoten lewat `referred_tenant_id` UNIQUE).

### Database (migrasi berikutnya, saat ini terakhir 000191)
- Pakai ulang `tenants.referral_code` & `tenants.referred_by_tenant_id`.
- Regenerasi kode jadi huruf besar mudah diketik; **kode lama tetap diterima sebagai alias** (link lama tetap jalan).
- Tabel baru `referral_credits`: `id`, `referrer_tenant_id`, `referred_tenant_id` UNIQUE, `months` (1),
  `status` (`applied` | `pending` | `capped`), `source_order_id`, `applied_at`, `created_at`.
- `referral_rewards` & `referral_withdrawal_requests` dibiarkan (kosong), tidak dipakai lagi.

### Backend - package baru `internal/referral`
- `Resolve(code)` - cari pengajak (case-insensitive, termasuk alias lama).
- `Attribute(tenantID, code)` - dipanggil saat workspace dibuat (pindahkan logika dari `account/service.go`).
- `OnFirstPaidSubscription(tx, tenantID, orderID, interval)` - **di dalam transaksi aktivasi**, dipanggil dari
  dua jalur: webhook Midtrans `sub-…` (`platform/midtrans/service.go` sekitar `ActivateSubscriptionExec`)
  dan `billing` (`billing/repository.go`). Tambah 1 bulan ke `end` yang diajak **sebelum** aktivasi,
  buat baris kredit pengajak, perpanjang pengajak bila aktif. Ganti panggilan `CreateReferralRewardIfEligible`.
- `ApplyPendingCredits(tx, tenantID)` - saat tenant mana pun bayar, terapkan kredit `pending` miliknya.
- Notif: push + inbox ke pengajak ("🎉 X berlangganan, kamu dapat 1 bulan Pro gratis");
  grup ops via `opsnotify` ("Referral berhasil: X ← Whitebox").
- Endpoint:
  - Tenant owner: `GET /admin/referral` → kode, link, ringkasan (diajak/trial/berlangganan/bulan didapat/sisa kuota), daftar ter-refer + status.
  - Owner yang belum punya pengajak: `POST /admin/referral/claim {code}` (isi kode belakangan; tolak kode sendiri / workspace akun yang sama).
  - Publik: `GET /public/referral/:code` → nama + logo pengajak (banner halaman daftar), 404 bila tak valid.
  - Platform: `POST /platform/referrals/assign {tenant_id, code}` - pairing manual atas permintaan
    pelanggan (simpan `assigned_by_admin_id`; boleh ganti pengajak selama kredit belum `applied`).
  - Platform: `GET /platform/referrals` (daftar + filter) & setelan program di `platform_feature_settings`
    key `referral_program` (aktif, bulan pengajak, bulan yang diajak, batas/tahun).
- Test: atribusi, pembayaran pertama vs berikutnya, kredit pending, cap 12, idempoten (webhook ganda tak dobel), self-referral.

### Alur daftar
- Link `bookinaja.com/r/KODE` (route baru) atau `?ref=KODE` → simpan ke localStorage **dan cookie** 30 hari.
- `frontend/src/app/signup/page.tsx`: banner "Diundang oleh **Whitebox Studio** - dapat 1 bulan gratis saat berlangganan"
  + kolom **"Kode undangan (opsional)"** tervalidasi; kode dikirim saat workspace dibuat (termasuk daftar via Google).
  Lihat `REFERRAL_STORAGE_KEY` di `components/onboarding/business-form.tsx`.
- Mobile (`mobile/bookinaja`): kolom kode di form buat bisnis + deep link `bookinaja://r/KODE` (AAB berikutnya).

### Tampilan
- Web `settings/referral/page.tsx` dirombak: kode besar, Salin link, **Bagikan ke WA** (pesan siap kirim),
  kartu ringkasan, daftar ter-refer + status. **Hapus** bagian penarikan/rekening.
- Mobile: layar "Ajak teman" di menu Lainnya, termasuk kolom "Punya kode undangan?" bila belum punya pengajak.
- Halaman langganan/checkout: tampilkan "Bonus undangan: +1 bulan" / "Kredit referral: +N bulan".
- Admin platform (`admin/`): halaman **Referral** menggantikan "Penarikan Referral" (daftar, statistik, form setelan, tombol **Pasangkan pengajak** per tenant).

### Urutan kerja & rilis
1. Backend + migrasi + test.
2. Web (daftar + halaman Referral) + admin platform.
3. Mobile (boleh menyusul; backend kompatibel dengan app lama - endpoint lama tak dihapus).
4. Setelah live: set kode Whitebox = `WHITEBOX`, siapkan pesan ajakan untuk Whitebox.

## Data pendukung (prod, 2026-12-06)
- Whitebox: 156 booking / 48 pelanggan sejak 8 Nov 2026. Top: Lues Makeup (34 booking, Rp16,3 jt),
  Wafi Merekah (11), Plajoe (7 + 4 sbg "Plajoe photography"), Memories (5), Marisa (4 + 1 duplikat).
- Ada pelanggan ganda beda ejaan (PLAJOE / Plajoe photography, MARISA / Marisa).
- Tenant prod: 7 Pro aktif, 6 Pro trial, 1 trial.

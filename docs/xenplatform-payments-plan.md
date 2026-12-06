# XenPlatform Payments - Migration Plan (BYO → Managed Sub-Accounts)

> Rencana migrasi arsitektur pembayaran Bookinaja dari **BYO per-tenant**
> (tiap tenant menyimpan kredensial gateway sendiri) ke **XenPlatform**
> (Bookinaja punya 1 akun utama; tiap tenant = **managed sub-account** Xendit).
>
> **Status:** rencana - BELUM dikerjakan. Ditulis 2026-08-25.
> **Prasyarat bisnis:** akun utama Xendit Bookinaja lolos aktivasi/KYC dulu,
> lalu apply XenPlatform (pilih tipe **Managed account**).

---

## 0. Tujuan & prinsip

- **Dua aliran dana terpisah:**
  | Aliran | Pembayar | Penerima | Akun |
  |---|---|---|---|
  | Langganan bulanan | Tenant | **Bookinaja** | Akun utama Xendit |
  | Pembayaran booking | Customer | **Tenant** | Managed sub-account tenant |
- **Bookinaja BUKAN penampung dana booking.** Wajib pakai **Managed account**
  (dana settle langsung ke tenant, KYC oleh Xendit), bukan **Owned account**
  (dana ngumpul di master → kita jadi custodian). Ini keputusan arsitektur inti.
- **Komisi opsional tanpa memegang dana:** pakai **platform fee rule**
  XenPlatform (`for-user-id` + fee ke master). Principal tetap ke tenant.
- **Satu integrasi, bukan N kredensial.** Charge booking pakai kredensial
  master + header `for-user-id` (sub-account tenant), menggantikan penyimpanan
  server/client key per tenant.

> ⚠️ **Verifikasi ke Xendit sebelum eksekusi:** (1) Managed account settle
> langsung ke tenant (bukan lewat master); (2) platform fee jalan di Managed
> account; (3) lama & syarat KYC managed sub-account (penentu friksi onboarding).

---

## 1. Kondisi sekarang (yang akan berubah)

- **`backend/internal/paymentgateway`** - simpan kredensial gateway per tenant
  (Midtrans/Xendit), `ServerKey/ClientKey/CallbackSecret` **terenkripsi**
  (`crypto.go`, `PAYMENT_SECRET_KEY`). Provider: `midtrans` | `xendit`.
- **`backend/internal/billing`** - `Checkout` (langganan) & `BookingCheckout`
  (`POST /public/bookings/:id/checkout?mode=dp|settlement&method=`) me-resolve
  gateway tenant lalu bikin transaksi.
- **`backend/internal/platform/midtrans`** - Snap token & callback.
- **Mobile customer** - saat ini **manual only** (transfer + upload bukti);
  auto/Snap belum di-wire (lihat customer-app-mobile-plan.md).

Arah baru: kredensial per-tenant **tidak lagi** jadi sumber; diganti pointer ke
**sub-account id** tenant + routing via akun master.

---

## 2. Model data (perubahan skema)

Tabel `tenants` (atau tabel baru `tenant_payment_accounts`):

| kolom | tipe | arti |
|---|---|---|
| `xendit_account_id` | text | id managed sub-account (`for-user-id`) |
| `xendit_kyc_status` | text | `not_started` \| `pending` \| `live` \| `rejected` |
| `xendit_onboarding_url` | text | link KYC Xendit (sementara, saat pending) |
| `payout_ready` | bool | sub-account siap terima settlement |

- Kredensial BYO lama (`paymentgateway` rows) → **deprecate** setelah migrasi;
  simpan sementara untuk tenant yang belum pindah (dual-mode, lihat §6).
- Langganan tak butuh sub-account (charge di master) - tak ada kolom baru.

---

## 3. Onboarding tenant (managed sub-account)

Flow (di-orchestrate via Xendit API, KYC oleh Xendit):

```
Tenant buka "Aktifkan pembayaran" di app
   → backend POST /v2/accounts (type=MANAGED, business info awal)
   → simpan xendit_account_id, status=pending
   → tenant diarahkan ke onboarding/KYC link Xendit (webview/url_launcher)
   → Xendit webhook `account.updated` → update xendit_kyc_status/payout_ready
   → status live → tenant bisa terima pembayaran booking
```

- Endpoint baru: `POST /admin/payments/onboard` (buat sub-account + link),
  `GET /admin/payments/status` (status KYC untuk UI).
- Webhook baru: `POST /webhooks/xendit/account` (update status).
- UI: layar "Aktifkan pembayaran" (mirip payment setup wizard yang ada), gated
  owner; tampilkan status (belum mulai / pending / live / ditolak).

---

## 4. Charge - booking (customer → tenant)

- Buat invoice/charge pakai **kredensial master** + header **`for-user-id:
  <xendit_account_id tenant>`** (+ `with-fee-rule`/platform fee bila ambil komisi).
- Metode: QRIS (utama), VA, e-wallet, kartu - sesuai yang diaktifkan.
- Ganti `BookingCheckout` agar routing ke sub-account, bukan resolve kredensial
  tenant. `mode=dp|settlement` tetap (DP & pelunasan sudah ada).
- Webhook pembayaran: `POST /webhooks/xendit/payment` → update status booking
  (`pending→confirmed`, dst.) - samakan dgn state machine reservasi yang ada.
- Guard: tolak checkout bila `payout_ready=false` (tenant belum lolos KYC) →
  fallback ke pembayaran manual (yang sudah jalan).

---

## 5. Charge - langganan (tenant → Bookinaja)

- Charge biasa di **akun master** (tanpa `for-user-id`). Reuse modul `billing`
  `Checkout` + paywall/subscription yang sudah ada; arahkan ke Xendit.
- Recurring: pakai Xendit Recurring/Subscription **atau** invoice bulanan +
  reminder (keputusan terpisah). Grace/status langganan sudah ada di app.

---

## 6. Strategi migrasi (dual-mode aman)

1. **Fase 0** - akun master live (langganan jalan lebih dulu; jadi bukti bisnis
   nyata utk approval XenPlatform).
2. **Fase 1** - bangun onboarding sub-account + charge booking via `for-user-id`
   di **sandbox**; app "full jadi" untuk diajukan review Xendit.
3. **Fase 2** - dual-mode: tenant baru pakai XenPlatform; tenant lama tetap BYO
   sampai mereka selesai onboarding sub-account. `BookingCheckout` pilih jalur
   berdasarkan `xendit_account_id` ada/tidak.
4. **Fase 3** - semua tenant pindah → hapus modul BYO `paymentgateway`
   (kredensial per-tenant) + kolom terkait.

---

## 7. Mobile (customer & tenant)

- **Customer**: wire pembayaran online (Snap/redirect) → buka `redirect_url`/QR
  di `PaymentWebViewScreen` (sudah ada) → status via realtime. (Gap #1 di
  customer-app-mobile-plan; kini nyambung ke sub-account.)
- **Tenant (owner)**: layar "Aktifkan pembayaran" (onboarding + status KYC),
  gantikan menu "Payment gateway" BYO lama di Pengaturan lanjutan.

---

## 8. Checklist submit review (app + Xendit)

- **Play Store**: booking = layanan dunia nyata → gateway eksternal boleh (bukan
  Play Billing). Siapkan privacy policy, Data Safety, hapus-akun (sudah ada),
  akun test reviewer; rilis via **closed testing** dulu.
- **Xendit XenPlatform**: legalitas PT/NIB/NPWP, T&C + kebijakan refund (DP &
  pembatalan sudah ada), app/APK + **video flow** masuk→discover→booking→bayar
  (boleh sandbox).

---

## 9. Risiko / item terbuka

- **Konfirmasi Managed settle langsung** - kalau ternyata Xendit merutekan lewat
  master, model "bukan penampung" gugur; harus dinegosiasi/di-desain ulang.
- **Refund/partial refund** via sub-account (penting untuk DP) - pastikan
  didukung & pemetaannya.
- **KYC friksi** - kalau managed KYC berat, siapkan pesan/panduan; tenant yang
  belum lolos jalan di manual dulu.
- **Callback/webhook security** - verifikasi signature Xendit (ganti pola
  `CallbackSecret` BYO lama).
- **Recurring langganan** - pilih mekanik (Xendit recurring vs invoice manual).

## Referensi
- `docs/byo-payment-gateway-plan.md` - arsitektur BYO lama (yang digantikan)
- `docs/customer-app-mobile-plan.md` - gap pembayaran online customer (#1)
- Modul terdampak: `backend/internal/paymentgateway`, `billing`,
  `platform/midtrans`

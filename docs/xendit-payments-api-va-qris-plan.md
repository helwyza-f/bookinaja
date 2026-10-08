# Xendit Payments API — Custom UI untuk VA & QRIS (Rencana)

Status: **DRAFT / belum diimplementasi.** Dieksekusi setelah **xenPlatform di-ACC** (lihat
catatan xenPlatform activation (sub-account per tenant) — sub-account per tenant). Dokumen ini jadi acuan
saat implementasi dimulai.

## 1. Tujuan & ruang lingkup

Mengganti pembayaran **Xendit Invoice (hosted page)** dengan **UI bayar sepenuhnya milik
kita** (in-app/web), memakai **Xendit Payments API (Payment Requests)**, **hanya** untuk:

- **Virtual Account / Transfer bank** (VA)
- **QRIS (dynamic)**

**Di luar lingkup (sengaja):** kartu kredit/debit (butuh PCI/tokenization), e-wallet
(GoPay/OVO/DANA/ShopeePay). Karena hanya VA + QRIS → **tidak ada data kartu yang menyentuh
server/UI kita → nol beban PCI.**

Non-tujuan: mengubah langganan platform (tetap boleh pakai Invoice), mengubah metode
offline (cash/EDC) dan manual transfer berbukti.

## 2. Kondisi sekarang (baseline)

- Satu fungsi `createXenditInvoice` (`backend/internal/billing/service.go` ~880) →
  `POST https://api.xendit.co/v2/invoices` → balik `invoice_url` → UI redirect
  (mobile: `payment_webview_screen.dart`).
- `CreateTenantCharge` (`billing/service.go` ~861) menagih pakai **secret key tenant**
  (BYO) dari `paymentgateway` repo — anti-PJP: dana ke akun tenant, bukan platform.
- Webhook: `POST /api/webhooks/xendit` dan `/api/webhooks/xendit/:tenantId`
  (`backend/internal/platform/midtrans/handler.go`) → `HandleXenditNotification`
  memetakan **callback invoice** (`external_id` → booking/sales/subscription) →
  pipeline settle yang sudah ada.
- Attempt pembayaran tersimpan di `booking_payment_attempts` (booking) & padanan `sales`.
- Realtime status: push → `RealtimeBus` bridge + poll fallback (lihat
  catatan realtime WS vs push).

**Kesimpulan:** sudah ada fondasi (per-tenant key, webhook→settle, attempt store,
realtime). Yang baru = **cara create charge (Payment Requests, bukan Invoice)** + **UI
render VA/QR sendiri** + **mapping webhook baru**.

## 3. API Xendit yang dipakai

Pakai **Payment Requests API** (`POST /payment_requests`) sebagai satu surface untuk
kedua metode. Auth: Basic auth `secret:` (secret key tenant). Idempotency-key per attempt.

### 3.1 VA / Transfer
```
POST /payment_requests
{
  "reference_id": "<external_id kita>",
  "type": "PAY",
  "currency": "IDR",
  "request_amount": <amount>,
  "payment_method": {
    "type": "VIRTUAL_ACCOUNT",
    "reusability": "ONE_TIME_USE",
    "virtual_account": {
      "channel_code": "BCA|BNI|BRI|MANDIRI|PERMATA|...",
      "channel_properties": { "customer_name": "<nama>", "expires_at": "<ISO>" }
    }
  }
}
```
Respons → `payment_method.virtual_account.channel_properties`: **nomor VA** + `expires_at`.
Status awal `PENDING` / `REQUIRES_ACTION`.

### 3.2 QRIS (dynamic)
```
POST /payment_requests
{
  "reference_id": "<external_id kita>",
  "type": "PAY",
  "currency": "IDR",
  "request_amount": <amount>,
  "payment_method": {
    "type": "QR_CODE",
    "reusability": "ONE_TIME_USE",
    "qr_code": { "channel_code": "QRIS", "channel_properties": { "expires_at": "<ISO>" } }
  }
}
```
Respons → `payment_method.qr_code.channel_properties.qr_string` → **render QR di UI**.

> Catatan: endpoint/nama field final mengikuti versi API Xendit saat implementasi
> (Payment Requests v3). Verifikasi di dashboard tenant bahwa VA & QRIS **aktif**.

## 4. Webhook / callback

Perluas `HandleXenditNotification` agar selain `invoice.paid` juga mengenali event
Payment Requests / payment:
- Event `payment.succeeded` (atau `payment_method`/`payment_request` status `SUCCEEDED`)
  → ambil `reference_id` → cari attempt → tandai **verified/paid** → settle
  booking/sales (reuse jalur settle saat ini).
- Event expired/failed → tandai attempt `expired`/`failed` → UI boleh retry (buat attempt baru).
- Verifikasi keaslian: header `x-callback-token` (sudah ada pola `VerifyTenantXenditToken`).

Idempotent: webhook bisa datang >1x → pakai status attempt sebagai guard.

## 5. Perubahan skema data

Tambah kolom pada `booking_payment_attempts` (dan padanan `sales` attempt) — via migrasi baru:
- `provider` (xendit), `provider_request_id` (payment_request id Xendit)
- `va_bank` / `va_number` (untuk VA)
- `qr_string` (untuk QRIS; jangan simpan sebagai gambar, render di klien)
- `expires_at`
- `status` sudah ada (pending → verified/expired/failed)

Reuse sebanyak mungkin kolom existing; hanya tambah yang belum ada. Jaga kompat baris lama.

## 6. Perubahan backend (ringkas)

1. `billing/service.go` — fungsi `createXenditPaymentRequest(ctx, secret, method, amount, refID, expiry, custName)` → balik `{requestID, vaNumber/vaBank | qrString, expiresAt}`.
2. Handler charge baru untuk booking & sales: buat attempt `pending` + simpan detail provider, balik ke klien (bukan redirect URL).
3. `HandleXenditNotification` — tambah cabang payment_requests → settle.
4. Readiness check: metode VA/QRIS hanya ditawarkan bila credential tenant `Usable()` & metode enabled.
5. Expiry sweeper (opsional) atau andalkan webhook expired.

Uji: `go build ./...` + `go test ./internal/billing/... ./internal/reservation/... ./internal/sales/...`.

## 7. Perubahan UI (mobile + web)

Ganti redirect `invoice_url` untuk VA/QRIS dengan **layar bayar in-app**:

- **Pilih metode** → VA (pilih bank) atau QRIS.
- **VA**: tampilkan **nomor VA + bank + instruksi + tombol salin** + **countdown** `expires_at`.
- **QRIS**: **render `qr_string` jadi QR** (paket `qr_flutter` di mobile) + countdown + simpan/bagikan.
- **Status otomatis**: subscribe push→RealtimeBus + **poll fallback**; saat webhook settle,
  UI loncat ke **Lunas** (reuse pola realtime yang ada).
- **Expired/failed** → tombol "Buat ulang pembayaran" (attempt baru).

Reuse komponen: `booking_detail` sudah merender detail rekening & `qr_image_url`;
`payment_webview_screen` dipakai hanya untuk metode yang masih hosted (kartu/langganan).

Web tenant/customer: mirror layar yang sama (webapp revamp).

## 8. Per-tenant & PJP

- Menagih tetap pakai **key tenant** (BYO) → anti-PJP. Selaras arah xenPlatform sub-account:
  saat xenPlatform ACC, tiap tenant punya sub-account → VA/QRIS di-provision di situ.
- Sebelum menawarkan VA/QRIS: cek credential + metode aktif; kalau belum, fallback ke
  metode manual/offline existing.

## 9. Fasing

- **Fase 0 (sekarang):** dokumen ini. Tunggu xenPlatform ACC.
- **Fase 1:** backend Payment Requests (VA + QRIS) + webhook + skema + readiness. Flag mati default.
- **Fase 2:** UI bayar in-app mobile (VA + QRIS) + realtime status.
- **Fase 3:** UI web (tenant admin + customer), lalu nyalakan untuk tenant terpilih.
- **Fase 4:** Invoice hosted tetap sebagai fallback; evaluasi matikan untuk VA/QRIS.

## 10. Risiko & keputusan terbuka

- Versi Payment Requests API & nama field final → kunci saat implementasi.
- Rekonsiliasi ledger VA/QRIS (lihat catatan QRIS reconciliation) — pastikan
  dynamic QRIS Xendit tak bentrok dgn jalur QRIS statis/platform-verify.
- Batas kedaluwarsa & retry UX.
- Apakah langganan platform ikut pindah ke Payment Requests? **Default: tidak** (tetap Invoice).

---
Dokumen rencana; implementasi menyusul setelah xenPlatform di-ACC.

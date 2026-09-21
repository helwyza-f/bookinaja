# Rencana Implementasi QRIS Statis Bookinaja & Rekonsiliasi Platform

Status: **siap dikerjakan**  
Prioritas: **tinggi**  
Ruang lingkup: QRIS statis Bookinaja sebagai fallback, verifikasi manual oleh platform admin, ledger kewajiban tenant, payout, audit trail, dan notifikasi Fonnte.  
Di luar ruang lingkup fase ini: integrasi QRIS dinamis InterActive, polling status invoice, dan refund otomatis.

## 1. Latar Belakang

Bookinaja saat ini mendukung metode pembayaran manual milik tenant, termasuk QRIS statis outlet. Dana QRIS outlet masuk langsung ke rekening tenant sehingga bukti pembayaran dapat diverifikasi oleh admin tenant.

Sebagian tenant belum memiliki QRIS outlet. Untuk tenant tersebut, Bookinaja menawarkan QRIS statis milik Bookinaja sebagai fallback. Dana dari QRIS ini masuk ke merchant Bookinaja, sehingga:

- tenant tidak boleh memverifikasi pembayaran sendiri;
- tim platform Bookinaja harus memverifikasi bukti pembayaran;
- dana yang sudah diverifikasi menjadi kewajiban Bookinaja kepada tenant;
- proses penerusan dana ke tenant harus tercatat dan dapat diaudit;
- pengajuan baru harus mengirim notifikasi ke grup operasional Bookinaja melalui Fonnte.

Fitur ini adalah pengganti sementara QRIS dinamis yang masih di-hold karena biaya dan kebutuhan integrasi API.

## 2. Keputusan Produk

### 2.1 Jenis kepemilikan metode pembayaran

| Metode | Dana diterima | Verifikator | Settlement |
| --- | --- | --- | --- |
| QRIS statis outlet | Tenant | Admin tenant | Tidak melalui Bookinaja |
| Transfer/e-wallet tenant | Tenant | Admin tenant | Tidak melalui Bookinaja |
| QRIS statis Bookinaja | Bookinaja | Platform admin | Dibayarkan ke tenant |
| QRIS dinamis | Provider/merchant terkait | Otomatis | Fase berikutnya |

### 2.2 Aturan utama

1. Tenant memilih QRIS outlet jika tersedia.
2. Tenant dapat mengaktifkan QRIS Bookinaja jika tidak memiliki QRIS outlet.
3. QRIS Bookinaja harus memiliki identitas provider yang berbeda dari QRIS tenant.
4. Payment attempt QRIS Bookinaja hanya dapat diproses oleh akun `platform_admin`.
5. Endpoint verifikasi tenant harus menolak attempt yang dimiliki platform.
6. Pembayaran customer dan payout tenant adalah dua status berbeda.
7. Semua aksi verifikasi, penolakan, koreksi, dan payout harus memiliki audit trail.
8. QRIS dinamis tidak diaktifkan dalam fase ini, tetapi model provider tidak boleh menghambat integrasi tersebut nanti.

### 2.3 Keputusan bisnis fase 0

Keputusan berikut berlaku untuk pilot dan menjadi dasar implementasi:

- verifikasi dilakukan setiap hari pukul **08.00–22.00 WIB**;
- SLA verifikasi pada jam operasional maksimal **15 menit**;
- pengajuan di luar jam operasional mulai diproses pukul 08.00 WIB;
- platform fee Bookinaja sebesar **Rp0 selama pilot**;
- MDR InterActive untuk transaksi reguler sebesar **0,7%** mengurangi saldo payable tenant;
- biaya settlement InterActive sebesar **Rp3.000** per settlement ke BCA/Mandiri/BNI/BRI, atau **Rp5.900** ke bank lain, ditanggung Bookinaja selama pilot;
- tarif provider disimpan sebagai konfigurasi/versioned snapshot agar perubahan tarif tidak mengubah transaksi lama;
- pembayaran yang sudah diverifikasi menambah **saldo payable Bookinaja milik tenant**;
- dana tidak otomatis dibayarkan per transaksi; tenant melihat saldo dan mengajukan penarikan;
- penarikan diproses maksimal **H+1 hari kerja** setelah request valid;
- tenant wajib mengisi rekening payout hanya ketika mengaktifkan QRIS statis Bookinaja atau, kelak, QRIS dinamis Bookinaja;
- tenant yang hanya memakai QRIS/rekening outlet sendiri tidak diwajibkan mengisi rekening payout Bookinaja;
- payout dilakukan manual pada fase pilot dan wajib memiliki referensi serta bukti transfer;
- data rekening yang dipakai adalah snapshot saat withdrawal dibuat agar perubahan rekening berikutnya tidak mengubah request lama.
- tenant wajib menyetujui Terms & Conditions QRIS Bookinaja sebelum aktivasi;
- persetujuan disimpan secara versioned dan harus diulang jika ada perubahan material pada biaya, settlement, tanggung jawab, atau pemrosesan dana.

## 3. Kondisi Sistem Saat Ini

- Payment attempt booking berada di `booking_payment_attempts`.
- Payment attempt order berada di `sales_order_payment_attempts`.
- Semua pembayaran manual saat ini berstatus `awaiting_verification` dan diverifikasi oleh tenant.
- Konfigurasi metode pembayaran berada di `tenant_payment_methods`.
- Ledger tenant sudah tersedia melalui `tenant_ledger_entries`.
- Platform admin sudah memiliki aplikasi terpisah di `admin/` dan API `/platform/*`.
- Fonnte backend sudah membaca `FONNTE_TOKEN` dan juga menerima alias `FONNTE_API_KEY`.
- Server produksi mempunyai `/home/helwiza/scripts/notify.sh` yang mengirim ke grup Bookinaja dan digunakan oleh trap kegagalan `pg_dump`.
- Target grup pada server saat ini masih hardcoded di script; nilainya tidak boleh disalin ke repository.

## 4. Target Alur Pengguna

### 4.1 Aktivasi oleh tenant

1. Tenant membuka pengaturan metode pembayaran.
2. Tenant memilih salah satu:
   - QRIS outlet;
   - QRIS Bookinaja.
3. Untuk QRIS outlet, tenant mengunggah QR sendiri.
4. Untuk QRIS Bookinaja, UI menampilkan QR yang dikelola platform dan penjelasan bahwa:
   - dana diterima Bookinaja;
   - pembayaran diverifikasi tim Bookinaja;
   - saldo tenant dihitung setelah potongan MDR provider;
   - settlement diteruskan ke tenant melalui penarikan saldo setelah rekonsiliasi.
5. Tenant melengkapi rekening payout.
6. Tenant membuka dan menyetujui Terms & Conditions QRIS Bookinaja versi aktif.
7. Backend hanya mengaktifkan metode jika rekening dan consent valid.

### 4.2 Pembayaran customer

1. Customer memilih QRIS Bookinaja.
2. Customer melihat QR statis Bookinaja, nominal wajib, dan kode referensi.
3. Customer membayar dan mengunggah bukti.
4. Backend membuat attempt dengan:
   - `verification_owner = platform`;
   - `provider = bookinaja_qris_static`;
   - `status = awaiting_platform_verification`;
   - `settlement_status = not_ready`.
5. Backend mengirim notifikasi Fonnte ke grup operasional.
6. Customer dan tenant melihat bahwa pembayaran sedang diperiksa Bookinaja.

### 4.3 Verifikasi platform

1. Platform admin membuka menu **Rekonsiliasi QRIS**.
2. Admin memeriksa tenant, customer, booking/order, nominal, waktu, referensi, catatan, dan bukti.
3. Admin memilih:
   - **Verifikasi**;
   - **Tolak**;
   - **Perlu pemeriksaan**.
4. Jika diverifikasi:
   - attempt menjadi `verified`;
   - booking/order menerima pembayaran;
   - ledger kredit tenant dibuat secara idempoten;
   - nominal masuk ke saldo payable tenant;
   - settlement transaksi menjadi `available`;
   - customer dan tenant menerima notifikasi.
5. Jika ditolak:
   - attempt menjadi `rejected`;
   - status pembayaran booking/order dipulihkan dengan aman;
   - alasan wajib diisi;
   - customer dan tenant menerima notifikasi.

### 4.4 Saldo payable dan penarikan tenant

1. Tenant membuka halaman saldo Bookinaja.
2. Sistem menampilkan:
   - saldo tersedia;
   - saldo yang sedang ditarik;
   - total sudah dibayarkan;
   - riwayat transaksi QRIS Bookinaja;
   - riwayat penarikan.
3. Tenant mengajukan penarikan dengan nominal maksimal saldo tersedia.
4. Sistem memindahkan nominal secara atomik dari saldo tersedia ke saldo ditahan untuk penarikan sehingga tidak dapat ditarik dua kali.
5. Request menyimpan snapshot nama bank, nama pemilik rekening, dan nomor rekening.
6. Platform admin memeriksa request penarikan.
7. Admin meneruskan dana ke tenant di luar sistem dan mencatat:
   - tanggal payout;
   - nominal;
   - rekening tujuan;
   - referensi transfer;
   - bukti payout;
   - catatan.
8. Sistem membuat ledger debit/payout dan mengubah withdrawal menjadi `paid_out`.
9. Jika request ditolak atau dibatalkan sebelum payout, nominal yang ditahan dikembalikan ke saldo tersedia.
10. Operasi harus idempoten agar klik ulang tidak menduplikasi payout.

Aktivasi metode QRIS Bookinaja harus meminta data rekening payout jika belum lengkap. Rekening tidak diwajibkan pada onboarding umum dan tidak menjadi syarat penggunaan metode pembayaran milik tenant sendiri.

## 5. Desain Data

### 5.1 Metadata metode pembayaran

Gunakan kolom `tenant_payment_methods.metadata` yang sudah ada untuk konfigurasi tampilan, tetapi field otorisasi penting harus dinormalisasi atau divalidasi server-side.

Contoh metadata:

```json
{
  "manual_kind": "qris",
  "fund_owner": "platform",
  "verification_owner": "platform",
  "managed_asset": true
}
```

Metode standar:

```text
code              = bookinaja_qris_static
display_name      = QRIS Bookinaja
category          = manual
verification_type = manual
channel           = online
provider          = bookinaja_qris_static
```

Tenant tidak boleh mengubah `provider`, `fund_owner`, atau `verification_owner` melalui payload bebas. Backend harus melakukan allowlist dan normalisasi.

### 5.2 Kolom payment attempt

Tambahkan pada kedua tabel payment attempt:

```text
verification_owner VARCHAR(16) NOT NULL DEFAULT 'tenant'
settlement_status  VARCHAR(32) NOT NULL DEFAULT 'not_applicable'
platform_verified_by VARCHAR(128)
platform_verified_at TIMESTAMPTZ
```

Nilai `verification_owner`:

```text
tenant
platform
provider
```

Nilai `settlement_status`:

```text
not_applicable
not_ready
available
held_for_withdrawal
paid_out
held
cancelled
```

### 5.3 Tabel rekonsiliasi platform

Buat tabel `platform_payment_reconciliations` sebagai sumber data operasional lintas booking/order:

```text
id UUID PRIMARY KEY
tenant_id UUID NOT NULL
source_type VARCHAR(32) NOT NULL       -- booking | sales_order
source_id UUID NOT NULL
payment_attempt_id UUID NOT NULL
provider VARCHAR(64) NOT NULL
reference_code VARCHAR(128) NOT NULL
amount BIGINT NOT NULL
gross_amount BIGINT NOT NULL
provider_fee BIGINT NOT NULL DEFAULT 0
provider_fee_rate_bps INT NOT NULL DEFAULT 0
platform_fee BIGINT NOT NULL DEFAULT 0
net_amount BIGINT NOT NULL
currency VARCHAR(8) NOT NULL DEFAULT 'IDR'
status VARCHAR(32) NOT NULL
settlement_status VARCHAR(32) NOT NULL
proof_url TEXT NOT NULL DEFAULT ''
payer_note TEXT NOT NULL DEFAULT ''
review_note TEXT NOT NULL DEFAULT ''
reviewed_by VARCHAR(128) NOT NULL DEFAULT ''
reviewed_at TIMESTAMPTZ
payout_amount BIGINT NOT NULL DEFAULT 0
payout_reference VARCHAR(128) NOT NULL DEFAULT ''
payout_proof_url TEXT NOT NULL DEFAULT ''
payout_note TEXT NOT NULL DEFAULT ''
paid_out_by VARCHAR(128) NOT NULL DEFAULT ''
paid_out_at TIMESTAMPTZ
created_at TIMESTAMPTZ NOT NULL
updated_at TIMESTAMPTZ NOT NULL
```

Constraint/index wajib:

- unique `(source_type, payment_attempt_id)`;
- index `(status, created_at DESC)`;
- index `(settlement_status, reviewed_at DESC)`;
- index `(tenant_id, created_at DESC)`;
- amount harus lebih besar dari nol;
- `gross_amount = provider_fee + platform_fee + net_amount`;
- rate dan nominal fee disimpan sebagai snapshot pada saat verifikasi;
- status dan settlement status dibatasi dengan check constraint.

### 5.4 Tabel withdrawal saldo tenant

Buat tabel `tenant_balance_withdrawals` atau perluas pola withdrawal yang sudah ada tanpa mencampurnya dengan referral withdrawal:

```text
id UUID PRIMARY KEY
tenant_id UUID NOT NULL
amount BIGINT NOT NULL
status VARCHAR(32) NOT NULL             -- pending | processing | paid_out | rejected | cancelled
bank_name VARCHAR(128) NOT NULL
account_name VARCHAR(128) NOT NULL
account_number VARCHAR(128) NOT NULL
tenant_note TEXT NOT NULL DEFAULT ''
admin_note TEXT NOT NULL DEFAULT ''
payout_reference VARCHAR(128) NOT NULL DEFAULT ''
payout_proof_url TEXT NOT NULL DEFAULT ''
requested_by UUID
reviewed_by VARCHAR(128) NOT NULL DEFAULT ''
requested_at TIMESTAMPTZ NOT NULL
reviewed_at TIMESTAMPTZ
paid_out_at TIMESTAMPTZ
created_at TIMESTAMPTZ NOT NULL
updated_at TIMESTAMPTZ NOT NULL
```

Constraint/index wajib:

- amount lebih besar dari nol;
- index `(tenant_id, created_at DESC)`;
- index `(status, requested_at ASC)`;
- request tidak boleh melebihi saldo tersedia;
- perubahan status dilakukan dengan row lock;
- snapshot rekening tidak boleh berubah setelah request dibuat.

### 5.5 Persetujuan Terms & Conditions

Buat sumber versi syarat dan bukti persetujuan tenant. Dokumen legal dapat disimpan sebagai konten/version registry, sedangkan acceptance harus tersimpan di database.

```text
qris_service_terms
  id UUID PRIMARY KEY
  version VARCHAR(32) UNIQUE NOT NULL
  title VARCHAR(255) NOT NULL
  content_url TEXT NOT NULL
  content_hash VARCHAR(128) NOT NULL
  is_active BOOLEAN NOT NULL DEFAULT false
  effective_at TIMESTAMPTZ NOT NULL
  created_at TIMESTAMPTZ NOT NULL

tenant_qris_service_consents
  id UUID PRIMARY KEY
  tenant_id UUID NOT NULL
  terms_id UUID NOT NULL
  accepted_by UUID NOT NULL
  accepted_at TIMESTAMPTZ NOT NULL
  ip_address VARCHAR(64) NOT NULL DEFAULT ''
  user_agent TEXT NOT NULL DEFAULT ''
  acceptance_text TEXT NOT NULL
  revoked_at TIMESTAMPTZ
  UNIQUE (tenant_id, terms_id)
```

Aturan:

- hanya owner tenant atau role yang secara eksplisit diberi otoritas legal yang boleh menyetujui;
- checkbox tidak boleh dalam keadaan tercentang secara default;
- tautan dokumen lengkap harus tersedia sebelum persetujuan;
- backend memeriksa consent versi aktif pada aktivasi metode;
- versi lama tidak diubah; perubahan syarat menerbitkan versi baru;
- perubahan material membuat metode `consent_required` sampai tenant menyetujui versi terbaru;
- simpan hash konten untuk membuktikan dokumen yang disetujui;
- pencabutan layanan tidak menghapus histori consent maupun kewajiban saldo yang sudah terbentuk.

### 5.6 Ledger

Saat verifikasi berhasil, buat entry:

```text
source_type       = booking_payment | sales_order_payment
source_id         = booking/order id
source_ref        = reference_code
payment_type      = bookinaja_qris_static
direction         = credit
gross_amount      = amount
platform_fee      = 0 pada fase awal, kecuali kebijakan berubah
provider_fee      = pembulatan MDR 0,7% sesuai aturan provider
net_amount        = gross_amount - provider_fee - platform_fee
status            = settled
dedupe_key        = qris-static-credit:<attempt-id>
```

Saat withdrawal dibuat, saldo tetap berasal dari ledger tetapi nominal di-reserve secara atomik melalui withdrawal berstatus aktif. `available_balance` dihitung sebagai saldo ledger dikurangi total withdrawal `pending|processing`.

Saat payout withdrawal:

```text
source_type       = payout
source_id         = withdrawal id
source_ref        = payout_reference
payment_type      = bank_transfer
direction         = debit
gross_amount      = payout_amount
net_amount        = payout_amount
status            = settled
dedupe_key        = qris-static-payout:<withdrawal-id>
```

Saldo tenant harus dihitung dari ledger, bukan disimpan sebagai angka yang diubah tanpa jejak.

MDR dihitung server-side menggunakan basis point (`70 bps`) dan fungsi pembulatan tunggal yang diuji. Nilai rate, provider fee, platform fee, dan net amount harus disimpan sebagai snapshot transaksi. Biaya settlement provider harian tidak mengurangi saldo tenant selama pilot dan dicatat sebagai biaya operasional Bookinaja.

## 6. State Machine

### 6.1 Verifikasi pembayaran

```text
awaiting_platform_verification
  -> verified
  -> rejected
  -> needs_review

needs_review
  -> verified
  -> rejected
```

Status terminal `verified` dan `rejected` tidak boleh diproses ulang, kecuali melalui prosedur koreksi terpisah yang membuat adjustment ledger dan audit event.

### 6.2 Settlement dan withdrawal

```text
not_ready
  -> available          setelah pembayaran verified

available
  -> held_for_withdrawal

held_for_withdrawal
  -> paid_out
  -> available          jika withdrawal ditolak/dibatalkan

withdrawal pending
  -> processing
  -> rejected
  -> cancelled

withdrawal processing
  -> paid_out
  -> rejected
  -> cancelled
```

## 7. API Backend

Semua endpoint di bawah prefix `/platform` dan hanya untuk `platform_admin`.

```text
GET   /platform/payment-reconciliations
GET   /platform/payment-reconciliations/:id
POST  /platform/payment-reconciliations/:id/verify
POST  /platform/payment-reconciliations/:id/reject
POST  /platform/payment-reconciliations/:id/needs-review
POST  /platform/payment-reconciliations/:id/hold
GET   /platform/payment-reconciliations/export
GET   /platform/balance-withdrawals
GET   /platform/balance-withdrawals/:id
POST  /platform/balance-withdrawals/:id/process
POST  /platform/balance-withdrawals/:id/reject
POST  /platform/balance-withdrawals/:id/payout
```

Filter list:

```text
status
settlement_status
tenant_id
source_type
reference
date_from
date_to
page
page_size
```

Semua mutation menggunakan transaksi database dan row lock (`SELECT ... FOR UPDATE`) untuk mencegah double verify/double payout.

Endpoint tenant:

```text
GET  /admin/bookinaja-balance
GET  /admin/bookinaja-balance/transactions
GET  /admin/bookinaja-balance/withdrawals
POST /admin/bookinaja-balance/withdrawals
POST /admin/bookinaja-balance/withdrawals/:id/cancel
GET  /admin/bookinaja-payout-account
PUT  /admin/bookinaja-payout-account
GET  /admin/bookinaja-qris/terms
POST /admin/bookinaja-qris/terms/accept
```

`POST withdrawals` wajib menghitung ulang saldo di dalam transaksi database. Nominal dari client tidak boleh dipercaya sebagai saldo yang tersedia.

Aktivasi `bookinaja_qris_static` wajib gagal dengan status/copy `consent_required` jika tenant belum menyetujui versi Terms & Conditions aktif.

### 7.1 Proteksi endpoint tenant

Endpoint tenant berikut harus menolak attempt dengan `verification_owner = platform`:

```text
POST /bookings/payment-attempts/:attempt_id/verify
POST /bookings/payment-attempts/:attempt_id/reject
POST /sales-orders/payment-attempts/:attempt_id/verify
POST /sales-orders/payment-attempts/:attempt_id/reject
```

Response yang disarankan:

```json
{
  "error": "pembayaran ini diverifikasi oleh tim Bookinaja"
}
```

## 8. Platform Admin UI

Tambahkan menu **Rekonsiliasi QRIS** di kelompok Keuangan.

### 8.1 Daftar rekonsiliasi

Kolom:

- status;
- tanggal pengajuan;
- kode referensi;
- tenant;
- customer;
- sumber (booking/order);
- nominal;
- bukti;
- status payout;
- waktu tunggu.

Fitur:

- badge jumlah pending;
- filter dan pencarian;
- preview gambar bukti;
- salin referensi dan nominal;
- indikator duplikasi nominal/waktu sebagai peringatan, bukan auto-reject;
- pagination server-side;
- refresh setelah mutation.

### 8.2 Detail dan tindakan

Detail menampilkan:

- informasi tenant dan customer;
- rincian booking/order;
- payment attempt;
- bukti customer;
- catatan customer;
- timeline audit;
- ledger terkait;
- data payout.

Tambahkan antrean **Penarikan Saldo Tenant** di kelompok Keuangan agar payout diproses berdasarkan withdrawal request, bukan per payment reconciliation.

Aturan UX:

- alasan penolakan wajib;
- konfirmasi sebelum verify/payout;
- tombol dinonaktifkan selama request;
- response konflik ditampilkan jelas jika item sudah diproses admin lain;
- tidak mengandalkan optimistik update untuk tindakan finansial.

## 9. Tenant dan Customer UI

### 9.1 Tenant

- Tambahkan kartu QRIS Bookinaja di pengaturan metode bayar.
- Tenant hanya bisa mengaktifkan/nonaktifkan; gambar QR dan identitas provider dikelola platform.
- Saat tenant mengaktifkan QRIS Bookinaja, minta dan validasi rekening payout jika belum lengkap.
- Tampilkan ringkasan biaya: MDR provider 0,7%, platform fee Rp0 selama pilot, dan saldo yang diterima adalah nominal bersih setelah MDR.
- Tampilkan Terms & Conditions lengkap dan checkbox persetujuan eksplisit sebelum tombol aktivasi tersedia.
- Tampilkan versi dan tanggal berlaku syarat yang sedang disetujui.
- Jangan meminta rekening payout pada tenant yang tidak memakai metode pembayaran milik Bookinaja.
- Jelaskan mekanisme verifikasi, saldo payable, penarikan, dan SLA H+1 hari kerja.
- Attempt milik platform tampil read-only.
- Tambahkan halaman **Saldo Bookinaja** berisi saldo tersedia, saldo dalam proses penarikan, riwayat transaksi, dan riwayat penarikan.
- Tenant dapat mengajukan penarikan dan membatalkan request yang masih `pending`.

### 9.2 Customer

- Label: **QRIS Bookinaja — verifikasi manual**.
- Tampilkan nominal secara dominan.
- Tampilkan kode referensi yang dapat disalin.
- Wajib upload bukti.
- Setelah submit, tampilkan status **Sedang diverifikasi Bookinaja**.
- Jangan menjanjikan verifikasi instan.

Karena QRIS bersifat statis dan beberapa pembayaran dapat memiliki nominal sama, kode referensi dan bukti tetap wajib. Kode referensi bukan bagian dari payload QRIS dan tidak dapat membuktikan pembayaran secara otomatis.

## 10. Notifikasi Fonnte

### 10.1 Konfigurasi

Gunakan konfigurasi produksi yang sudah terbukti pada notifikasi kegagalan backup:

```env
FONNTE_TOKEN=
FONNTE_PAYMENT_RECONCILIATION_TARGET=
```

Ketentuan:

- `FONNTE_TOKEN` adalah nama environment variable yang saat ini dipakai di server.
- `FONNTE_API_KEY` tetap didukung sebagai alias oleh kode lama, tetapi tidak perlu membuat secret baru.
- `FONNTE_PAYMENT_RECONCILIATION_TARGET` diisi dengan target grup yang saat ini dipakai `/home/helwiza/scripts/notify.sh`.
- Nilai token dan ID grup tidak disimpan di Git, log, response API, atau dokumen.
- Script backup server juga sebaiknya bertahap memakai target dari `.env` agar tidak ada konfigurasi grup yang hardcoded.

### 10.2 Pemicu

Kirim notifikasi ketika:

- pengajuan QRIS Bookinaja baru dibuat;
- item `needs_review` belum diproses melewati SLA;
- withdrawal/payout menunggu melewati SLA H+1 hari kerja;
- proses notifikasi gagal berulang kali (masuk log aplikasi, tidak menggagalkan transaksi customer).

Notifikasi awal:

```text
🟡 QRIS BOOKINAJA PERLU DIVERIFIKASI

Tenant: {tenant_name}
Customer: {customer_name}
Nominal: {formatted_amount}
Referensi: {reference_code}
Sumber: {booking_or_order_code}
Waktu: {submitted_at_wib}

Buka: {admin_reconciliation_url}
```

Jangan memasukkan token, data kartu, atau informasi sensitif lain ke pesan.

### 10.3 Ketahanan pengiriman

- Pengiriman dilakukan setelah transaksi database berhasil commit.
- Kegagalan Fonnte tidak membatalkan payment attempt.
- Simpan status pengiriman/notifikasi atau gunakan outbox agar dapat di-retry.
- Deduplication key notifikasi: `qris-reconciliation-submitted:<attempt-id>`.
- Timeout mengikuti client Fonnte yang sudah ada.

## 11. Security dan Audit

- Otorisasi harus diperiksa server-side.
- Tenant tidak boleh mengubah kepemilikan provider melalui request payload.
- Verify/reject/withdrawal/payout harus mencatat aktor tenant atau platform admin yang relevan.
- Row lock dan dedupe key wajib pada transaksi finansial.
- URL bukti harus divalidasi berasal dari storage yang diizinkan.
- Nominal dari client tidak dipercaya; backend menghitung dari booking/order.
- Jangan mencatat token Fonnte atau credential merchant dalam log.
- Audit event minimum:
  - reconciliation.created;
  - reconciliation.needs_review;
  - reconciliation.verified;
  - reconciliation.rejected;
  - reconciliation.payout_held;
  - reconciliation.paid_out.
  - balance.withdrawal_requested;
  - balance.withdrawal_cancelled;
  - balance.withdrawal_rejected;
  - balance.withdrawal_paid_out.

## 12. Observability dan Operasional

Metric minimum:

- jumlah awaiting verification;
- usia item tertua;
- rata-rata waktu verifikasi;
- total saldo payable tenant;
- total saldo yang ditahan untuk withdrawal;
- jumlah withdrawal pending;
- usia payout tertua;
- jumlah notifikasi Fonnte gagal;
- jumlah attempt ditolak;
- jumlah konflik/double-submit yang dicegah.

SLA pilot yang telah diputuskan:

- verifikasi setiap hari pukul 08.00–22.00 WIB: maksimal 15 menit;
- pengajuan di luar jam operasional diproses mulai pukul 08.00 WIB;
- pengingat pertama: 10 menit;
- eskalasi: 30 menit;
- withdrawal valid: payout maksimal H+1 hari kerja;
- platform fee: Rp0 selama pilot.

## 13. Testing

### 13.1 Backend

- submit booking dengan QRIS tenant tetap menghasilkan owner `tenant`;
- submit booking dengan QRIS Bookinaja menghasilkan owner `platform`;
- alur yang sama untuk sales order;
- tenant tidak dapat verify/reject attempt platform;
- platform dapat verify/reject attempt platform;
- verify mengubah booking/order tepat satu kali;
- verify membuat ledger kredit tepat satu kali;
- payout membuat ledger debit tepat satu kali;
- concurrent verify hanya satu yang berhasil;
- concurrent payout hanya satu yang berhasil;
- rekening payout hanya wajib saat metode pembayaran Bookinaja diaktifkan;
- withdrawal tidak dapat melebihi saldo tersedia;
- dua withdrawal bersamaan tidak dapat memakai saldo yang sama;
- rejection/cancellation mengembalikan saldo reserved;
- perubahan rekening tenant tidak mengubah snapshot withdrawal lama;
- gross, MDR, platform fee, dan net amount terhitung serta tersimpan konsisten;
- perubahan tarif provider tidak mengubah snapshot transaksi lama;
- aktivasi ditolak tanpa consent versi aktif;
- consent menyimpan versi, hash, aktor, waktu, IP, dan user agent;
- versi Terms & Conditions baru mewajibkan persetujuan ulang;
- kegagalan Fonnte tidak melakukan rollback pembayaran;
- retry notifikasi tidak menghasilkan pesan ganda jika outbox sudah sukses;
- rejection memulihkan status sebelumnya tanpa menimpa perubahan status booking yang terjadi bersamaan.

### 13.2 Frontend/admin

- filter dan pagination;
- empty/loading/error state;
- preview bukti;
- alasan reject wajib;
- double click tidak mengirim mutation ganda;
- conflict response menampilkan status terbaru;
- tenant melihat attempt platform sebagai read-only;
- customer melihat copy status yang benar.

### 13.3 UAT

1. Buat tenant uji tanpa QRIS outlet.
2. Aktifkan QRIS Bookinaja.
3. Buat booking dan order dengan nominal berbeda.
4. Submit bukti pembayaran.
5. Pastikan grup menerima notifikasi Fonnte.
6. Verify satu transaksi dan reject satu transaksi.
7. Pastikan status customer, tenant, ledger, dan platform konsisten.
8. Pastikan saldo tersedia tenant bertambah.
9. Buat withdrawal dan pastikan saldo berpindah ke reserved.
10. Tandai payout dan cocokkan saldo ledger.
11. Ulangi verify/payout untuk memastikan idempotensi.

Gunakan transaksi nominal kecil dan label data uji yang jelas. Jangan menjalankan pembayaran QRIS produksi tanpa persetujuan eksplisit karena saldo benar-benar berpindah.

## 14. Tahapan Implementasi

### Fase 0 — Keputusan bisnis

- [x] Tetapkan payout maksimal H+1 hari kerja setelah withdrawal valid.
- [x] Tetapkan platform fee Rp0 selama pilot.
- [x] Tetapkan MDR InterActive 0,7% mengurangi saldo payable tenant.
- [x] Tetapkan biaya settlement InterActive Rp3.000/Rp5.900 ditanggung Bookinaja selama pilot.
- [x] Tetapkan saldo payable dan penarikan atas permintaan tenant, bukan payout otomatis per transaksi.
- [x] Tetapkan rekening payout wajib hanya saat tenant mengaktifkan QRIS statis/dinamis Bookinaja.
- [x] Tetapkan rekening payout sebagai snapshot pada setiap withdrawal.
- [x] Tetapkan jam operasional verifikasi 08.00–22.00 WIB setiap hari dengan SLA 15 menit.
- [x] Tetapkan persetujuan Terms & Conditions versioned sebagai syarat penggunaan QRIS Bookinaja.

### Fase 1 — Fondasi backend

- [x] Tambahkan migration reconciliation dan field ownership/status. (`000106_bookinaja_qris_reconciliation`)
- [x] Tambahkan provider `bookinaja_qris_static`. (seed migration + default method di reservation/billing/tenant)
- [x] Normalisasi konfigurasi metode pembayaran tenant. (allowlist+normalisasi di `tenant.UpdatePaymentMethods`)
- [x] Buat reconciliation otomatis saat customer submit. (`CreatePlatformReconciliation` booking+order)
- [x] Blokir verifikasi platform-owned attempt dari endpoint tenant. (guard `verification_owner=platform` di billing+sales verify)
- [x] Tambahkan repository/service/API platform. (`/platform/payment-reconciliations*`, `/platform/balance-withdrawals*`, `/platform/qris-service-terms`)
- [x] Implementasikan ledger credit dan payout debit idempoten. (dedupe `bookinaja-qris-credit:`/`bookinaja-qris-payout:` + advisory lock)
- [x] Implementasikan saldo available/reserved dan withdrawal request idempoten. (available = ledger − reserved, dihitung ulang di dalam tx)
- [x] Implementasikan snapshot gross/provider fee/platform fee/net amount. (`qrisfee.Calculate` 70 bps, disimpan saat submit)
- [x] Implementasikan registry Terms & Conditions dan audit consent tenant. (`qris_service_terms` + `tenant_qris_service_consents`, gate aktivasi)
- [x] Tambahkan audit event. (`qris_financial_audit_events`: reconciliation.created/verified/rejected/needs_review, balance.withdrawal_requested/cancelled/rejected/paid_out, payout_account.updated)
- [x] Tambahkan unit/integration test. (`qrisfee`, `platformadmin/qris_reconciliation_test`, `tenant/qris_finance_test`)

### Fase 2 — Notifikasi Fonnte

- [~] Tambahkan `FONNTE_PAYMENT_RECONCILIATION_TARGET` ke secret deployment. (kode membaca env; nilai perlu ditambahkan ke secret `BE_ENV` di GitHub — CI menulis `backend/.env` dari secret ini)
- [x] Gunakan `FONNTE_TOKEN` yang sudah ada. (`fonnte.resolveAPIKey` sudah pakai FONNTE_TOKEN/alias FONNTE_API_KEY)
- [x] Tambahkan sender/outbox untuk pengajuan rekonsiliasi. (`internal/platform/qrisnotify`: tabel `qris_notification_outbox` migration `000107`, dedupe `qris-reconciliation-submitted:<attempt-id>`, retry backoff, dispatch tiap 2 menit + trigger post-commit)
- [x] Tambahkan link langsung ke detail admin. (`PLATFORM_ADMIN_URL` + `/keuangan/rekonsiliasi-qris/<recon-id>`)
- [ ] Uji pengiriman ke grup operasional. (perlu env terpasang di server; pesan dienqueue saat customer submit QRIS Bookinaja)
- [ ] Hilangkan target grup hardcoded dari script backup setelah env terpasang. (perubahan di `/home/helwiza/scripts/notify.sh` pada server prod — lakukan setelah `FONNTE_PAYMENT_RECONCILIATION_TARGET` aktif)

### Fase 3 — Platform admin

- [x] Tambahkan menu Rekonsiliasi QRIS. (grup Keuangan + `/balance-withdrawals`; `admin/src/components/app-sidebar.tsx`)
- [x] Buat list, filter, pagination, dan badge pending. (`admin/src/app/(app)/reconciliation/page.tsx`; filter status + search client-side + indikator nominal duplikat)
- [x] Buat detail bukti dan timeline. (`reconciliation-detail-sheet.tsx`: preview bukti, rincian fee/net, riwayat peninjauan; timeline audit event penuh belum diekspos backend — pakai reviewed_by/at)
- [x] Buat aksi verify/reject/needs-review. (konfirmasi verify, alasan reject wajib, conflict 409 ditampilkan, tombol disabled saat request)
- [~] Buat workflow payout/hold. (payout ada di antrean withdrawal; endpoint `hold` reconciliation belum ada di router backend — belum di-UI-kan)
- [x] Buat antrean withdrawal tenant dan workflow process/reject/payout. (`balance-withdrawals/page.tsx` + `withdrawal-detail-sheet.tsx`; payout wajib referensi + snapshot rekening read-only)
- [~] Tambahkan export CSV. (export client-side dari baris halaman aktif; endpoint server `/payment-reconciliations/export` di plan belum diimplementasi backend)

### Fase 4 — Tenant dan customer

- [x] Tambahkan opsi QRIS Bookinaja di payment settings tenant. (web: halaman `settings/qris-bookinaja` + kartu read-only di `payment-methods`; tile di hub Pembayaran)
- [x] Minta rekening payout hanya saat metode Bookinaja diaktifkan. (form rekening payout di halaman QRIS Bookinaja jadi syarat aktivasi; gate backend `HasPayoutAccount`)
- [x] Tambahkan Terms & Conditions serta consent eksplisit pada aktivasi. (tampil versi+tanggal, checkbox eksplisit, `/admin/bookinaja-qris/terms/accept`; gate aktivasi)
- [x] Jadikan QR Bookinaja platform-managed. (QR & merchant disimpan di `platform_feature_settings` key `qris_bookinaja`, diatur dari admin platform → Pengaturan (upload/URL + nama merchant, endpoint `/platform/qris-settings` + `/platform/upload`); diinjeksi server ke loader booking+order via `qrissettings.Get`; env `BOOKINAJA_QRIS_IMAGE_URL` hanya fallback; tenant tak bisa unggah/hapus)
- [x] Tampilkan copy verifikasi oleh Bookinaja. (customer: "Sedang diverifikasi Bookinaja"; tenant admin & POS hub: aksi verify/reject read-only untuk `bookinaja_qris_static`)
- [x] Wajibkan bukti customer. (metode manual non-cash wajib bukti — berlaku untuk QRIS Bookinaja; copy "tidak instan" + kode referensi dapat disalin)
- [x] Tampilkan status rekonsiliasi secara read-only di tenant. (kartu pending & attempt list menampilkan status tanpa tombol verifikasi)
- [x] Tambahkan halaman saldo payable dan pengajuan penarikan tenant. (web: `settings/saldo-bookinaja` — saldo tersedia/reserved/paid-out, ajukan+batalkan penarikan)
- [x] Sinkronkan web dan mobile. (mobile Flutter: layar QRIS Bookinaja — payout+T&C+aktivasi+saldo+penarikan; kartu read-only di Metode Pembayaran; panel bayar customer "verifikasi manual"; gate verify/reject read-only di booking_detail & kasir_order_detail)

### Fase 5 — QA dan rollout

- [ ] Jalankan test backend, lint/build web, lint/build admin, dan Flutter analyze/test.
- [ ] UAT pada tenant internal.
- [ ] Uji dua transaksi bernominal sama untuk memastikan operator tidak salah cocok.
- [ ] Verifikasi notifikasi dan retry Fonnte.
- [ ] Rollout ke satu tenant pilot.
- [ ] Pantau metric dan audit selama minimal satu siklus payout.
- [ ] Rollout bertahap ke tenant lain.

## 15. Kriteria Selesai

Fitur dinyatakan selesai jika:

1. tenant dapat memilih QRIS Bookinaja tanpa dapat mengganti aset QR platform;
2. customer dapat membayar dan mengunggah bukti dari web maupun mobile;
3. payment attempt masuk ke antrean platform, bukan antrean verifikasi tenant;
4. grup Bookinaja menerima notifikasi Fonnte;
5. platform admin dapat verify/reject dengan audit trail;
6. verifikasi mengubah status booking/order dan ledger secara atomik;
7. tenant tidak dapat memverifikasi attempt platform melalui UI maupun API;
8. tenant dapat melihat saldo payable dan riwayatnya;
9. tenant dapat mengajukan penarikan tanpa dapat memakai saldo yang sama dua kali;
10. rekening payout hanya diminta untuk penggunaan metode pembayaran Bookinaja;
11. tenant tidak dapat mengaktifkan layanan tanpa menyetujui Terms & Conditions versi aktif;
12. saldo tenant memperhitungkan MDR provider 0,7% dan platform fee Rp0 secara transparan;
13. platform admin dapat memproses withdrawal dan mencatat payout tanpa risiko duplikasi;
14. saldo kewajiban tenant dapat direkonsiliasi dari ledger;
15. seluruh test kritis dan UAT lulus.

## 16. Persiapan QRIS Dinamis Berikutnya

Dokumentasi InterActive yang sudah tersedia akan digunakan pada fase terpisah. Abstraksi provider sebaiknya menyiapkan operasi:

```text
CreateInvoice
CheckPaymentStatus
ExpireInvoice
```

Data provider yang perlu ditampung kemudian:

```text
qris_content
qris_invoice_id
qris_nmid
qris_request_date
expires_at
provider_status
provider_response
```

Ketentuan API InterActive yang harus dipatuhi saat fase dinamis dimulai:

- QR expired 30 menit;
- pengecekan status tidak boleh dilakukan terlalu sering;
- check manual menggunakan timeout/retry terbatas atau cron satu menit maksimal 30 kali;
- credential tidak boleh dikirim ke client;
- endpoint provider dipanggil oleh backend;
- pembayaran API bersifat live/production dan harus diuji dengan kontrol nominal yang ketat.

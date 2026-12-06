# WhatsApp Templates - Panduan (Fase 1)

Status: aktif · Tanggal: 2026-09-24 · Lihat juga `whatsapp-crm-leads-spec.md`

## Kenapa template
Di luar **24 jam customer service window** (pelanggan tak membalas dalam 24 jam),
WhatsApp **melarang** kirim teks bebas. Wajib pakai **message template** yang
sudah di-approve Meta. Template juga dipakai untuk **memulai** percakapan
(mis. notif booking) tanpa menunggu pelanggan chat duluan.

Kategori: **Utility** (transaksional: konfirmasi, reminder, status) murah &
cepat approve; **Marketing** (promo) lebih mahal & ketat; **Authentication** (OTP).

## Prasyarat: set WABA ID di env
Backend butuh WABA ID untuk melisting template. Tambahkan ke BE env:
```
WHATSAPP_WABA_ID=<ID WABA-mu>
```
Cari di **WhatsApp Manager → Account tools → WhatsApp accounts** (ID akun), atau
Business Settings → WhatsApp accounts. Setelah diisi & redeploy, akun ter-seed
ulang otomatis dan tombol **Template** di admin inbox bisa memuat daftar.

## Membuat template di Meta
WhatsApp Manager → **Message templates → Create template**.

### Template #1 - sapaan/follow-up lead (Utility, tanpa parameter)
- **Name:** `sapaan_bookinaja`
- **Category:** Utility · **Language:** Indonesian (id)
- **Body:**
  > Halo! Terima kasih sudah menghubungi Bookinaja. Tim kami akan segera
  > membantu kebutuhan booking & kasir POS Anda. Ada yang bisa kami bantu?

### Template #2 - konfirmasi (Utility, berparameter) - untuk notif nanti
- **Name:** `konfirmasi_booking`
- **Category:** Utility · **Language:** id
- **Body:**
  > Halo {{1}}, booking Anda di {{2}} untuk {{3}} pada {{4}} sudah kami terima.
  > Terima kasih telah menggunakan Bookinaja.
- **Sample values** (wajib diisi saat submit): {{1}}=Budi, {{2}}=Studio A,
  {{3}}=Lapangan 1, {{4}}=25 Sep 19:00

Submit → review Meta (Utility biasanya menit s/d beberapa jam).

## Cara pakai di admin
admin.bookinaja.com → **WhatsApp Inbox** → buka percakapan → tombol **Template**
(ikon dokumen di samping Kirim) → pilih template approved → isi parameter
({{1}}…) bila ada → **Kirim**. Berlaku juga saat window tertutup.

## Endpoint terkait (sudah ada)
- `GET  /api/v1/platform/wa/templates` - daftar template approved
- `POST /api/v1/platform/wa/threads/:contactId/reply` dengan
  `{ "kind":"template", "template":"<name>", "lang":"id", "params":["…"] }`

## Langkah berikutnya (belum diimplement)
Auto-kirim `konfirmasi_booking` saat booking dibuat/dikonfirmasi - hook di alur
reservation memanggil `whatsapp.Service.SendTemplate`. Nanti reuse untuk order &
reminder. Ini pintu masuk ke notifikasi transaksional otomatis.

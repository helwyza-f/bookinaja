# WhatsApp CRM & Leads — Spec (Fase 1 Model A, siap Model B)

Status: **draft / belum diimplement**
Tanggal: 2026-09-24
Owner: platform (Bookinaja)

## 0. Ringkasan & keputusan arsitektur

Satu WABA milik Bookinaja (verified + approved + payment terpasang) dipakai untuk
**CRM leads + WA inbox** milik tim Bookinaja. UI-nya di **admin.bookinaja.com**
(bukan subdomain baru, bukan dashboard tenant — audiensnya tim platform).

Keputusan kunci: **engine WA di backend dibangun multi-tenant & metered sejak
Fase 1**, walau sekarang cuma ada satu `whatsapp_account` (milik platform). Naik
ke **Model B** (tiap merchant punya WABA sendiri lewat Bookinaja, ditagih ulang)
nanti = tambah baris `whatsapp_accounts` ber-`owner_type='tenant'` + lapisan
billing, **tanpa rombak skema atau routing**.

| | Model A (Fase 1, SEKARANG) | Model B (nanti) |
|---|---|---|
| WABA | 1× milik Bookinaja | 1× per merchant |
| Bayar Meta | Bookinaja (nomor sendiri) | Bookinaja rebill ke merchant |
| Audiens UI | Tim platform (admin) | + Merchant (dashboard tenant) |
| Butuh Tech Provider? | ❌ Tidak | ✅ Ya |
| Perubahan skema | — | tambah row owner_type=tenant + billing |

Referensi keputusan: memori `customer-crm-module`, `publish-gate-landing-data`
(pola config platform di admin), `bluegreen-deploy` (alasan hindari subdomain).

## 1. Non-goals Fase 1
- Bukan Tech Provider / Embedded Signup (itu Model B).
- Belum ada billing/rebill pesan (kolom metering disiapkan, belum ditagih).
- Belum ada inbox di dashboard tenant (itu Model B).
- Belum ada notifikasi booking/order otomatis multi-tenant (menyusul, reuse engine).

## 2. Skema data (migrasi mulai `000116`)

Owner di-key generik `owner_type` + `owner_id` supaya satu skema melayani
platform sekarang & tenant nanti.

### 000116_whatsapp_accounts
```sql
CREATE TABLE IF NOT EXISTS whatsapp_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_type VARCHAR(16) NOT NULL DEFAULT 'platform'
        CHECK (owner_type IN ('platform','tenant')),
    owner_id UUID,                       -- NULL untuk platform, tenant_id untuk Model B
    waba_id VARCHAR(64) NOT NULL,        -- WhatsApp Business Account ID
    phone_number_id VARCHAR(64) NOT NULL,-- dipakai routing webhook (unik)
    display_phone VARCHAR(32) NOT NULL DEFAULT '',
    display_name VARCHAR(128) NOT NULL DEFAULT '',
    access_token TEXT NOT NULL DEFAULT '',      -- token permanen (system user); enkripsi at-rest
    app_secret TEXT NOT NULL DEFAULT '',        -- opsional per-akun; fallback ke ENV
    verify_token VARCHAR(128) NOT NULL DEFAULT '',
    status VARCHAR(24) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active','disabled','error')),
    quality_rating VARCHAR(16) NOT NULL DEFAULT '',  -- GREEN/YELLOW/RED (Model B monitoring)
    -- billing (disiapkan Model B; Fase 1 diisi 0/tak ditagih)
    billing_mode VARCHAR(16) NOT NULL DEFAULT 'self'
        CHECK (billing_mode IN ('self','rebill')),   -- self=nomor sendiri, rebill=Model B
    markup_bps INT NOT NULL DEFAULT 0 CHECK (markup_bps >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (phone_number_id)
);
CREATE INDEX IF NOT EXISTS idx_wa_accounts_owner ON whatsapp_accounts(owner_type, owner_id);
```

### 000117_whatsapp_contacts
```sql
CREATE TABLE IF NOT EXISTS whatsapp_contacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES whatsapp_accounts(id) ON DELETE CASCADE,
    wa_phone VARCHAR(32) NOT NULL,       -- E.164 tanpa '+'
    profile_name VARCHAR(128) NOT NULL DEFAULT '',
    last_inbound_at TIMESTAMPTZ,         -- basis 24h service window
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (account_id, wa_phone)
);
```

### 000118_whatsapp_messages
```sql
CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES whatsapp_accounts(id) ON DELETE CASCADE,
    contact_id UUID NOT NULL REFERENCES whatsapp_contacts(id) ON DELETE CASCADE,
    direction VARCHAR(8) NOT NULL CHECK (direction IN ('in','out')),
    wa_message_id VARCHAR(128) NOT NULL DEFAULT '',   -- id dari Meta (idempotency)
    msg_type VARCHAR(24) NOT NULL DEFAULT 'text',     -- text/image/template/...
    body TEXT NOT NULL DEFAULT '',
    template_name VARCHAR(128) NOT NULL DEFAULT '',
    category VARCHAR(16) NOT NULL DEFAULT '',          -- utility/marketing/auth/service
    status VARCHAR(16) NOT NULL DEFAULT ''             -- sent/delivered/read/failed
        CHECK (status IN ('','queued','sent','delivered','read','failed')),
    error TEXT NOT NULL DEFAULT '',
    -- metering (Model B): dihitung sejak Fase 1, ditagih nanti
    billable BOOLEAN NOT NULL DEFAULT false,
    cost_micros BIGINT NOT NULL DEFAULT 0,             -- biaya Meta (0 di Fase 1)
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (account_id, wa_message_id)                 -- idempotent terhadap retry Meta
);
CREATE INDEX IF NOT EXISTS idx_wa_msgs_contact ON whatsapp_messages(contact_id, created_at DESC);
```

### 000119_leads
```sql
CREATE TABLE IF NOT EXISTS leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id UUID REFERENCES whatsapp_contacts(id) ON DELETE SET NULL,
    name VARCHAR(160) NOT NULL DEFAULT '',
    phone VARCHAR(32) NOT NULL DEFAULT '',
    source VARCHAR(32) NOT NULL DEFAULT 'whatsapp'
        CHECK (source IN ('whatsapp','landing','referral','manual','other')),
    stage VARCHAR(24) NOT NULL DEFAULT 'new'
        CHECK (stage IN ('new','contacted','demo','trial','won','lost')),
    owner_admin VARCHAR(128) NOT NULL DEFAULT '',   -- PIC sales
    converted_tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL, -- saat 'won'
    note TEXT NOT NULL DEFAULT '',
    last_activity_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_leads_stage ON leads(stage, last_activity_at DESC);
```

## 3. Backend — package `whatsapp` (perluas yang sudah ada)

Sekarang: `Verify` + `Receive` + `logInbound` (env-based, single). Ubah jadi
account-aware tapi tetap kompatibel.

- **Repository** (`whatsapp/repository.go`): CRUD accounts/contacts/messages;
  `AccountByPhoneNumberID(id)` untuk routing.
- **Service** (`whatsapp/service.go`):
  - `HandleInbound(payload)`: resolve `phone_number_id` → account → upsert contact
    (set `last_inbound_at`) → simpan message `direction=in` (idempotent via
    `wa_message_id`) → auto-create/attach `lead` bila kontak baru.
  - `HandleStatus(payload)`: update `whatsapp_messages.status`.
  - `SendText(accountID, toPhone, body)`: hanya boleh bila dalam 24h window
    (`last_inbound_at`), else tolak/anjurkan template. POST ke
    `https://graph.facebook.com/v21.0/{phone_number_id}/messages`.
  - `SendTemplate(accountID, toPhone, template, vars)`: kirim template approved
    (untuk keluar window). Set `category` sesuai template.
- **Handler**: `Receive` → `service.HandleInbound/HandleStatus` (bukan cuma log).
  `app_secret`/`verify_token` per-account bila ada, fallback ENV (kompat Fase 1).
- **Kredensial**: token/app_secret **dienkripsi at-rest** (pola kredensial yang
  sudah dipakai di project; jangan plaintext). Set lewat admin Settings.

### Idempotency & keamanan
- Dedup pakai `UNIQUE(account_id, wa_message_id)` — Meta retry aman.
- Ack 200 cepat, proses async bila perlu (Meta retry agresif).
- Validasi `X-Hub-Signature-256` tetap wajib.

## 4. API (admin, protected — platform admin only)

```
GET    /api/admin/wa/accounts                 daftar akun WA
POST   /api/admin/wa/accounts                 daftar/simpan kredensial WABA
GET    /api/admin/wa/threads                  daftar percakapan (kontak+last msg)
GET    /api/admin/wa/threads/:contactId       riwayat pesan 1 kontak
POST   /api/admin/wa/threads/:contactId/reply kirim balasan (text/template)
GET    /api/admin/leads                        list + filter stage
POST   /api/admin/leads                        buat manual
PATCH  /api/admin/leads/:id                    ubah stage/owner/note
POST   /api/admin/leads/:id/convert            tandai won + link tenant
```
Reuse gate/auth admin yang sudah ada (identity store `accounts`, memori
`auth-dual-identity-stores`).

## 5. Frontend admin.bookinaja.com

Tambah di `admin/src/app/(app)`:
- **`wa-inbox/`** — daftar thread + panel chat (kirim balasan, badge 24h window;
  di luar window paksa pilih template).
- **`leads/`** — papan pipeline (kolom stage: new→contacted→demo→trial→won/lost),
  drag/ubah stage, PIC, catatan, tombol "Convert → tenant".
- Nyambung dengan menu existing `lifecycle`/`broadcast`/`customers`.

## 6. Konfigurasi Meta (checklist ops, sekali)
1. **Publish app** di developers.facebook.com (status `Unpublished` → published).
   **JANGAN** "Become a Tech Provider" (itu Model B).
2. Buat **System User** → generate **permanent access token** (bukan token 24 jam).
3. Catat `waba_id` + `phone_number_id` (WhatsApp > API Setup).
4. Set webhook `https://<host>/api/webhooks/whatsapp`, subscribe field `messages`.
5. Buat minimal 1 **template Utility** (mis. balasan sapaan) + submit approve.
6. Isi kredensial di admin Settings.

## 7. Jalan naik ke Model B (yang sudah disiapkan spec ini)
- Skema `whatsapp_accounts.owner_type='tenant'` + `owner_id=tenant_id` → tinggal isi.
- `billing_mode='rebill'` + `markup_bps` + `whatsapp_messages.cost_micros`/`billable`
  → agregasi jadi tagihan bulanan per tenant (nyambung ke billing existing).
- UI inbox di dashboard tenant (`frontend/[tenant]/admin`) reuse API yang sama,
  discope per `owner_id`.
- Baru saat itu: **Become a Tech Provider** + Embedded Signup + App Review.

## 8. Urutan implement Fase 1
1. Migrasi 000116–000119.
2. Repository + service (inbound simpan ke DB, ganti `logInbound`).
3. `SendText`/`SendTemplate` (outbound Graph API) + status webhook.
4. API admin + gate.
5. UI wa-inbox + leads di admin.
6. Ops Meta (publish app, token, webhook, template).

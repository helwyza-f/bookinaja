-- Bookinaja Pay Fase 2: data penerima dana tenant (persetujuan S&K, identitas
-- pemilik, rekening pencairan) + status verifikasi platform. Tabel terpisah
-- (bukan kolom tenants) agar tak kena gotcha SELECT * tenants.
CREATE TABLE IF NOT EXISTS tenant_bpay_accounts (
    tenant_id            uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    status               varchar(16) NOT NULL DEFAULT 'draft'
                         CHECK (status IN ('draft','submitted','verified','rejected','suspended')),
    owner_name           varchar(120) NOT NULL DEFAULT '',
    owner_nik_enc        bytea,                 -- NIK terenkripsi (AES-GCM, PAYMENT_SECRET_KEY)
    owner_nik_last4      varchar(4)   NOT NULL DEFAULT '',
    owner_phone          varchar(32)  NOT NULL DEFAULT '',
    business_name        varchar(160) NOT NULL DEFAULT '',
    business_nib         varchar(32)  NOT NULL DEFAULT '',
    business_address     text         NOT NULL DEFAULT '',
    bank_name            varchar(64)  NOT NULL DEFAULT '',
    bank_account_number  varchar(40)  NOT NULL DEFAULT '',
    bank_account_name    varchar(120) NOT NULL DEFAULT '',
    terms_version        varchar(32)  NOT NULL DEFAULT '',
    terms_accepted_at    timestamptz,
    terms_accepted_by    uuid,
    submitted_at         timestamptz,
    verified_at          timestamptz,
    verified_by          varchar(120) NOT NULL DEFAULT '',
    rejection_reason     text         NOT NULL DEFAULT '',
    created_at           timestamptz  NOT NULL DEFAULT NOW(),
    updated_at           timestamptz  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tenant_bpay_accounts_status ON tenant_bpay_accounts (status, submitted_at);
CREATE INDEX IF NOT EXISTS idx_tenant_ledger_bpay ON tenant_ledger_entries (tenant_id, source_type, created_at DESC)
    WHERE source_type LIKE 'bpay_%';

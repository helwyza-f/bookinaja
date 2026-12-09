-- Referral v2: hadiah = perpanjangan langganan dua arah (tanpa pencairan tunai).
-- Lihat docs/referral-v2-plan.md.

-- Kode lama (SLUGxxxx) tetap diterima sebagai alias; kode baru dibuat dari nama bisnis.
CREATE TABLE IF NOT EXISTS referral_code_aliases (
    code TEXT PRIMARY KEY,               -- huruf besar, tanpa spasi
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    reason TEXT NOT NULL DEFAULT 'legacy', -- legacy | owner_change
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_referral_code_aliases_tenant ON referral_code_aliases(tenant_id);

INSERT INTO referral_code_aliases (code, tenant_id, reason)
SELECT UPPER(TRIM(referral_code)), id, 'legacy'
FROM tenants
WHERE COALESCE(TRIM(referral_code), '') <> ''
ON CONFLICT (code) DO NOTHING;

-- Kosongkan: kode v2 (dari nama bisnis) dibuat otomatis saat pertama dibutuhkan.
UPDATE tenants SET referral_code = '' WHERE COALESCE(referral_code, '') <> '';

-- Atribusi: siapa mengajak siapa, lewat jalur apa.
CREATE TABLE IF NOT EXISTS referral_attributions (
    referred_tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    referrer_tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    source TEXT NOT NULL DEFAULT 'signup',  -- signup | claim | admin
    assigned_by TEXT NULL,                  -- user id admin platform (source=admin)
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_referral_attributions_referrer ON referral_attributions(referrer_tenant_id);

INSERT INTO referral_attributions (referred_tenant_id, referrer_tenant_id, source)
SELECT id, referred_by_tenant_id, 'signup'
FROM tenants
WHERE referred_by_tenant_id IS NOT NULL AND referred_by_tenant_id <> id
ON CONFLICT (referred_tenant_id) DO NOTHING;

-- Satu baris per tenant yang diajak, dibuat saat pembayaran langganan pertama setelah atribusi.
CREATE TABLE IF NOT EXISTS referral_credits (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    referrer_tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    referred_tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
    months INT NOT NULL DEFAULT 1,           -- bonus untuk pengajak
    referred_months INT NOT NULL DEFAULT 1,  -- bonus yang sudah diberikan ke yang diajak
    status TEXT NOT NULL DEFAULT 'pending',  -- applied | pending | capped
    source_order_id TEXT NOT NULL DEFAULT '',
    applied_at TIMESTAMPTZ NULL,
    applied_order_id TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_referral_credits_referrer ON referral_credits(referrer_tenant_id, status, created_at);

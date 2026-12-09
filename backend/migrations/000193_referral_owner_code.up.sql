-- Referral v2: kode undangan milik OWNER (orang), bukan per bisnis. Hadiah tetap
-- masuk ke satu bisnis pilihan owner (reward_tenant_id), dibaca saat teman bayar.
-- Kode per bisnis lama tetap berlaku (tenants.referral_code + referral_code_aliases).
CREATE TABLE IF NOT EXISTS referral_owners (
    account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    code TEXT NOT NULL UNIQUE,                 -- huruf besar A-Z0-9
    reward_tenant_id UUID NULL REFERENCES tenants(id) ON DELETE SET NULL,
    code_changed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- WhatsApp Cloud API: akun WABA. Owner generik (platform sekarang, tenant untuk
-- Model B nanti). Kredensial disimpan terenkripsi at-rest (BYTEA), tak pernah
-- diserialisasi ke JSON.
CREATE TABLE IF NOT EXISTS whatsapp_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_type VARCHAR(16) NOT NULL DEFAULT 'platform'
        CHECK (owner_type IN ('platform','tenant')),
    owner_id UUID,
    waba_id VARCHAR(64) NOT NULL,
    phone_number_id VARCHAR(64) NOT NULL,
    display_phone VARCHAR(32) NOT NULL DEFAULT '',
    display_name VARCHAR(128) NOT NULL DEFAULT '',
    access_token_enc BYTEA,
    app_secret_enc BYTEA,
    verify_token VARCHAR(128) NOT NULL DEFAULT '',
    status VARCHAR(24) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active','disabled','error')),
    quality_rating VARCHAR(16) NOT NULL DEFAULT '',
    billing_mode VARCHAR(16) NOT NULL DEFAULT 'self'
        CHECK (billing_mode IN ('self','rebill')),
    markup_bps INT NOT NULL DEFAULT 0 CHECK (markup_bps >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (phone_number_id)
);
CREATE INDEX IF NOT EXISTS idx_wa_accounts_owner ON whatsapp_accounts(owner_type, owner_id);

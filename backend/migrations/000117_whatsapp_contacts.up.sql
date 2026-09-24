-- Kontak WA per akun. last_inbound_at = basis 24h service window.
CREATE TABLE IF NOT EXISTS whatsapp_contacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES whatsapp_accounts(id) ON DELETE CASCADE,
    wa_phone VARCHAR(32) NOT NULL,
    profile_name VARCHAR(128) NOT NULL DEFAULT '',
    last_inbound_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (account_id, wa_phone)
);

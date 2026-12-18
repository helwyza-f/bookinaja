-- =============================================================================
-- MIGRATION: 000209_wa_calls.up.sql
-- DESCRIPTION: Riwayat panggilan WhatsApp (Cloud API Calling) per kontak.
-- =============================================================================
CREATE TABLE IF NOT EXISTS whatsapp_calls (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id  UUID NOT NULL REFERENCES whatsapp_accounts(id) ON DELETE CASCADE,
    contact_id  UUID NOT NULL REFERENCES whatsapp_contacts(id) ON DELETE CASCADE,
    wa_call_id  VARCHAR(191) NOT NULL UNIQUE,
    direction   VARCHAR(8)   NOT NULL CHECK (direction IN ('in','out')),
    status      VARCHAR(16)  NOT NULL DEFAULT 'ringing',
    started_by  VARCHAR(128) NOT NULL DEFAULT '',
    duration    INTEGER      NOT NULL DEFAULT 0,
    error       TEXT         NOT NULL DEFAULT '',
    started_at  TIMESTAMPTZ,
    ended_at    TIMESTAMPTZ,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wa_calls_contact ON whatsapp_calls (contact_id, created_at DESC);

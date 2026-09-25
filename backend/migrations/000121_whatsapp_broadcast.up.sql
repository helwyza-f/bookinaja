-- WhatsApp Broadcast: kirim template ke banyak kontak (opt-in) dengan worker
-- ber-rate-limit + tracking status per penerima.

-- Opt-out marketing per kontak (hormati permintaan berhenti).
ALTER TABLE whatsapp_contacts
    ADD COLUMN IF NOT EXISTS marketing_opt_out BOOLEAN NOT NULL DEFAULT false;

-- Kampanye broadcast.
CREATE TABLE IF NOT EXISTS whatsapp_broadcasts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES whatsapp_accounts(id) ON DELETE CASCADE,
    name VARCHAR(160) NOT NULL DEFAULT '',
    template_name VARCHAR(128) NOT NULL,
    template_lang VARCHAR(16) NOT NULL DEFAULT 'id',
    category VARCHAR(16) NOT NULL DEFAULT 'marketing',
    params TEXT[] NOT NULL DEFAULT '{}',
    audience JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(16) NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued','running','done','canceled','failed')),
    total INTEGER NOT NULL DEFAULT 0,
    sent INTEGER NOT NULL DEFAULT 0,
    failed INTEGER NOT NULL DEFAULT 0,
    created_by VARCHAR(128) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_wa_broadcasts_status ON whatsapp_broadcasts(status, created_at DESC);

-- Penerima per kampanye (snapshot audiens saat dibuat).
CREATE TABLE IF NOT EXISTS whatsapp_broadcast_recipients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    broadcast_id UUID NOT NULL REFERENCES whatsapp_broadcasts(id) ON DELETE CASCADE,
    contact_id UUID NOT NULL REFERENCES whatsapp_contacts(id) ON DELETE CASCADE,
    wa_phone VARCHAR(32) NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued','sent','failed')),
    wa_message_id VARCHAR(128) NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (broadcast_id, contact_id)
);
-- Index untuk worker mengambil antrian (queued) per kampanye.
CREATE INDEX IF NOT EXISTS idx_wa_bc_recipients_queued
    ON whatsapp_broadcast_recipients(broadcast_id) WHERE status = 'queued';

-- Pesan WA (in/out). UNIQUE(account_id, wa_message_id) = idempotency retry Meta.
-- Kolom metering (billable/cost_micros) disiapkan untuk Model B; Fase 1 = 0.
CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES whatsapp_accounts(id) ON DELETE CASCADE,
    contact_id UUID NOT NULL REFERENCES whatsapp_contacts(id) ON DELETE CASCADE,
    direction VARCHAR(8) NOT NULL CHECK (direction IN ('in','out')),
    wa_message_id VARCHAR(128) NOT NULL DEFAULT '',
    msg_type VARCHAR(24) NOT NULL DEFAULT 'text',
    body TEXT NOT NULL DEFAULT '',
    template_name VARCHAR(128) NOT NULL DEFAULT '',
    category VARCHAR(16) NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL DEFAULT ''
        CHECK (status IN ('','queued','sent','delivered','read','failed')),
    error TEXT NOT NULL DEFAULT '',
    billable BOOLEAN NOT NULL DEFAULT false,
    cost_micros BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_wa_msgs_waid
    ON whatsapp_messages(account_id, wa_message_id)
    WHERE wa_message_id <> '';
CREATE INDEX IF NOT EXISTS idx_wa_msgs_contact ON whatsapp_messages(contact_id, created_at DESC);

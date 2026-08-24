-- Inbox notifikasi in-app. Awalnya untuk customer, tapi recipient_type dibuat
-- generik agar bisa dipakai peran lain di masa depan.
CREATE TABLE IF NOT EXISTS notifications (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_type VARCHAR(16) NOT NULL DEFAULT 'customer', -- customer | account | user
    recipient_id   UUID NOT NULL,
    tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
    type           VARCHAR(48) NOT NULL DEFAULT 'general',   -- booking_paid | booking_cancelled | booking_confirmed | general
    title          TEXT NOT NULL,
    body           TEXT NOT NULL DEFAULT '',
    data           JSONB NOT NULL DEFAULT '{}'::jsonb,       -- mis. {"booking_id": "..."}
    read_at        TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient
    ON notifications (recipient_type, recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread
    ON notifications (recipient_type, recipient_id) WHERE read_at IS NULL;

-- Outbox untuk notifikasi Fonnte rekonsiliasi QRIS Bookinaja.
-- Dipakai agar pengiriman dapat di-retry dan idempoten (dedupe_key unik),
-- serta tetap terpisah dari transaksi pembayaran customer.

CREATE TABLE IF NOT EXISTS qris_notification_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dedupe_key VARCHAR(160) NOT NULL UNIQUE,
    target VARCHAR(64) NOT NULL DEFAULT '',
    message TEXT NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'sent', 'failed')),
    attempts INT NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qris_notification_outbox_due
    ON qris_notification_outbox(status, next_attempt_at)
    WHERE status = 'pending';

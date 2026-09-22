-- Pembayaran langganan manual (QRIS Bookinaja untuk subscription tenant→platform)
-- saat gateway prod belum tersedia. Kolom baru pada billing_orders untuk jalur
-- manual: metode, bukti transfer, dan jejak verifikasi admin platform.
ALTER TABLE billing_orders
    ADD COLUMN IF NOT EXISTS payment_method VARCHAR(20) NOT NULL DEFAULT 'gateway',
    ADD COLUMN IF NOT EXISTS proof_url TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS payer_note TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS reviewed_by VARCHAR(128) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS review_note TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_billing_orders_manual_review
    ON billing_orders(status, created_at DESC)
    WHERE payment_method = 'manual_qris';

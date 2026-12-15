-- Klaim QRIS manual juga utk DP & pelunasan booking. attempt_id kini bisa
-- menunjuk booking_payment_attempts → FK dilepas. prev_state = snapshot
-- booking sebelum klaim (dipulihkan saat klaim ditolak).
ALTER TABLE bpay_qris_claims DROP CONSTRAINT IF EXISTS bpay_qris_claims_attempt_id_fkey;
ALTER TABLE bpay_qris_claims ALTER COLUMN sales_order_id DROP NOT NULL;
ALTER TABLE bpay_qris_claims
    ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'order' CHECK (kind IN ('order', 'booking')),
    ADD COLUMN IF NOT EXISTS booking_id UUID NULL REFERENCES bookings(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS payment_scope TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS prev_state JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS created_by_customer BOOLEAN NOT NULL DEFAULT FALSE;

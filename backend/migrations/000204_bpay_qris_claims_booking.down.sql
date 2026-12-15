DELETE FROM bpay_qris_claims WHERE kind = 'booking';
ALTER TABLE bpay_qris_claims DROP COLUMN IF EXISTS created_by_customer, DROP COLUMN IF EXISTS prev_state,
    DROP COLUMN IF EXISTS payment_scope, DROP COLUMN IF EXISTS booking_id, DROP COLUMN IF EXISTS kind;
ALTER TABLE bpay_qris_claims ALTER COLUMN sales_order_id SET NOT NULL;

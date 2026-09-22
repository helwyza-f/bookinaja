DROP INDEX IF EXISTS idx_billing_orders_manual_review;
ALTER TABLE billing_orders
    DROP COLUMN IF EXISTS payment_method,
    DROP COLUMN IF EXISTS proof_url,
    DROP COLUMN IF EXISTS payer_note,
    DROP COLUMN IF EXISTS reviewed_by,
    DROP COLUMN IF EXISTS review_note,
    DROP COLUMN IF EXISTS reviewed_at;

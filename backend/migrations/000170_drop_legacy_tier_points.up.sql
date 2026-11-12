-- Tier pelanggan (VIP/Gold/…) & poin global lama dipensiunkan; loyalti kini
-- lewat Program Loyalti per tenant. Data lama diarsipkan dulu (bisa dipulihkan).
CREATE TABLE IF NOT EXISTS legacy_customer_tier_points AS
    SELECT id AS customer_id, tier, loyalty_points, NOW() AS archived_at
    FROM customers
    WHERE COALESCE(loyalty_points, 0) <> 0 OR COALESCE(tier, '') NOT IN ('', 'NEW', 'REGULAR');

ALTER TABLE IF EXISTS customer_point_ledger RENAME TO legacy_customer_point_ledger;

ALTER TABLE customers
    DROP COLUMN IF EXISTS tier,
    DROP COLUMN IF EXISTS loyalty_points;

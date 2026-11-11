ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS tier VARCHAR(20) DEFAULT 'REGULAR',
    ADD COLUMN IF NOT EXISTS loyalty_points INTEGER DEFAULT 0;
UPDATE customers c SET tier = l.tier, loyalty_points = l.loyalty_points
    FROM legacy_customer_tier_points l WHERE l.customer_id = c.id;
ALTER TABLE IF EXISTS legacy_customer_point_ledger RENAME TO customer_point_ledger;

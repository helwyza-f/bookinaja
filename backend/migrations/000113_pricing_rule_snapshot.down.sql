ALTER TABLE bookings
    DROP COLUMN IF EXISTS base_subtotal,
    DROP COLUMN IF EXISTS pricing_rule_discount,
    DROP COLUMN IF EXISTS pricing_rule_snapshot;

ALTER TABLE sales_orders
    DROP COLUMN IF EXISTS base_subtotal,
    DROP COLUMN IF EXISTS pricing_rule_discount,
    DROP COLUMN IF EXISTS pricing_rule_snapshot;

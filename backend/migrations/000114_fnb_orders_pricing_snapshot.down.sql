ALTER TABLE fnb_orders
    DROP COLUMN IF EXISTS base_subtotal,
    DROP COLUMN IF EXISTS pricing_rule_discount,
    DROP COLUMN IF EXISTS pricing_rule_snapshot;

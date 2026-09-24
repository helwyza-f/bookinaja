ALTER TABLE sales_orders
    DROP COLUMN IF EXISTS pricing_rule_timezone,
    DROP COLUMN IF EXISTS pricing_rule_config_snapshot;

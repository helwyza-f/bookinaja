DROP INDEX IF EXISTS idx_sales_orders_channel;

ALTER TABLE sales_orders
    DROP COLUMN IF EXISTS channel,
    DROP COLUMN IF EXISTS table_label,
    DROP COLUMN IF EXISTS table_id;

DROP INDEX IF EXISTS idx_tenant_tables_tenant;
DROP TABLE IF EXISTS tenant_tables;

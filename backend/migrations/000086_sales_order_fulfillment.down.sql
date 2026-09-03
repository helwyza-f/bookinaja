DROP INDEX IF EXISTS idx_sales_orders_fulfillment;
ALTER TABLE sales_orders DROP COLUMN IF EXISTS fulfillment_status;

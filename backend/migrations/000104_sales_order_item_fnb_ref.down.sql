DROP INDEX IF EXISTS idx_sales_order_items_fnb_item;
ALTER TABLE sales_order_items DROP COLUMN IF EXISTS fnb_item_id;

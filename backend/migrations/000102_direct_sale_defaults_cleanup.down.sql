-- Kembalikan default lama (perilaku pra-000102).
ALTER TABLE sales_orders ALTER COLUMN order_kind SET DEFAULT 'direct_sale';
ALTER TABLE sales_order_items ALTER COLUMN item_type SET DEFAULT 'direct_sale';

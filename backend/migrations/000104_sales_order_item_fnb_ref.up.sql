-- Tautkan baris order menu ke katalog agar stok bisa dipotong presisi (inventory
-- Fase 1). Order kasir 'menu' selama ini hanya menyimpan item_name; kolom ini
-- menyimpan referensi fnb_items untuk hook potong/kembali stok.
ALTER TABLE sales_order_items
    ADD COLUMN IF NOT EXISTS fnb_item_id uuid REFERENCES fnb_items(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_sales_order_items_fnb_item
    ON sales_order_items (fnb_item_id) WHERE fnb_item_id IS NOT NULL;

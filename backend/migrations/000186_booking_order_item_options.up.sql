-- Opsi menu (Gelas/Cup, Panas/Dingin) utk F&B yg dipesan di sesi booking:
-- snapshot pilihan disimpan seperti sales_order_items.metadata.options.
-- Kolom nullable, tak ada SELECT * ke order_items → aman utk swap blue-green.
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS metadata jsonb;

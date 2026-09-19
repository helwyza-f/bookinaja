-- Bersihkan sisa "direct_sale": default kolom lama tak pernah terpakai aplikasi
-- (selalu menulis 'menu'/'fnb'). Verifikasi produksi 2026-09-19: 0 baris
-- direct_sale di order_kind & item_type. Samakan default ke nilai yang benar-
-- benar dipakai agar tak ada baris baru "direct_sale" bila kolom diomit.
-- Resource operating_mode sudah dikunci 'timed' sejak migrasi 000097.
ALTER TABLE sales_orders ALTER COLUMN order_kind SET DEFAULT 'menu';
ALTER TABLE sales_order_items ALTER COLUMN item_type SET DEFAULT 'fnb';

-- Urutan tampil paket/add-on per resource, diatur manual oleh owner.
-- 0 = belum diatur: fallback urutan lama (harga) lalu nama.
ALTER TABLE resource_items ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0;

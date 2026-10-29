-- menu_public: kontrol apakah section menu/produk (F&B) tampil di halaman publik
-- (landing slug.bookinaja.com + profil customer). Terpisah dari is_published
-- (tayang-tidaknya seluruh halaman) & fnb_published (terima self-order online).
-- Default true → perilaku lama (menu tampil bila ada item) tetap.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS menu_public boolean NOT NULL DEFAULT true;

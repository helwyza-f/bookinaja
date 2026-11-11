-- Sambungan ke profil Google Bisnis (opsional). Bila terisi, halaman publik
-- memakai place_id untuk peta/"Buka di Maps" + tombol "Beri ulasan".
ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS google_place_id      TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS google_place_name    TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS google_place_address TEXT NOT NULL DEFAULT '';

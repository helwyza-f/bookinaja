-- Urutan tampil resource (diatur tenant). 0 = default; urutan kedua tetap
-- nama/created_at seperti sebelumnya.
ALTER TABLE resources ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

-- Kecamatan tenant untuk kartu Jelajah (scan lokasi sampai tingkat kecamatan).
-- TEXT NOT NULL DEFAULT '' agar aman di-scan ke field string (mode aman sqlx),
-- selaras dgn province/city (migrasi 000094).
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS district TEXT NOT NULL DEFAULT '';

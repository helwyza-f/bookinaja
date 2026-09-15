-- Informasi Usaha: wilayah terstruktur (Provinsi/Kota) + lama beroperasi.
-- Provinsi/Kota dipakai direktori/discovery & analitik; business_age murni
-- segmentasi (opsional). Semua TEXT NOT NULL DEFAULT '' agar aman di-scan ke
-- field string pada pembacaan profil `SELECT *` (mode aman sqlx).
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS province     TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS city         TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS business_age TEXT NOT NULL DEFAULT '';

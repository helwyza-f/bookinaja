-- Kontak & Lokasi lebih lengkap (Fase A robustness):
--   phone          : telepon terpisah dari WhatsApp
--   business_email : email kontak publik (≠ email akun owner)
--   location_note  : catatan/patokan lokasi (mis. "sebelah masjid")
-- Semua TEXT NOT NULL DEFAULT '' agar aman di-scan ke field string pada
-- pembacaan profil `SELECT *` (mode aman sqlx).
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS phone          TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS business_email TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS location_note  TEXT NOT NULL DEFAULT '';

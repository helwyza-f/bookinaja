-- Koordinat lokasi bisnis untuk map picker (ala Gojek) di landing tenant.
-- Sumber kebenaran lokasi = latitude/longitude; map_iframe_url lama tetap ada
-- untuk kompatibilitas, tapi embed peta landing kini diturunkan dari koordinat.
ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS latitude  DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;

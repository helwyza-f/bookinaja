ALTER TABLE tenants
    DROP COLUMN IF EXISTS google_place_id,
    DROP COLUMN IF EXISTS google_place_name,
    DROP COLUMN IF EXISTS google_place_address;

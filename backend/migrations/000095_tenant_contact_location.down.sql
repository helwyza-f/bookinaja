ALTER TABLE tenants
  DROP COLUMN IF EXISTS phone,
  DROP COLUMN IF EXISTS business_email,
  DROP COLUMN IF EXISTS location_note;

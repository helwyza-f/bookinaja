DROP INDEX IF EXISTS idx_tenants_fnb_published;
ALTER TABLE tenants DROP COLUMN IF EXISTS fnb_published;

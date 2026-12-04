DROP INDEX IF EXISTS idx_tenants_is_demo;
ALTER TABLE tenants DROP COLUMN IF EXISTS is_demo;

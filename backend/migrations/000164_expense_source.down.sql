DROP INDEX IF EXISTS idx_expenses_tenant_source;
ALTER TABLE expenses DROP COLUMN IF EXISTS source;

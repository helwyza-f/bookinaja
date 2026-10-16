ALTER TABLE pricing_rules DROP CONSTRAINT IF EXISTS pricing_rules_audience_check;
ALTER TABLE pricing_rules DROP COLUMN IF EXISTS audience;
DROP TABLE IF EXISTS tenant_members;

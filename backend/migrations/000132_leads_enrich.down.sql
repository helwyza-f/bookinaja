DROP INDEX IF EXISTS idx_leads_import_batch;
DROP INDEX IF EXISTS idx_leads_worklist;
DROP INDEX IF EXISTS ux_leads_phone_norm;

ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_source_check;
ALTER TABLE leads ADD CONSTRAINT leads_source_check
    CHECK (source IN ('whatsapp', 'landing', 'referral', 'manual', 'other'));
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_priority_check;
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_fit_check;

ALTER TABLE leads
    DROP COLUMN IF EXISTS phone_norm,
    DROP COLUMN IF EXISTS import_batch_id,
    DROP COLUMN IF EXISTS source_url,
    DROP COLUMN IF EXISTS use_case,
    DROP COLUMN IF EXISTS priority,
    DROP COLUMN IF EXISTS fit,
    DROP COLUMN IF EXISTS area,
    DROP COLUMN IF EXISTS city,
    DROP COLUMN IF EXISTS app_mode,
    DROP COLUMN IF EXISTS business_category;

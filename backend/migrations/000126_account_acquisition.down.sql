DROP INDEX IF EXISTS idx_accounts_utm_campaign;
ALTER TABLE accounts
    DROP COLUMN IF EXISTS utm_source,
    DROP COLUMN IF EXISTS utm_medium,
    DROP COLUMN IF EXISTS utm_campaign,
    DROP COLUMN IF EXISTS utm_content,
    DROP COLUMN IF EXISTS utm_term,
    DROP COLUMN IF EXISTS acquisition_referrer,
    DROP COLUMN IF EXISTS acquisition_landing;

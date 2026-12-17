DROP INDEX IF EXISTS idx_leads_province;
ALTER TABLE leads
    DROP COLUMN IF EXISTS website,
    DROP COLUMN IF EXISTS maps_url,
    DROP COLUMN IF EXISTS review_count,
    DROP COLUMN IF EXISTS rating,
    DROP COLUMN IF EXISTS province;

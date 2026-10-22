DROP INDEX IF EXISTS idx_leads_follow_up;
ALTER TABLE leads
    DROP COLUMN IF EXISTS next_follow_up_at,
    DROP COLUMN IF EXISTS last_contact_outcome,
    DROP COLUMN IF EXISTS last_contact_channel,
    DROP COLUMN IF EXISTS last_contacted_at;


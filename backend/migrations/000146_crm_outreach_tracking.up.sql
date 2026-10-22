ALTER TABLE leads
    ADD COLUMN IF NOT EXISTS last_contacted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_contact_channel VARCHAR(16) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS last_contact_outcome VARCHAR(32) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS next_follow_up_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_leads_follow_up
    ON leads(next_follow_up_at)
    WHERE next_follow_up_at IS NOT NULL AND stage NOT IN ('won', 'lost');


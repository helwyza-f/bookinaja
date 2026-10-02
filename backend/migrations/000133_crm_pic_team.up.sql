-- Tim PIC CRM platform: master anggota, target, hierarchy, dan distribusi lead.
CREATE TABLE IF NOT EXISTS crm_pic_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(120) NOT NULL,
    email VARCHAR(160) NOT NULL,
    role VARCHAR(24) NOT NULL DEFAULT 'agent'
        CHECK (role IN ('agent','supervisor','admin')),
    permission_keys TEXT[] NOT NULL DEFAULT ARRAY['leads.read','leads.update']::TEXT[],
    status VARCHAR(16) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active','leave','inactive')),
    supervisor_id UUID REFERENCES crm_pic_members(id) ON DELETE SET NULL,
    monthly_target INTEGER NOT NULL DEFAULT 0 CHECK (monthly_target >= 0),
    round_robin_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_assigned_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_crm_pic_members_email
    ON crm_pic_members (lower(email));
CREATE INDEX IF NOT EXISTS idx_crm_pic_members_assignment
    ON crm_pic_members (status, round_robin_enabled, last_assigned_at);

CREATE TABLE IF NOT EXISTS crm_pic_settings (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    auto_distribution_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO crm_pic_settings (singleton) VALUES (TRUE) ON CONFLICT DO NOTHING;

ALTER TABLE leads
    ADD COLUMN IF NOT EXISTS owner_pic_id UUID REFERENCES crm_pic_members(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS first_contacted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_leads_owner_pic ON leads(owner_pic_id, stage);

-- Jadikan PIC lama sebagai master member agar assignment yang ada tetap valid.
INSERT INTO crm_pic_members (name, email, status, round_robin_enabled)
SELECT DISTINCT ON (lower(owner_admin))
    split_part(owner_admin, '@', 1), lower(owner_admin), 'active', TRUE
FROM leads WHERE trim(owner_admin) <> ''
ORDER BY lower(owner_admin), updated_at DESC
ON CONFLICT (lower(email)) DO NOTHING;

UPDATE leads l
SET owner_pic_id = p.id
FROM crm_pic_members p
WHERE l.owner_pic_id IS NULL
  AND trim(l.owner_admin) <> ''
  AND lower(p.email) = lower(l.owner_admin);

UPDATE leads
SET first_contacted_at = COALESCE(last_activity_at, updated_at)
WHERE first_contacted_at IS NULL AND stage <> 'new';

CREATE TABLE IF NOT EXISTS crm_lead_activities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    pic_id UUID REFERENCES crm_pic_members(id) ON DELETE SET NULL,
    actor_email VARCHAR(160) NOT NULL DEFAULT '',
    event_type VARCHAR(32) NOT NULL
        CHECK (event_type IN ('assigned','stage_changed','outreach','note','converted')),
    from_value TEXT NOT NULL DEFAULT '',
    to_value TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_lead_activities_lead
    ON crm_lead_activities(lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_lead_activities_pic
    ON crm_lead_activities(pic_id, created_at DESC);

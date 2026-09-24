-- Leads (calon merchant) untuk CRM sales Bookinaja.
CREATE TABLE IF NOT EXISTS leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id UUID REFERENCES whatsapp_contacts(id) ON DELETE SET NULL,
    name VARCHAR(160) NOT NULL DEFAULT '',
    phone VARCHAR(32) NOT NULL DEFAULT '',
    source VARCHAR(32) NOT NULL DEFAULT 'whatsapp'
        CHECK (source IN ('whatsapp','landing','referral','manual','other')),
    stage VARCHAR(24) NOT NULL DEFAULT 'new'
        CHECK (stage IN ('new','contacted','demo','trial','won','lost')),
    owner_admin VARCHAR(128) NOT NULL DEFAULT '',
    converted_tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
    note TEXT NOT NULL DEFAULT '',
    last_activity_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_leads_stage ON leads(stage, last_activity_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ux_leads_contact ON leads(contact_id) WHERE contact_id IS NOT NULL;

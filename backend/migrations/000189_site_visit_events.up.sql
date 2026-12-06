-- Analitik website tenant (funnel microsite): kunjungan → buka halaman booking
-- → mulai isi form → booking terkirim. Satu baris per event, dedup per sesi
-- dilakukan saat agregasi (COUNT DISTINCT session_id).
CREATE TABLE IF NOT EXISTS site_visit_events (
    id BIGSERIAL PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    session_id TEXT NOT NULL DEFAULT '',
    path TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'langsung',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_site_visit_events_tenant_created
    ON site_visit_events (tenant_id, created_at DESC);

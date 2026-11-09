-- =============================================================================
-- MIGRATION: 000159_google_calendar_sync.up.sql
-- DESCRIPTION: Sinkron booking → Google Calendar milik owner (satu kalender
--              sekunder "Bookinaja – <bisnis>" per tenant, scope
--              calendar.app.created). Refresh token terenkripsi (AES-GCM,
--              PAYMENT_SECRET_KEY). booking_gcal_events memetakan booking →
--              event Google + hash isi terakhir agar sinkron idempoten.
-- =============================================================================

CREATE TABLE IF NOT EXISTS tenant_google_calendar (
    tenant_id          UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    google_email       TEXT        NOT NULL DEFAULT '',
    refresh_token_enc  BYTEA       NOT NULL,
    calendar_id        TEXT        NOT NULL DEFAULT '',
    status             TEXT        NOT NULL DEFAULT 'active', -- active | error
    last_error         TEXT        NOT NULL DEFAULT '',
    last_synced_at     TIMESTAMPTZ,
    connected_by       UUID,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS booking_gcal_events (
    booking_id   UUID PRIMARY KEY,
    tenant_id    UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    event_id     TEXT        NOT NULL,
    content_hash TEXT        NOT NULL DEFAULT '',
    synced_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_booking_gcal_events_tenant ON booking_gcal_events(tenant_id);

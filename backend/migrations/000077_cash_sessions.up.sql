-- =============================================================================
-- MIGRATION: 000077_cash_sessions.up.sql
-- DESCRIPTION: Sesi kas / shift (Fase 2). Mengikat uang fisik di laci ke catatan
--              sistem agar selisih (variance) ketahuan. Sepenuhnya opt-in.
-- =============================================================================

CREATE TABLE IF NOT EXISTS cash_sessions (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    opened_by       UUID NOT NULL REFERENCES users(id),
    closed_by       UUID REFERENCES users(id),
    opening_float   BIGINT NOT NULL DEFAULT 0,
    expected_amount BIGINT NOT NULL DEFAULT 0,  -- dihitung server saat close
    counted_amount  BIGINT,                     -- input kasir saat close
    variance        BIGINT,                     -- counted - expected
    status          VARCHAR(20) NOT NULL DEFAULT 'open', -- open | closed
    opened_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at       TIMESTAMPTZ,
    note            TEXT NOT NULL DEFAULT ''
);

-- Hanya boleh ada satu shift terbuka per tenant.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_open_cash_session_per_tenant
    ON cash_sessions(tenant_id) WHERE status = 'open';

CREATE INDEX IF NOT EXISTS idx_cash_sessions_tenant
    ON cash_sessions(tenant_id, opened_at DESC);

CREATE TABLE IF NOT EXISTS cash_movements (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id  UUID NOT NULL REFERENCES cash_sessions(id) ON DELETE CASCADE,
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    kind        VARCHAR(20) NOT NULL, -- sale | cash_in | cash_out | drawer_open
    amount      BIGINT NOT NULL DEFAULT 0,
    booking_id  UUID,
    reason      TEXT NOT NULL DEFAULT '',
    created_by  UUID NOT NULL REFERENCES users(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cash_movements_session
    ON cash_movements(session_id, created_at);

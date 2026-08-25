-- =============================================================================
-- MIGRATION: 000076_cash_drawer_settings.up.sql
-- DESCRIPTION: Setelan cash drawer & sesi kas per-tenant (opt-in, default MATI).
--              Tanpa mengaktifkan, POS berjalan persis seperti sebelumnya.
-- =============================================================================

ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS cash_drawer_enabled      BOOLEAN  NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS cash_drawer_pin          SMALLINT NOT NULL DEFAULT 2,
    ADD COLUMN IF NOT EXISTS cash_drawer_open_on_cash BOOLEAN  NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS cash_drawer_open_on_print BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS cash_session_enabled     BOOLEAN  NOT NULL DEFAULT FALSE;

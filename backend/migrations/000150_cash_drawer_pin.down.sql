-- =============================================================================
-- MIGRATION: 000150_cash_drawer_pin.down.sql
-- =============================================================================

ALTER TABLE tenants
    DROP COLUMN IF EXISTS cash_drawer_pin_code;

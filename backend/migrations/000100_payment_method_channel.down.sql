-- =============================================================================
-- MIGRATION: 000100_payment_method_channel.down.sql
-- =============================================================================

ALTER TABLE tenant_payment_methods
    DROP COLUMN IF EXISTS channel;

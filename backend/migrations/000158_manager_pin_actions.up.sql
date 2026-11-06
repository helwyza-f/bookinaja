-- =============================================================================
-- MIGRATION: 000158_manager_pin_actions.up.sql
-- DESCRIPTION: PIN laci kas dinaikkan jadi "PIN Manajer" global per tenant.
--              Kolom ini = daftar aksi (dipisah koma) yang wajib PIN:
--              drawer_open, order_delete, order_cancel. Hash PIN tetap di
--              cash_drawer_pin_code. Tenant LAMA hanya dapat drawer_open
--              (perilaku sama seperti sebelumnya); tenant baru default ketiganya.
-- =============================================================================

ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS manager_pin_actions TEXT NOT NULL DEFAULT 'drawer_open';

ALTER TABLE tenants
    ALTER COLUMN manager_pin_actions SET DEFAULT 'drawer_open,order_delete,order_cancel';

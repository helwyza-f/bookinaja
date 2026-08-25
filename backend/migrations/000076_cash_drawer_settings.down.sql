ALTER TABLE tenants
    DROP COLUMN IF EXISTS cash_drawer_enabled,
    DROP COLUMN IF EXISTS cash_drawer_pin,
    DROP COLUMN IF EXISTS cash_drawer_open_on_cash,
    DROP COLUMN IF EXISTS cash_drawer_open_on_print,
    DROP COLUMN IF EXISTS cash_session_enabled;

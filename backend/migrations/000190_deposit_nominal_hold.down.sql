ALTER TABLE tenant_deposit_settings
    DROP COLUMN IF EXISTS dp_nominal,
    DROP COLUMN IF EXISTS payment_hold_minutes;

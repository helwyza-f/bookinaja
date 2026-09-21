DROP TABLE IF EXISTS qris_financial_audit_events;
DROP TABLE IF EXISTS tenant_qris_service_consents;
DROP TABLE IF EXISTS qris_service_terms;
DROP TABLE IF EXISTS tenant_balance_withdrawals;
DROP TABLE IF EXISTS platform_payment_reconciliations;

DELETE FROM tenant_payment_methods WHERE code='bookinaja_qris_static' AND provider='bookinaja_qris_static';

ALTER TABLE tenant_ledger_entries DROP COLUMN IF EXISTS provider_fee;

ALTER TABLE sales_order_payment_attempts
    DROP COLUMN IF EXISTS platform_verified_at,
    DROP COLUMN IF EXISTS platform_verified_by,
    DROP COLUMN IF EXISTS settlement_status,
    DROP COLUMN IF EXISTS verification_owner;

ALTER TABLE booking_payment_attempts
    DROP COLUMN IF EXISTS platform_verified_at,
    DROP COLUMN IF EXISTS platform_verified_by,
    DROP COLUMN IF EXISTS settlement_status,
    DROP COLUMN IF EXISTS verification_owner;

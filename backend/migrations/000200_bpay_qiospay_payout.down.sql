ALTER TABLE tenant_bpay_withdrawals DROP COLUMN IF EXISTS kind, DROP COLUMN IF EXISTS payout_type, DROP COLUMN IF EXISTS period_end;
ALTER TABLE tenant_bpay_accounts
    DROP COLUMN IF EXISTS payout_type, DROP COLUMN IF EXISTS pending_payout_type,
    DROP COLUMN IF EXISTS pending_bank_name, DROP COLUMN IF EXISTS pending_account_number,
    DROP COLUMN IF EXISTS pending_submitted_at;

-- Hubungkan setiap penarikan dengan kredit rekonsiliasi yang membiayainya.
-- Satu rekonsiliasi dapat dialokasikan sebagian ke beberapa withdrawal.
CREATE TABLE IF NOT EXISTS tenant_balance_withdrawal_allocations (
    withdrawal_id UUID NOT NULL REFERENCES tenant_balance_withdrawals(id) ON DELETE CASCADE,
    reconciliation_id UUID NOT NULL REFERENCES platform_payment_reconciliations(id) ON DELETE RESTRICT,
    amount BIGINT NOT NULL CHECK (amount > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (withdrawal_id, reconciliation_id)
);

CREATE INDEX IF NOT EXISTS idx_qris_withdrawal_allocations_reconciliation
    ON tenant_balance_withdrawal_allocations(reconciliation_id);


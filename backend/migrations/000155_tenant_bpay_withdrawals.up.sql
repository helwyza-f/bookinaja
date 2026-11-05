-- Bookinaja Pay Fase 3: penarikan saldo tenant + jejak audit.
-- Saldo tersedia = kredit bpay_* yg lewat masa settlement − debit (payout)
--                  − penarikan yg masih requested/approved (dicadangkan).
-- Saat ditandai 'paid', ledger debit 'bpay_payout' ditulis (dedupe per id).
CREATE TABLE IF NOT EXISTS tenant_bpay_withdrawals (
    id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    amount               bigint NOT NULL CHECK (amount > 0),
    status               varchar(16) NOT NULL DEFAULT 'requested'
                         CHECK (status IN ('requested','approved','paid','rejected','cancelled')),
    bank_name            varchar(64)  NOT NULL DEFAULT '',
    bank_account_number  varchar(40)  NOT NULL DEFAULT '',
    bank_account_name    varchar(120) NOT NULL DEFAULT '',
    requested_by         uuid,
    requested_at         timestamptz NOT NULL DEFAULT NOW(),
    processed_by         varchar(120) NOT NULL DEFAULT '',
    processed_at         timestamptz,
    transfer_ref         varchar(120) NOT NULL DEFAULT '',
    proof_url            text NOT NULL DEFAULT '',
    reason               text NOT NULL DEFAULT '',
    updated_at           timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bpay_withdrawals_tenant ON tenant_bpay_withdrawals (tenant_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_bpay_withdrawals_status ON tenant_bpay_withdrawals (status, requested_at);

CREATE TABLE IF NOT EXISTS tenant_bpay_audit (
    id          bigserial PRIMARY KEY,
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    actor       varchar(160) NOT NULL DEFAULT '',
    action      varchar(48)  NOT NULL,
    detail      jsonb        NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bpay_audit_tenant ON tenant_bpay_audit (tenant_id, created_at DESC);

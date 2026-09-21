-- QRIS Bookinaja: ownership, platform reconciliation, payable withdrawals, and consent.

ALTER TABLE booking_payment_attempts
    ADD COLUMN IF NOT EXISTS verification_owner VARCHAR(16) NOT NULL DEFAULT 'tenant',
    ADD COLUMN IF NOT EXISTS settlement_status VARCHAR(32) NOT NULL DEFAULT 'not_applicable',
    ADD COLUMN IF NOT EXISTS platform_verified_by VARCHAR(128) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS platform_verified_at TIMESTAMPTZ;

ALTER TABLE sales_order_payment_attempts
    ADD COLUMN IF NOT EXISTS verification_owner VARCHAR(16) NOT NULL DEFAULT 'tenant',
    ADD COLUMN IF NOT EXISTS settlement_status VARCHAR(32) NOT NULL DEFAULT 'not_applicable',
    ADD COLUMN IF NOT EXISTS platform_verified_by VARCHAR(128) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS platform_verified_at TIMESTAMPTZ;

ALTER TABLE tenant_ledger_entries
    ADD COLUMN IF NOT EXISTS provider_fee BIGINT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS platform_payment_reconciliations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    source_type VARCHAR(32) NOT NULL CHECK (source_type IN ('booking', 'sales_order')),
    source_id UUID NOT NULL,
    payment_attempt_id UUID NOT NULL,
    provider VARCHAR(64) NOT NULL DEFAULT 'bookinaja_qris_static',
    reference_code VARCHAR(128) NOT NULL,
    gross_amount BIGINT NOT NULL CHECK (gross_amount > 0),
    provider_fee BIGINT NOT NULL DEFAULT 0 CHECK (provider_fee >= 0),
    provider_fee_rate_bps INT NOT NULL DEFAULT 70 CHECK (provider_fee_rate_bps >= 0),
    platform_fee BIGINT NOT NULL DEFAULT 0 CHECK (platform_fee >= 0),
    net_amount BIGINT NOT NULL CHECK (net_amount >= 0),
    currency VARCHAR(8) NOT NULL DEFAULT 'IDR',
    status VARCHAR(32) NOT NULL DEFAULT 'awaiting_platform_verification'
        CHECK (status IN ('awaiting_platform_verification','needs_review','verified','rejected','cancelled')),
    settlement_status VARCHAR(32) NOT NULL DEFAULT 'not_ready'
        CHECK (settlement_status IN ('not_ready','available','held_for_withdrawal','paid_out','held','cancelled')),
    proof_url TEXT NOT NULL DEFAULT '',
    payer_note TEXT NOT NULL DEFAULT '',
    review_note TEXT NOT NULL DEFAULT '',
    reviewed_by VARCHAR(128) NOT NULL DEFAULT '',
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (source_type, payment_attempt_id),
    CHECK (gross_amount = provider_fee + platform_fee + net_amount)
);

CREATE INDEX IF NOT EXISTS idx_platform_payment_reconciliations_status_created
    ON platform_payment_reconciliations(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_platform_payment_reconciliations_settlement_reviewed
    ON platform_payment_reconciliations(settlement_status, reviewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_platform_payment_reconciliations_tenant_created
    ON platform_payment_reconciliations(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS tenant_balance_withdrawals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    amount BIGINT NOT NULL CHECK (amount > 0),
    status VARCHAR(32) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','processing','paid_out','rejected','cancelled')),
    bank_name VARCHAR(128) NOT NULL,
    account_name VARCHAR(128) NOT NULL,
    account_number VARCHAR(128) NOT NULL,
    tenant_note TEXT NOT NULL DEFAULT '',
    admin_note TEXT NOT NULL DEFAULT '',
    payout_reference VARCHAR(128) NOT NULL DEFAULT '',
    payout_proof_url TEXT NOT NULL DEFAULT '',
    requested_by UUID,
    reviewed_by VARCHAR(128) NOT NULL DEFAULT '',
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    paid_out_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tenant_balance_withdrawals_tenant_created
    ON tenant_balance_withdrawals(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tenant_balance_withdrawals_status_requested
    ON tenant_balance_withdrawals(status, requested_at ASC);

CREATE TABLE IF NOT EXISTS qris_service_terms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version VARCHAR(32) NOT NULL UNIQUE,
    title VARCHAR(255) NOT NULL,
    content_url TEXT NOT NULL DEFAULT '',
    content_hash VARCHAR(128) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT FALSE,
    effective_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_qris_service_terms_one_active
    ON qris_service_terms(is_active) WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS tenant_qris_service_consents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    terms_id UUID NOT NULL REFERENCES qris_service_terms(id) ON DELETE RESTRICT,
    accepted_by UUID NOT NULL,
    accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ip_address VARCHAR(64) NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    acceptance_text TEXT NOT NULL,
    revoked_at TIMESTAMPTZ,
    UNIQUE (tenant_id, terms_id)
);

CREATE INDEX IF NOT EXISTS idx_tenant_qris_service_consents_tenant
    ON tenant_qris_service_consents(tenant_id, accepted_at DESC);

CREATE TABLE IF NOT EXISTS qris_financial_audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
    actor_type VARCHAR(32) NOT NULL,
    actor_id VARCHAR(128) NOT NULL DEFAULT '',
    event_type VARCHAR(64) NOT NULL,
    resource_type VARCHAR(32) NOT NULL,
    resource_id UUID,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_qris_financial_audit_resource ON qris_financial_audit_events(resource_type, resource_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_qris_financial_audit_tenant ON qris_financial_audit_events(tenant_id, created_at DESC);

INSERT INTO tenant_payment_methods (
    id, tenant_id, code, display_name, category, verification_type, channel, provider,
    instructions, is_active, sort_order, metadata, created_at, updated_at
)
SELECT gen_random_uuid(), t.id, 'bookinaja_qris_static', 'QRIS Bookinaja', 'manual', 'manual', 'online',
       'bookinaja_qris_static',
       'Scan QRIS Bookinaja, unggah bukti, lalu tunggu verifikasi tim Bookinaja.',
       FALSE, 35,
       '{"manual_kind":"qris","fund_owner":"platform","verification_owner":"platform","managed_asset":true}'::jsonb,
       NOW(), NOW()
FROM tenants t
ON CONFLICT (tenant_id, code) DO NOTHING;

-- Setelan auto-tarik saldo QRIS Bookinaja per tenant. Cron backend membuat
-- pengajuan penarikan (pending) secara terjadwal; transfer & payout tetap
-- dieksekusi manual oleh tim operasional (dipicu notifikasi WA grup ops).
CREATE TABLE IF NOT EXISTS tenant_qris_autowithdraw (
    tenant_id     UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    enabled       BOOLEAN NOT NULL DEFAULT FALSE,
    interval_days INT NOT NULL DEFAULT 3 CHECK (interval_days >= 1),
    min_amount    BIGINT NOT NULL DEFAULT 50000 CHECK (min_amount >= 0),
    next_run_at   TIMESTAMPTZ,
    last_run_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index untuk pemindaian jatuh tempo oleh scheduler.
CREATE INDEX IF NOT EXISTS idx_tenant_qris_autowithdraw_due
    ON tenant_qris_autowithdraw(next_run_at)
    WHERE enabled = TRUE;

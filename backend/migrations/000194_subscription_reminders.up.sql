-- Pengingat langganan via email (trial/berbayar mau habis) + link masuk
-- sekali pakai yang langsung membuka halaman langganan di web.
CREATE TABLE IF NOT EXISTS subscription_reminder_logs (
    tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    period_end  DATE        NOT NULL,
    days_left   INT         NOT NULL,
    recipients  INT         NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, period_end, days_left)
);

CREATE TABLE IF NOT EXISTS account_login_links (
    token_hash  TEXT        PRIMARY KEY,
    account_id  UUID        NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    purpose     TEXT        NOT NULL,
    next_path   TEXT        NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL,
    used_at     TIMESTAMPTZ NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_account_login_links_expires ON account_login_links (expires_at);

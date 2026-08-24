-- Token perangkat untuk push notification (FCM). Satu baris per perangkat/token.
-- owner_type: 'account' (staff account-first) | 'user' (admin/staff tenant) | 'customer'.
CREATE TABLE IF NOT EXISTS device_tokens (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_type   VARCHAR(16) NOT NULL,
    owner_id     UUID NOT NULL,
    tenant_id    UUID,
    fcm_token    TEXT NOT NULL UNIQUE,
    platform     VARCHAR(16) NOT NULL DEFAULT '',
    app_version  VARCHAR(32) NOT NULL DEFAULT '',
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_device_tokens_owner ON device_tokens (owner_type, owner_id);
CREATE INDEX IF NOT EXISTS idx_device_tokens_tenant ON device_tokens (tenant_id);

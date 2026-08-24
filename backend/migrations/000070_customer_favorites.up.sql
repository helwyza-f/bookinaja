-- Favorit tenant milik customer. Satu baris per (customer, tenant).
CREATE TABLE IF NOT EXISTS customer_favorites (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (customer_id, tenant_id)
);

CREATE INDEX IF NOT EXISTS idx_customer_favorites_customer ON customer_favorites (customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_favorites_tenant ON customer_favorites (tenant_id);

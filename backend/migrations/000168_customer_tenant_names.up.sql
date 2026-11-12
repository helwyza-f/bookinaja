-- Nama pelanggan versi tenant (alias). Data customer itu global (1 No. WA =
-- 1 orang lintas tenant); bila customer sudah punya akun atau juga dipakai
-- tenant lain, edit nama oleh tenant disimpan di sini, bukan menimpa global.
CREATE TABLE IF NOT EXISTS customer_tenant_names (
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, customer_id)
);

-- Harga member (blocker GOR/sport-center): tier harga untuk anggota resmi.
-- Penanda member bersifat per-tenant & eksplisit (BUKAN kartu stempel auto-join).
-- Aturan harga dapat ber-audience 'member' → hanya berlaku bila customer anggota.

-- 1) Penanda anggota per-tenant.
CREATE TABLE IF NOT EXISTS tenant_members (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  note        TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tenant_members_tenant_customer_unique UNIQUE (tenant_id, customer_id)
);

CREATE INDEX IF NOT EXISTS tenant_members_lookup_idx
  ON tenant_members (tenant_id, customer_id, is_active);

-- 2) Audience pada aturan harga: 'all' (default) atau 'member'.
ALTER TABLE pricing_rules
  ADD COLUMN IF NOT EXISTS audience VARCHAR(16) NOT NULL DEFAULT 'all';

ALTER TABLE pricing_rules
  ADD CONSTRAINT pricing_rules_audience_check CHECK (audience IN ('all', 'member'));

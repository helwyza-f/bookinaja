-- Program Loyalti terpadu (greenfield). Satu modul, satu tipe per tenant, satu
-- mesin earn/redeem + satu ledger. Menggantikan konsep kartu stempel lama
-- (tabel tenant_membership_* dibiarkan apa adanya, tak dipakai modul baru).
-- Lihat docs/loyalty-program-spec.md.

CREATE TYPE loyalty_kind AS ENUM
  ('stamp','points','tier','coupon','balance','visit_pack','membership');

-- Satu program per tenant (UNIQUE memaksa satu tipe).
CREATE TABLE loyalty_programs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  kind        loyalty_kind NOT NULL,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  name        TEXT NOT NULL DEFAULT '',
  brand_color TEXT NOT NULL DEFAULT '',
  config      JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Satu kartu per (tenant, customer).
CREATE TABLE loyalty_cards (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  program_id  UUID NOT NULL REFERENCES loyalty_programs(id) ON DELETE CASCADE,
  card_token  TEXT NOT NULL UNIQUE,
  counter     NUMERIC NOT NULL DEFAULT 0,
  target      NUMERIC,
  tier_label  TEXT,
  status      TEXT,
  valid_until DATE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, customer_id)
);

CREATE INDEX idx_loyalty_cards_customer ON loyalty_cards (customer_id);

-- Semua mutasi (audit + idempotensi). Satu ledger utk semua kind.
CREATE TABLE loyalty_ledger (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL,
  card_id         UUID NOT NULL REFERENCES loyalty_cards(id) ON DELETE CASCADE,
  customer_id     UUID NOT NULL,
  delta           NUMERIC NOT NULL,
  unit            TEXT NOT NULL,
  reason          TEXT NOT NULL,
  ref_type        TEXT,
  ref_id          UUID,
  actor           TEXT,
  idempotency_key TEXT UNIQUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_loyalty_ledger_card ON loyalty_ledger (card_id, created_at DESC);

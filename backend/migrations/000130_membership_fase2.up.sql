-- =============================================================================
-- MIGRATION: 000130_membership_fase2.up.sql
-- DESCRIPTION: Loyalty/CRM Fase 2 - kartu stempel / membership reward per-tenant.
--   Customer tetap global; state loyalty (progress, reward credit) per-tenant di
--   entitas membership (BUKAN di tabel customers). Auto-join saat transaksi
--   eligible pertama; "beli N gratis 1" via reward credit (issue → reserve →
--   redeem/release), aman untuk refund/retry.
-- Lihat docs/tenant-membership-implementation-plan.md + docs/loyalty-crm-retention-spec.md (Fase 2).
-- Gate: plan Pro (override loyalty spec D1 - "Scale" tidak dipakai).
-- =============================================================================

-- 1) Program membership per tenant (v1: satu program aktif per tenant).
CREATE TABLE IF NOT EXISTS tenant_membership_programs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL DEFAULT 'Kartu Stempel',
  status VARCHAR(24) NOT NULL DEFAULT 'active', -- active | suspended_by_plan | inactive
  join_mode VARCHAR(16) NOT NULL DEFAULT 'auto', -- auto (v1)
  reward_mode VARCHAR(24) NOT NULL DEFAULT 'purchase_count', -- purchase_count (v1)
  -- Aturan reward (loyalty spec §7.2)
  threshold INTEGER NOT NULL DEFAULT 5, -- jumlah pembelian eligible per 1 reward
  count_mode VARCHAR(16) NOT NULL DEFAULT 'visit', -- visit (1 transaksi=1) | item (D3)
  item_scope JSONB, -- kategori/item id bila count_mode=item
  reward_type VARCHAR(16) NOT NULL DEFAULT 'free_item', -- free_item | discount (D4)
  reward_value JSONB, -- item_id (free_item) / nilai diskon (discount)
  max_discount_amount BIGINT, -- batas diskon reward (opsional)
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tenant_membership_programs_status_check
    CHECK (status IN ('active', 'suspended_by_plan', 'inactive')),
  CONSTRAINT tenant_membership_programs_join_mode_check
    CHECK (join_mode IN ('auto')),
  CONSTRAINT tenant_membership_programs_reward_mode_check
    CHECK (reward_mode IN ('purchase_count')),
  CONSTRAINT tenant_membership_programs_count_mode_check
    CHECK (count_mode IN ('visit', 'item')),
  CONSTRAINT tenant_membership_programs_reward_type_check
    CHECK (reward_type IN ('free_item', 'discount')),
  CONSTRAINT tenant_membership_programs_threshold_check
    CHECK (threshold > 0),
  CONSTRAINT tenant_membership_programs_max_discount_amount_check
    CHECK (max_discount_amount IS NULL OR max_discount_amount > 0)
);

-- v1: satu program per tenant.
CREATE UNIQUE INDEX IF NOT EXISTS tenant_membership_programs_tenant_unique
  ON tenant_membership_programs (tenant_id);

-- 2) Relasi customer global ↔ tenant (keanggotaan resmi).
CREATE TABLE IF NOT EXISTS tenant_customer_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  program_id UUID NOT NULL REFERENCES tenant_membership_programs(id) ON DELETE CASCADE,
  membership_status VARCHAR(16) NOT NULL DEFAULT 'active', -- active | inactive
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_at TIMESTAMPTZ,
  enrollment_source VARCHAR(24) NOT NULL DEFAULT 'auto_join',
  current_tier_code VARCHAR(32),
  last_activity_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tenant_customer_memberships_status_check
    CHECK (membership_status IN ('active', 'inactive')),
  CONSTRAINT tenant_customer_memberships_tenant_customer_unique
    UNIQUE (tenant_id, customer_id)
);

CREATE INDEX IF NOT EXISTS tenant_customer_memberships_customer_idx
  ON tenant_customer_memberships (customer_id);

-- 3) Wallet / progress (state cepat-baca, 1:1 dgn membership).
CREATE TABLE IF NOT EXISTS tenant_membership_wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id UUID NOT NULL REFERENCES tenant_customer_memberships(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  current_cycle_progress INTEGER NOT NULL DEFAULT 0, -- progress dalam siklus berjalan (0..threshold-1)
  reward_credits_available INTEGER NOT NULL DEFAULT 0,
  reward_credits_reserved INTEGER NOT NULL DEFAULT 0,
  reward_credits_redeemed INTEGER NOT NULL DEFAULT 0,
  lifetime_eligible_purchases INTEGER NOT NULL DEFAULT 0,
  lifetime_reward_issued INTEGER NOT NULL DEFAULT 0,
  last_earned_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tenant_membership_wallets_membership_unique UNIQUE (membership_id),
  CONSTRAINT tenant_membership_wallets_nonneg_check CHECK (
    current_cycle_progress >= 0
    AND reward_credits_available >= 0
    AND reward_credits_reserved >= 0
    AND reward_credits_redeemed >= 0
    AND lifetime_eligible_purchases >= 0
    AND lifetime_reward_issued >= 0
  )
);

-- 4) Ledger: semua perubahan state terekam & idempoten.
CREATE TABLE IF NOT EXISTS tenant_membership_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id UUID NOT NULL REFERENCES tenant_customer_memberships(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  sales_order_id UUID REFERENCES sales_orders(id) ON DELETE SET NULL,
  event_type VARCHAR(24) NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0, -- delta (mis. +1 progress, +1/-1 reward credit)
  description TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tenant_membership_ledger_event_check CHECK (event_type IN (
    'auto_joined', 'purchase_earned', 'reward_issued', 'reward_reserved',
    'reward_redeemed', 'reward_released', 'manual_adjustment', 'purchase_reversed'
  ))
);

CREATE INDEX IF NOT EXISTS tenant_membership_ledger_membership_idx
  ON tenant_membership_ledger (membership_id, created_at DESC);

-- Idempotensi accrual/reversal per sumber transaksi (anti dobel-settle/retry).
-- Satu event_type per (membership, sales_order) dan per (membership, booking).
CREATE UNIQUE INDEX IF NOT EXISTS tenant_membership_ledger_order_event_unique
  ON tenant_membership_ledger (membership_id, sales_order_id, event_type)
  WHERE sales_order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS tenant_membership_ledger_booking_event_unique
  ON tenant_membership_ledger (membership_id, booking_id, event_type)
  WHERE booking_id IS NOT NULL;

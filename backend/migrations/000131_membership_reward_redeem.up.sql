-- =============================================================================
-- MIGRATION: 000131_membership_reward_redeem.up.sql
-- DESCRIPTION: Loyalty Fase 2 (redeem) - tebus reward credit membership di kasir.
--   Reward TIDAK stack dgn promo (D9): keduanya berbagi kolom discount_amount,
--   XOR dijaga di service. Penanda order: membership_id (credit di-reserve utk
--   order ini) + reward_redeemed_at (credit sudah reserved→redeemed saat lunas).
-- =============================================================================

ALTER TABLE sales_orders
  ADD COLUMN IF NOT EXISTS membership_id UUID REFERENCES tenant_customer_memberships(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reward_redeemed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS sales_orders_membership_idx
  ON sales_orders (membership_id) WHERE membership_id IS NOT NULL;

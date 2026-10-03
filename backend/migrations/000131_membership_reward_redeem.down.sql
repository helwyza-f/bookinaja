-- =============================================================================
-- MIGRATION: 000131_membership_reward_redeem.down.sql
-- =============================================================================

DROP INDEX IF EXISTS sales_orders_membership_idx;

ALTER TABLE sales_orders
  DROP COLUMN IF EXISTS reward_redeemed_at,
  DROP COLUMN IF EXISTS membership_id;

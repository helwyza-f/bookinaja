-- =============================================================================
-- MIGRATION: 000129_loyalty_fase1_pos.down.sql
-- =============================================================================

DROP INDEX IF EXISTS tenant_promo_redemptions_order_unique;

ALTER TABLE tenant_promo_redemptions
  DROP CONSTRAINT IF EXISTS tenant_promo_redemptions_source_xor;

-- Hapus redemption sumber POS supaya booking_id bisa dikembalikan NOT NULL.
DELETE FROM tenant_promo_redemptions WHERE sales_order_id IS NOT NULL;

ALTER TABLE tenant_promo_redemptions
  DROP COLUMN IF EXISTS sales_order_id;

ALTER TABLE tenant_promo_redemptions
  ALTER COLUMN booking_id SET NOT NULL;

ALTER TABLE sales_orders
  DROP COLUMN IF EXISTS loyalty_applied_at,
  DROP COLUMN IF EXISTS promo_id,
  DROP COLUMN IF EXISTS promo_code;

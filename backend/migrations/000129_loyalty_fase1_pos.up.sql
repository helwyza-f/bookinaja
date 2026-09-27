-- =============================================================================
-- MIGRATION: 000129_loyalty_fase1_pos.up.sql
-- DESCRIPTION: Loyalty/CRM Fase 1 — sambungkan CRM stats + promo ke POS.
--   (a) Guard idempotensi accrual CRM (visit/spend/tier) dari transaksi POS.
--   (b) Promo bisa ditebus dari sales_orders (bukan cuma booking).
-- Lihat docs/loyalty-crm-retention-spec.md (Fase 1).
-- =============================================================================

-- (a) Kolom di sales_orders: penanda accrual loyalty (idempoten) + promo POS.
--     `subtotal` & `discount_amount` sudah ada sejak 000037.
ALTER TABLE sales_orders
  ADD COLUMN IF NOT EXISTS loyalty_applied_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS promo_id UUID REFERENCES tenant_promo_codes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS promo_code VARCHAR(64);

-- (b) Redemption promo dari POS: booking_id jadi nullable, tambah sales_order_id.
ALTER TABLE tenant_promo_redemptions
  ALTER COLUMN booking_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS sales_order_id UUID REFERENCES sales_orders(id) ON DELETE CASCADE;

-- Tepat satu sumber terisi (booking XOR sales_order).
ALTER TABLE tenant_promo_redemptions
  DROP CONSTRAINT IF EXISTS tenant_promo_redemptions_source_xor;
ALTER TABLE tenant_promo_redemptions
  ADD CONSTRAINT tenant_promo_redemptions_source_xor
  CHECK ((booking_id IS NOT NULL) <> (sales_order_id IS NOT NULL));

-- Satu redemption per sales_order (idempoten, sejajar booking_unique yg ada).
CREATE UNIQUE INDEX IF NOT EXISTS tenant_promo_redemptions_order_unique
  ON tenant_promo_redemptions (sales_order_id)
  WHERE sales_order_id IS NOT NULL;

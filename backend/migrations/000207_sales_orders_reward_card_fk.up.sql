-- =============================================================================
-- MIGRATION: 000207_sales_orders_reward_card_fk.up.sql
-- DESCRIPTION: Sejak loyalti (000142) sales_orders.membership_id menyimpan ID
--   kartu stempel (loyalty_cards), tapi FK lama masih ke
--   tenant_customer_memberships → tebus reward stempel di kasir selalu gagal.
--   Pindahkan FK ke loyalty_cards (NOT VALID: baris lama tak divalidasi).
-- =============================================================================

ALTER TABLE sales_orders DROP CONSTRAINT IF EXISTS sales_orders_membership_id_fkey;

ALTER TABLE sales_orders
  ADD CONSTRAINT sales_orders_membership_id_fkey
  FOREIGN KEY (membership_id) REFERENCES loyalty_cards(id) ON DELETE SET NULL NOT VALID;

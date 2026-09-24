-- Snapshot aturan harga fleksibel pada fnb_orders (kasir "Catat penjualan" web).
-- Selaras dengan bookings & sales_orders (migration 000113). base_subtotal =
-- harga sebelum aturan; pricing_rule_discount = delta (negatif = turun);
-- pricing_rule_snapshot = jejak aturan terpakai.

ALTER TABLE fnb_orders
    ADD COLUMN IF NOT EXISTS base_subtotal          NUMERIC(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS pricing_rule_discount  NUMERIC(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS pricing_rule_snapshot  JSONB;

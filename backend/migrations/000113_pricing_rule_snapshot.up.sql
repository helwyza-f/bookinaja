-- Snapshot harga aturan fleksibel pada transaksi. Disimpan saat booking/POS
-- dibuat agar nota, laporan, refund & audit tetap konsisten walau aturan diubah
-- atau dihapus kemudian. base_subtotal = harga dasar sebelum aturan;
-- pricing_rule_discount = delta aturan (negatif = turun, positif = naik);
-- pricing_rule_snapshot = jejak aturan terpakai ([{name, delta}]).

ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS base_subtotal          BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS pricing_rule_discount  BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS pricing_rule_snapshot  JSONB;

ALTER TABLE sales_orders
    ADD COLUMN IF NOT EXISTS base_subtotal          NUMERIC(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS pricing_rule_discount  NUMERIC(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS pricing_rule_snapshot  JSONB;

-- Bekukan definisi aturan dan zona waktu saat bon dibuat. Snapshot [] berarti
-- fitur tidak aktif/tidak ada aturan; NULL hanya untuk bon lama sebelum migrasi.
ALTER TABLE sales_orders
    ADD COLUMN IF NOT EXISTS pricing_rule_config_snapshot JSONB,
    ADD COLUMN IF NOT EXISTS pricing_rule_timezone VARCHAR(100);

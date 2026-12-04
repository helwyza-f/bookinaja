-- Tenant demo (halaman /demos): disaring dari statistik platform, WA ke
-- pelanggan tak dikirim, data transaksi direset tiap malam.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_tenants_is_demo ON tenants (is_demo) WHERE is_demo;

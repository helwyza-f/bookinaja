-- DP nominal tetap (Rp) sebagai alternatif persentase, dan batas waktu bayar
-- (menit) yang bisa diatur tenant (sebelumnya hardcode 15 menit).
ALTER TABLE tenant_deposit_settings
    ADD COLUMN IF NOT EXISTS dp_nominal NUMERIC(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS payment_hold_minutes INTEGER NOT NULL DEFAULT 15;

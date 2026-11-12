-- Lifetime Deal eksplisit. Sebelumnya lifetime diturunkan dari (active +
-- period_end NULL). Kolom ini memungkinkan Lifetime DENGAN batas pelunasan:
-- lifetime_deal = true + period_end terisi → UI tampil Lifetime, period_end =
-- tenggat pelunasan (lewat & belum lunas → grace biasa). Lunas → period_end NULL.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS lifetime_deal BOOLEAN NOT NULL DEFAULT false;
UPDATE tenants SET lifetime_deal = true
WHERE subscription_status = 'active' AND subscription_current_period_end IS NULL AND plan <> 'free';

-- =============================================================================
-- MIGRATION: 000150_cash_drawer_pin.up.sql
-- DESCRIPTION: PIN opsional untuk laci kas. Mengunci buka laci manual (POS &
--              tes) serta akses/ubah setelan cash drawer. Disimpan ter-hash
--              ("saltHex:sha256Hex") — verifikasi dilakukan di perangkat agar
--              tetap bekerja saat offline. NULL/'' = tanpa PIN (default).
-- =============================================================================

ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS cash_drawer_pin_code TEXT NOT NULL DEFAULT '';

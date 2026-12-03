-- Waktu tipe program terakhir diganti (poin ↔ stempel). Riwayat ledger sebelum
-- waktu ini milik tipe lama: disembunyikan dari aktivitas/riwayat (tetap utk audit).
ALTER TABLE loyalty_programs ADD COLUMN IF NOT EXISTS kind_changed_at TIMESTAMPTZ;

-- Opsi owner: wajib tutup buku (tutup sesi kas) tiap hari buka.
--
-- Bergantung pada cash_session_enabled. Bila TRUE, sistem menandai sesi yang
-- melewati batas hari (business-day per timezone tenant) sebagai "perlu ditutup"
-- (flag needs_daily_close di CurrentSession) agar kasir menutupnya & menghasilkan
-- Z-report harian. Default FALSE (tak memaksa apa pun).
ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS cash_session_require_daily_close BOOLEAN NOT NULL DEFAULT FALSE;

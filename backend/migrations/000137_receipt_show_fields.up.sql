-- Toggle tampil/sembunyi per-baris header & footer di nota cetak. Default TRUE
-- agar perilaku lama (semua tampil bila terisi) tak berubah untuk tenant lama.
ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS receipt_show_title    BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS receipt_show_subtitle BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS receipt_show_address  BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS receipt_show_footer   BOOLEAN NOT NULL DEFAULT TRUE;

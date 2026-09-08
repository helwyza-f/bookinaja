-- Granularitas jam-mulai booking per resource (menit antar-slot kandidat),
-- TERPISAH dari durasi paket (unit_duration). Contoh: paket 75 menit dengan
-- interval 15 → customer bisa mulai 09:00, 09:15, 09:30… selama muat & tak
-- menabrak booking lain. Default 30 menit.
ALTER TABLE resources
    ADD COLUMN IF NOT EXISTS slot_interval_minutes INT NOT NULL DEFAULT 30;

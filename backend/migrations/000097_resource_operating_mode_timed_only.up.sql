-- Hapus mode "Direct sale"/"Hybrid": resource kini selalu "timed" (booking
-- berbasis slot/jadwal). Barang yang dijual langsung tanpa jadwal masuk lewat
-- Menu (fnb), bukan resource - mirror kasir yang cuma jual satu jenis katalog.
UPDATE resources
SET operating_mode = 'timed'
WHERE operating_mode <> 'timed';

ALTER TABLE resources
    DROP CONSTRAINT IF EXISTS resources_operating_mode_check;

ALTER TABLE resources
    ADD CONSTRAINT resources_operating_mode_check
    CHECK (operating_mode = 'timed');

-- "Auto" untuk granularitas jam-mulai: 0 = ikut durasi paket (back-to-back,
-- tanpa jeda). Nilai >0 (15/30/60) = override manual. Default kolom jadi 0.
-- Reset baris bernilai 30 (default migrasi lama) → 0: fitur baca interval baru
-- diperbaiki, jadi 30 selalu = default yang tak pernah dipilih sengaja. Nilai
-- 15/60 (dipilih sengaja) dipertahankan.
ALTER TABLE resources
    ALTER COLUMN slot_interval_minutes SET DEFAULT 0;

UPDATE resources
    SET slot_interval_minutes = 0
    WHERE slot_interval_minutes = 30;

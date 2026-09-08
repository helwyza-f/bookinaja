-- Kembalikan default ke 30. Baris ber-0 (Auto) dinaikkan ke 30 agar konsisten
-- dengan skema lama (tak ada konsep Auto).
UPDATE resources
    SET slot_interval_minutes = 30
    WHERE slot_interval_minutes = 0;

ALTER TABLE resources
    ALTER COLUMN slot_interval_minutes SET DEFAULT 30;

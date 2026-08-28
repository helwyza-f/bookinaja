-- Kustomisasi nota/struk lanjutan: logo khusus struk, alamat, ukuran kertas,
-- dan perataan blok header/footer. Semua punya default aman agar tenant lama
-- tetap tampil seperti sebelumnya (logo kosong, 58mm, center).
ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS receipt_logo_url    TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS receipt_address     TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS receipt_paper_size  TEXT NOT NULL DEFAULT '58',
    ADD COLUMN IF NOT EXISTS receipt_header_align TEXT NOT NULL DEFAULT 'center',
    ADD COLUMN IF NOT EXISTS receipt_footer_align TEXT NOT NULL DEFAULT 'center';

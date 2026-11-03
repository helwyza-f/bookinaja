-- receipt_hide_wordmark: sembunyikan wordmark "Dibuat dengan Bookinaja" di bawah
-- nota. Setelan nota kini gratis untuk semua paket; menghapus wordmark = fitur Pro
-- (advanced_receipt_branding). Nilai true tanpa Pro diabaikan (wordmark tetap tampil),
-- jadi turun paket otomatis memunculkan wordmark lagi tanpa ubah data.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS receipt_hide_wordmark boolean NOT NULL DEFAULT false;

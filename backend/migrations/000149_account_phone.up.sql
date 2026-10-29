-- phone: nomor WhatsApp pemilik akun bisnis, dikumpulkan & divalidasi
-- keaktifannya (via Fonnte /validate-phone) saat daftar. Opsional secara skema
-- (default kosong) agar akun lama & jalur Google tetap valid.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';

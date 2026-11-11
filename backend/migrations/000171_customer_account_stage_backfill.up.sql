-- Tambah pelanggan admin dulu tak mengisi account_stage → baris NULL gagal
-- dibaca (struct string). Isi 'provisioned' (dibuat bisnis, belum login).
UPDATE customers SET account_stage = 'provisioned' WHERE account_stage IS NULL;

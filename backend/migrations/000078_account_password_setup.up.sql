-- Penanda "akun perlu buat password pertama kali".
--
-- Sebelumnya saat daftar via Google, accounts.password_hash diisi hash ACAK
-- (kolomnya NOT NULL) supaya login email tak bisa ditembus. Efek sampingnya:
-- app tak bisa membedakan "akun Google yang belum pernah set password" dari
-- "akun yang sudah punya password sungguhan" - keduanya sama-sama non-kosong.
--
-- Flag eksplisit ini menghilangkan ambiguitas tsb (pola yang sama sudah dipakai
-- di tabel users lewat migrasi 000046). Alur baru: sign-in Google → flag TRUE →
-- app menuntun "Buat password" → setelah di-set, flag di-nolkan.
ALTER TABLE accounts
    ADD COLUMN IF NOT EXISTS password_setup_required BOOLEAN NOT NULL DEFAULT FALSE;

-- Catatan: sengaja TIDAK mem-backfill akun Google lama menjadi TRUE. Kita tak
-- bisa memastikan mana yang sudah set password manual (hash acak tak bisa
-- dibedakan dari hash sungguhan), jadi memaksa TRUE berisiko menyuruh orang
-- yang sudah punya password untuk membuat ulang. Akun lama yang terkunci tetap
-- bisa memakai alur "Lupa password". Hanya akun Google BARU yang ditandai TRUE
-- oleh kode (GoogleAuth).

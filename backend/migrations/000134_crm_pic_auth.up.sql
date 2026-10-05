-- Login untuk anggota PIC CRM: password hash + jejak login terakhir.
-- Password opsional; PIC tanpa password_hash tidak bisa login (hanya record).
ALTER TABLE crm_pic_members
    ADD COLUMN IF NOT EXISTS password_hash TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

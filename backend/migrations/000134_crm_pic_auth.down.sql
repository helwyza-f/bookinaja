ALTER TABLE crm_pic_members
    DROP COLUMN IF EXISTS password_hash,
    DROP COLUMN IF EXISTS last_login_at;

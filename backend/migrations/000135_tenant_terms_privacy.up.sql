-- Terms of Service & Privacy Policy milik tenant (opsional). Dirender di halaman
-- publik tenant; bila kosong, web fallback ke kebijakan platform Bookinaja.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS terms_content   text NOT NULL DEFAULT '';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS privacy_content text NOT NULL DEFAULT '';

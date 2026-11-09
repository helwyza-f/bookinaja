-- Jalur WABA (Embedded Signup) utk nomor pengirim tenant: tautan ke
-- whatsapp_accounts (owner_type='tenant') + status template notifikasi.
ALTER TABLE tenant_wa_sender ADD COLUMN IF NOT EXISTS waba_account_id UUID REFERENCES whatsapp_accounts(id) ON DELETE SET NULL;
ALTER TABLE tenant_wa_sender ADD COLUMN IF NOT EXISTS template_status TEXT NOT NULL DEFAULT '';
ALTER TABLE tenant_wa_sender ADD COLUMN IF NOT EXISTS coexist BOOLEAN NOT NULL DEFAULT false;

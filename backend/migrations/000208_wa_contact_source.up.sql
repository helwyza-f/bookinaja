-- =============================================================================
-- MIGRATION: 000208_wa_contact_source.up.sql
-- DESCRIPTION: Sumber chat WA pertama kali (website per halaman / iklan
--   Click-to-WhatsApp / langsung) + penanda pesan otomatis bot.
-- =============================================================================
ALTER TABLE whatsapp_contacts
    ADD COLUMN IF NOT EXISTS source        VARCHAR(32)  NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS source_detail VARCHAR(255) NOT NULL DEFAULT '';

ALTER TABLE whatsapp_messages
    ADD COLUMN IF NOT EXISTS auto_reply VARCHAR(16) NOT NULL DEFAULT '';

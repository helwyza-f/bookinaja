-- Fase A CRM inti untuk WhatsApp inbox: status percakapan, assignee (PIC), tag,
-- unread counter, dan catatan internal. Plus kolom media untuk pesan.

-- Kontak: kolom CRM.
ALTER TABLE whatsapp_contacts
    ADD COLUMN IF NOT EXISTS status VARCHAR(16) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open','pending','resolved')),
    ADD COLUMN IF NOT EXISTS assignee VARCHAR(128) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS unread_in INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_read_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_wa_contacts_status
    ON whatsapp_contacts(account_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_contacts_assignee
    ON whatsapp_contacts(account_id, assignee) WHERE assignee <> '';

-- Pesan: kolom media (image/document/audio/video/sticker). media_id = id media
-- Meta (diambil via Graph saat ditampilkan); mime & filename untuk render.
ALTER TABLE whatsapp_messages
    ADD COLUMN IF NOT EXISTS media_id VARCHAR(256) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS media_mime VARCHAR(128) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS media_filename VARCHAR(256) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS media_url TEXT NOT NULL DEFAULT '';

-- Longgarkan CHECK msg_type agar terima tipe media & interaktif.
ALTER TABLE whatsapp_messages DROP CONSTRAINT IF EXISTS whatsapp_messages_msg_type_check;

-- Catatan internal per kontak (tidak terkirim ke customer).
CREATE TABLE IF NOT EXISTS whatsapp_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id UUID NOT NULL REFERENCES whatsapp_contacts(id) ON DELETE CASCADE,
    author VARCHAR(128) NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wa_notes_contact ON whatsapp_notes(contact_id, created_at DESC);

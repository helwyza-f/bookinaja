DROP TABLE IF EXISTS whatsapp_notes;

ALTER TABLE whatsapp_messages
    DROP COLUMN IF EXISTS media_id,
    DROP COLUMN IF EXISTS media_mime,
    DROP COLUMN IF EXISTS media_filename,
    DROP COLUMN IF EXISTS media_url;

DROP INDEX IF EXISTS idx_wa_contacts_status;
DROP INDEX IF EXISTS idx_wa_contacts_assignee;

ALTER TABLE whatsapp_contacts
    DROP COLUMN IF EXISTS status,
    DROP COLUMN IF EXISTS assignee,
    DROP COLUMN IF EXISTS tags,
    DROP COLUMN IF EXISTS unread_in,
    DROP COLUMN IF EXISTS last_read_at;

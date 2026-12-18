ALTER TABLE whatsapp_messages DROP COLUMN IF EXISTS auto_reply;
ALTER TABLE whatsapp_contacts DROP COLUMN IF EXISTS source_detail, DROP COLUMN IF EXISTS source;

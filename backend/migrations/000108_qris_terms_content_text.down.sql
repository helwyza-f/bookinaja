ALTER TABLE qris_service_terms ALTER COLUMN content_hash DROP DEFAULT;
ALTER TABLE qris_service_terms DROP COLUMN IF EXISTS content_text;

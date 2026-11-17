DELETE FROM booking_options WHERE resource_item_id IS NULL AND custom_label IS NOT NULL;
ALTER TABLE booking_options DROP COLUMN IF EXISTS post_session;
ALTER TABLE booking_options DROP COLUMN IF EXISTS custom_label;

-- Tambahan tagihan setelah sesi selesai (sebelum lunas): baris booking_options
-- biasa (ikut semua SUM laporan), ditandai post_session; biaya bebas memakai
-- custom_label tanpa resource_item_id.
ALTER TABLE booking_options ADD COLUMN IF NOT EXISTS custom_label TEXT;
ALTER TABLE booking_options ADD COLUMN IF NOT EXISTS post_session BOOLEAN NOT NULL DEFAULT false;

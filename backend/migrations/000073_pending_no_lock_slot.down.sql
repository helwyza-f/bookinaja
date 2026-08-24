ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_committed_no_overlap;
ALTER TABLE bookings
    DROP COLUMN IF EXISTS needs_refund,
    DROP COLUMN IF EXISTS needs_refund_reason;
-- Ekstensi btree_gist sengaja tidak di-drop (mungkin dipakai objek lain).

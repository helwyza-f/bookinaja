DROP INDEX IF EXISTS idx_bookings_pending_hold;
ALTER TABLE bookings DROP COLUMN IF EXISTS hold_until;

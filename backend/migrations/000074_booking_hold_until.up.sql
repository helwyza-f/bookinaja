-- Model "hold": booking 'pending' mengunci slot sementara (default 15 menit)
-- sejak dibuat. Lewat itu tanpa bayar → scheduler membatalkan → slot bebas.
-- Booking yang buktinya sedang diverifikasi (awaiting_verification) tetap
-- memegang slot sampai admin memutuskan.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS hold_until TIMESTAMPTZ;

-- Pending lama diberi hold berbasis created_at (kemungkinan besar sudah lewat,
-- jadi tidak lagi mengunci — membebaskan slot yang selama ini "nyangkut").
UPDATE bookings
SET hold_until = created_at + INTERVAL '15 minutes'
WHERE status = 'pending' AND hold_until IS NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_pending_hold
    ON bookings (hold_until)
    WHERE status = 'pending';

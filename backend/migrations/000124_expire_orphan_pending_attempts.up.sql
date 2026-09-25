-- Bereskan orphan pending gateway (auto) yang terlanjur menumpuk di DB.
-- Attempt gateway online yang dibuat tapi tak pernah dituntaskan customer akan
-- menggantung sebagai 'pending' selamanya dan mengotori "Riwayat pembayaran".
-- Sekali jalan: yang sudah lewat 30 menit dan masih pending kita tandai expired.
-- Pencegahan orphan baru ditangani di kode (reuse + expire saat checkout ulang).

UPDATE sales_order_payment_attempts
SET status = 'expired', updated_at = NOW()
WHERE verification_type = 'auto'
  AND status = 'pending'
  AND created_at < NOW() - INTERVAL '30 minutes';

UPDATE booking_payment_attempts
SET status = 'expired', updated_at = NOW()
WHERE verification_type = 'auto'
  AND status = 'pending'
  AND created_at < NOW() - INTERVAL '30 minutes';

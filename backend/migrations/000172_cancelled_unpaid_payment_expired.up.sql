-- Booking batal/tidak hadir yang belum ada pembayaran masih berstatus bayar
-- "pending" → tampil "Menunggu pembayaran". Tandai tagihannya kedaluwarsa.
UPDATE bookings
SET payment_status = 'expired'
WHERE status IN ('cancelled', 'no_show')
  AND COALESCE(payment_status, '') IN ('', 'pending', 'unpaid', 'failed');

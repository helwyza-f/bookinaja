-- Pelunasan tunai booking (payment.cash.settled) dulu tak mencatat baris
-- pembayaran → tak muncul di laporan "Uang masuk" / Z-Report. Backfill satu
-- baris per booking: nominal = paid_amount - pembayaran terverifikasi lain,
-- waktu = event pelunasan tunai terakhir.
INSERT INTO booking_payment_attempts (
    id, booking_id, tenant_id, customer_id, method_code, method_label, category, verification_type, payment_scope,
    amount, status, payer_note, metadata, submitted_at, verified_at, created_at, updated_at
)
SELECT gen_random_uuid(), b.id, b.tenant_id, b.customer_id, 'cash', 'Tunai', 'manual', 'manual', 'settlement',
       (b.paid_amount - COALESCE(v.sum_verified, 0))::bigint, 'verified', 'Pelunasan tunai oleh admin',
       '{"source":"backfill_cash_settled","method":"cash"}'::jsonb, e.at, e.at, e.at, e.at
FROM bookings b
JOIN (
    SELECT booking_id, MAX(created_at) AS at
    FROM booking_events WHERE event_type = 'payment.cash.settled'
    GROUP BY booking_id
) e ON e.booking_id = b.id
LEFT JOIN (
    SELECT booking_id, SUM(amount) AS sum_verified
    FROM booking_payment_attempts WHERE status = 'verified'
    GROUP BY booking_id
) v ON v.booking_id = b.id
WHERE b.paid_amount - COALESCE(v.sum_verified, 0) > 0;

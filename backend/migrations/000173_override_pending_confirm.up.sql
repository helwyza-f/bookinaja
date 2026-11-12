-- "Jalankan tanpa DP" dulu tak mengonfirmasi booking → tertinggal 'pending'
-- selamanya (tak kedaluwarsa, tak bisa no-show). Konfirmasi yang slotnya aman:
-- tak bentrok booking committed, dan (antar sesama) yang dibuat lebih dulu menang.
UPDATE bookings b
SET status = 'confirmed',
    last_status_changed_at = NOW(),
    hold_until = NULL
WHERE b.status = 'pending'
  AND COALESCE(b.deposit_override_active, false)
  AND b.deleted_at IS NULL
  AND b.resource_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM bookings o
    WHERE o.resource_id = b.resource_id AND o.id <> b.id AND o.deleted_at IS NULL
      AND o.start_time < b.end_time AND o.end_time > b.start_time
      AND (
        o.status IN ('confirmed','active','ongoing','completed','no_show')
        OR (o.status = 'pending' AND COALESCE(o.deposit_override_active, false) AND o.created_at < b.created_at)
      )
  );

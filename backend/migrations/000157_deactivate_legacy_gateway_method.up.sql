-- Gateway BYO lama dipensiunkan (QRIS otomatis kini lewat Bookinaja Pay).
-- Nonaktifkan metode 'midtrans' milik tenant yang TIDAK punya gateway Midtrans
-- BYO yang terpasang — baris ini hanya sisa seed default lama. Tenant yang
-- masih benar-benar memakai Midtrans BYO tidak tersentuh.
UPDATE tenant_payment_methods m
SET is_active = false, updated_at = NOW()
WHERE m.code = 'midtrans'
  AND m.is_active
  AND NOT EXISTS (
    SELECT 1 FROM tenant_payment_gateways g
    WHERE g.tenant_id = m.tenant_id
      AND lower(g.provider) = 'midtrans'
      AND g.server_key_enc IS NOT NULL
      AND g.is_active
      AND lower(g.status) <> 'disabled'
  );

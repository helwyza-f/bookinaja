-- Kembalikan alias reports.read pada peran yang punya ketiga izin laporan baru.
UPDATE staff_roles
SET permission_keys = ARRAY(
      SELECT DISTINCT k FROM UNNEST(
        array_remove(array_remove(array_remove(permission_keys, 'reports.booking'), 'reports.cashier'), 'reports.finance')
        || ARRAY['reports.read']::TEXT[]
      ) AS k
    ),
    updated_at = NOW()
WHERE 'reports.finance' = ANY(permission_keys);

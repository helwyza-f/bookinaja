-- =============================================================================
-- MIGRATION: 000182_reports_permission_split.up.sql
-- DESCRIPTION: Izin laporan dipecah per sumbu:
--   reports.booking  = laporan penjualan kanal booking
--   reports.cashier  = laporan penjualan kanal kasir
--   reports.finance  = laporan keuangan & operasional (laba rugi, biaya,
--                      piutang, pelanggan, okupansi, pembatalan, rekap)
--   reports.read lama ("lihat laporan lengkap") = ketiganya → diganti di data
--   supaya editor peran menampilkan toggle sesuai akses sebenarnya. Kode tetap
--   memperlakukan reports.read sbg alias (klien lama aman).
--   analytics.read tak lagi menurunkan dashboard.read → peran yang selama ini
--   melihat beranda lewat analitik diberi dashboard.read eksplisit (akses sama).
-- =============================================================================

UPDATE staff_roles
SET permission_keys = ARRAY(
      SELECT DISTINCT k FROM UNNEST(
        array_remove(permission_keys, 'reports.read')
        || ARRAY['reports.booking', 'reports.cashier', 'reports.finance', 'dashboard.read']::TEXT[]
      ) AS k
    ),
    updated_at = NOW()
WHERE 'reports.read' = ANY(permission_keys);

UPDATE staff_roles
SET permission_keys = permission_keys || ARRAY['dashboard.read']::TEXT[],
    updated_at = NOW()
WHERE 'analytics.read' = ANY(permission_keys)
  AND NOT ('dashboard.read' = ANY(permission_keys));

-- Izin langsung per user (user_permissions) - alias yang sama. Tabel tanpa
-- unique constraint → cegah duplikat dgn NOT EXISTS.
INSERT INTO user_permissions (user_id, permission_key)
SELECT DISTINCT up.user_id, k
FROM user_permissions up
CROSS JOIN UNNEST(ARRAY['reports.booking', 'reports.cashier', 'reports.finance', 'dashboard.read']::TEXT[]) AS k
WHERE up.permission_key = 'reports.read'
  AND NOT EXISTS (SELECT 1 FROM user_permissions x WHERE x.user_id = up.user_id AND x.permission_key = k);

INSERT INTO user_permissions (user_id, permission_key)
SELECT DISTINCT up.user_id, 'dashboard.read'
FROM user_permissions up
WHERE up.permission_key = 'analytics.read'
  AND NOT EXISTS (SELECT 1 FROM user_permissions x WHERE x.user_id = up.user_id AND x.permission_key = 'dashboard.read');

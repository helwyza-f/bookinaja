-- =============================================================================
-- MIGRATION: 000098_dashboard_permission.up.sql
-- DESCRIPTION: Tambah izin `dashboard.read` (beranda + ringkasan, terpisah dari
--   modul Laporan) ke peran staff yang sudah ada. Sasaran: peran operasional
--   (punya bookings.read / pos.read) dan peran yang sudah bisa Laporan/analitik,
--   supaya staff lama tetap melihat ringkasan beranda tanpa membuka Laporan.
-- =============================================================================

UPDATE staff_roles
SET permission_keys = permission_keys || ARRAY['dashboard.read']::TEXT[],
    updated_at = NOW()
WHERE NOT ('dashboard.read' = ANY(permission_keys))
  AND (
    'bookings.read' = ANY(permission_keys)
    OR 'pos.read' = ANY(permission_keys)
    OR 'reports.read' = ANY(permission_keys)
    OR 'analytics.read' = ANY(permission_keys)
  );

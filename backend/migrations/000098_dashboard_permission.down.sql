-- =============================================================================
-- MIGRATION: 000098_dashboard_permission.down.sql
-- DESCRIPTION: Cabut kembali izin `dashboard.read` dari peran staff.
-- =============================================================================

UPDATE staff_roles
SET permission_keys = array_remove(permission_keys, 'dashboard.read'),
    updated_at = NOW()
WHERE 'dashboard.read' = ANY(permission_keys);

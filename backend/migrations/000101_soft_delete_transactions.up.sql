-- Soft-delete transaksi (booking & sales order): hapus dari SEMUA laporan tapi
-- baris tetap ada di DB (rekap kas konsisten, bisa dipulihkan, ada jejak audit).
ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
    ADD COLUMN IF NOT EXISTS deleted_by text,
    ADD COLUMN IF NOT EXISTS deleted_reason text;

ALTER TABLE sales_orders
    ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
    ADD COLUMN IF NOT EXISTS deleted_by text,
    ADD COLUMN IF NOT EXISTS deleted_reason text;

-- Index parsial: query aktif selalu filter deleted_at IS NULL.
CREATE INDEX IF NOT EXISTS idx_bookings_not_deleted ON bookings (tenant_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_sales_orders_not_deleted ON sales_orders (tenant_id) WHERE deleted_at IS NULL;

-- Backfill permission granular ke role STAF yang sudah ada supaya perilaku
-- batal/edit/laci tak hilang (regresi). orders.delete TIDAK di-backfill (owner-only).
UPDATE staff_roles SET permission_keys = array_append(permission_keys, 'orders.edit')
  WHERE 'pos.order.add' = ANY(permission_keys) AND NOT ('orders.edit' = ANY(permission_keys));
UPDATE staff_roles SET permission_keys = array_append(permission_keys, 'orders.cancel')
  WHERE 'pos.checkout' = ANY(permission_keys) AND NOT ('orders.cancel' = ANY(permission_keys));
UPDATE staff_roles SET permission_keys = array_append(permission_keys, 'pos.cash.drawer')
  WHERE ('pos.checkout' = ANY(permission_keys) OR 'pos.cash.settle' = ANY(permission_keys))
    AND NOT ('pos.cash.drawer' = ANY(permission_keys));

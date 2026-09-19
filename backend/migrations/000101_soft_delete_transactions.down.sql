DROP INDEX IF EXISTS idx_sales_orders_not_deleted;
DROP INDEX IF EXISTS idx_bookings_not_deleted;
ALTER TABLE sales_orders DROP COLUMN IF EXISTS deleted_reason, DROP COLUMN IF EXISTS deleted_by, DROP COLUMN IF EXISTS deleted_at;
ALTER TABLE bookings DROP COLUMN IF EXISTS deleted_reason, DROP COLUMN IF EXISTS deleted_by, DROP COLUMN IF EXISTS deleted_at;

UPDATE staff_roles SET permission_keys = array_remove(permission_keys, 'orders.edit');
UPDATE staff_roles SET permission_keys = array_remove(permission_keys, 'orders.cancel');
UPDATE staff_roles SET permission_keys = array_remove(permission_keys, 'pos.cash.drawer');

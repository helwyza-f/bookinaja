-- Pelaku tiap entri riwayat order kasir (staf / customer / system).
ALTER TABLE sales_order_events
    ADD COLUMN IF NOT EXISTS actor_type VARCHAR(20) NOT NULL DEFAULT 'system',
    ADD COLUMN IF NOT EXISTS actor_user_id UUID NULL,
    ADD COLUMN IF NOT EXISTS actor_name TEXT NOT NULL DEFAULT '';

-- Isi mundur event "created" order kasir dari pembuat order.
UPDATE sales_order_events e
SET actor_type = 'admin',
    actor_user_id = so.created_by_user_id,
    actor_name = COALESCE(u.name, '')
FROM sales_orders so
LEFT JOIN users u ON u.id = so.created_by_user_id
WHERE e.sales_order_id = so.id
  AND e.event_type = 'created'
  AND so.created_by_user_id IS NOT NULL
  AND e.actor_user_id IS NULL;

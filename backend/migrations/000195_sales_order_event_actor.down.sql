ALTER TABLE sales_order_events
    DROP COLUMN IF EXISTS actor_name,
    DROP COLUMN IF EXISTS actor_user_id,
    DROP COLUMN IF EXISTS actor_type;

ALTER TABLE sales_orders
	DROP COLUMN IF EXISTS loyalty_points_used,
	DROP COLUMN IF EXISTS loyalty_points_redeemed_at;

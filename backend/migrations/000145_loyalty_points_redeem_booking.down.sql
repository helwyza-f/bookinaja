ALTER TABLE bookings
	DROP COLUMN IF EXISTS loyalty_points_used,
	DROP COLUMN IF EXISTS loyalty_points_redeemed_at;

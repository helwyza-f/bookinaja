ALTER TABLE bookings
	DROP COLUMN IF EXISTS loyalty_reward_value,
	DROP COLUMN IF EXISTS loyalty_reward_card_id,
	DROP COLUMN IF EXISTS loyalty_reward_redeemed_at;

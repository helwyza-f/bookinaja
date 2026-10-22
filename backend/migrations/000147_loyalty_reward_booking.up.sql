-- Loyalti: tebus hadiah STEMPEL saat buat booking (cermin reward di POS order).
-- Saat kartu stempel pelanggan penuh, booking berikutnya bisa menebus hadiah →
-- diskon rupiah (ber-cap senilai reward_value) masuk bookings.discount_amount
-- (XOR promo/poin). Kolom berikut melacak nilai hadiah, kartu sumber, dan penanda
-- idempoten: stempel baru dipotong (ledger redeem_reward) saat booking
-- completed+lunas; dikembalikan saat batal/no-show setelah sempat ditebus.
ALTER TABLE bookings
	ADD COLUMN loyalty_reward_value INTEGER NOT NULL DEFAULT 0,
	ADD COLUMN loyalty_reward_card_id UUID,
	ADD COLUMN loyalty_reward_redeemed_at TIMESTAMPTZ;

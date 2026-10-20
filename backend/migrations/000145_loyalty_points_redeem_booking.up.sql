-- Loyalti Fase 1b (booking): tukar poin → diskon saat buat booking. Nilai diskon
-- poin masuk bookings.discount_amount (XOR promo). Kolom berikut melacak kuantitas
-- poin & penanda idempoten redeem; poin dipotong dari saldo (ledger negatif) saat
-- booking completed+lunas (sejajar accrual stempel), dikembalikan saat batal/no-show.
ALTER TABLE bookings
	ADD COLUMN loyalty_points_used INTEGER NOT NULL DEFAULT 0,
	ADD COLUMN loyalty_points_redeemed_at TIMESTAMPTZ;

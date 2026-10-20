-- Loyalti Fase 1b: tukar poin → diskon di checkout kasir (POS). Nilai diskon
-- poin masuk ke sales_orders.discount_amount (XOR promo/reward, slot diskon
-- tunggal). Kolom berikut melacak kuantitas poin yang dipakai & penanda idempoten
-- redeem saat order lunas (mirror reward_redeemed_at).
--   loyalty_points_used        : jumlah poin yang dipotong dari saldo customer
--   loyalty_points_redeemed_at : waktu poin benar-benar ditebus (ledger negatif
--                                ditulis) saat order settle; NULL = belum/di-release
ALTER TABLE sales_orders
	ADD COLUMN loyalty_points_used INTEGER NOT NULL DEFAULT 0,
	ADD COLUMN loyalty_points_redeemed_at TIMESTAMPTZ;

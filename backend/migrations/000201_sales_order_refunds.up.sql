-- Refund pesanan (tunai/transfer manual oleh tenant). paid_amount dikurangi
-- (pendapatan bersih), refunded_amount menyimpan total yg dikembalikan.
ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS refunded_amount NUMERIC(14,2) NOT NULL DEFAULT 0;

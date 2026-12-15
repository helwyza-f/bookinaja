-- "Batalkan & refund" pesanan menyetel payment_status = 'refunded'; constraint
-- lama (000037) belum mengenalnya → insert/update gagal.
ALTER TABLE sales_orders DROP CONSTRAINT IF EXISTS sales_orders_payment_status_check;
ALTER TABLE sales_orders ADD CONSTRAINT sales_orders_payment_status_check
    CHECK (payment_status IN ('unpaid', 'pending', 'partial_paid', 'settled', 'refunded'));

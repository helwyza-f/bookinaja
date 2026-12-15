UPDATE sales_orders SET payment_status = 'unpaid' WHERE payment_status = 'refunded';
ALTER TABLE sales_orders DROP CONSTRAINT IF EXISTS sales_orders_payment_status_check;
ALTER TABLE sales_orders ADD CONSTRAINT sales_orders_payment_status_check
    CHECK (payment_status IN ('unpaid', 'pending', 'partial_paid', 'settled'));

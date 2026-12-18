ALTER TABLE sales_orders DROP CONSTRAINT IF EXISTS sales_orders_membership_id_fkey;

ALTER TABLE sales_orders
  ADD CONSTRAINT sales_orders_membership_id_fkey
  FOREIGN KEY (membership_id) REFERENCES tenant_customer_memberships(id) ON DELETE SET NULL NOT VALID;

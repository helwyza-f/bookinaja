-- Penggabungan akun & perubahan format tidak dibalik (data tidak bisa dipisah lagi).
DROP TRIGGER IF EXISTS trg_customers_canonical_phone ON customers;
DROP FUNCTION IF EXISTS customers_canonical_phone_trg();
DROP FUNCTION IF EXISTS canonical_customer_phone(text);

-- Catatan CRM per tenant. Untuk pelanggan yang punya akun / dipakai tenant
-- lain, catatan tenant disimpan di sini (tak terlihat tenant lain).
ALTER TABLE customer_tenant_names ADD COLUMN IF NOT EXISTS notes TEXT;

-- Toggle tenant: tampilkan QRIS otomatis di pembayaran online pelanggan / kasir.
ALTER TABLE tenant_bpay_accounts
  ADD COLUMN IF NOT EXISTS online_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS kasir_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- Bookinaja Pay via QiosPay (2026-12): tujuan cair cukup bank/e-wallet + nomor
-- (tanpa nama/NIK dari tenant; nama penerima diisi admin saat verifikasi).
-- Ganti nomor setelah terverifikasi → disimpan di pending_* (QRIS tetap jalan,
-- pencairan ditahan sampai admin cek nomor baru).
ALTER TABLE tenant_bpay_accounts
    ADD COLUMN IF NOT EXISTS payout_type            varchar(16) NOT NULL DEFAULT 'bank',
    ADD COLUMN IF NOT EXISTS pending_payout_type    varchar(16) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS pending_bank_name      varchar(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS pending_account_number varchar(40) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS pending_submitted_at   timestamptz;

-- Pencairan: jenis (scheduled = jadwal H+1, manual = di luar jadwal, request =
-- diminta tenant lewat API lama) + tipe tujuan.
ALTER TABLE tenant_bpay_withdrawals
    ADD COLUMN IF NOT EXISTS kind        varchar(16) NOT NULL DEFAULT 'request',
    ADD COLUMN IF NOT EXISTS payout_type varchar(16) NOT NULL DEFAULT 'bank',
    -- batas transaksi yg tercakup (kredit created_at <= period_end) → rincian
    -- transaksi per pencairan.
    ADD COLUMN IF NOT EXISTS period_end  timestamptz;

-- =============================================================================
-- MIGRATION: 000100_payment_method_channel.up.sql
-- DESCRIPTION: Tambah sumbu klasifikasi ONLINE vs OFFLINE pada metode pembayaran
--   tenant. Sebelumnya hanya ada `category` (gateway/manual) + `verification_type`
--   (auto/manual), sehingga metode seperti "QRIS EDC" (mesin EDC di counter =
--   OFFLINE) ikut muncul di sheet bayar-online-dari-HP customer karena tampak
--   sama dengan QRIS Static (online). Kolom `channel` memisahkan keduanya secara
--   eksplisit dan bisa di-override admin.
--
--   Nilai: 'online'  = customer bisa bayar dari HP sebelum datang
--                      (gateway, transfer bank, QRIS static bergambar).
--          'offline' = dibayar langsung di lokasi/counter
--                      (cash, QRIS EDC, debit/kredit EDC).
-- =============================================================================

ALTER TABLE tenant_payment_methods
    ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'online';

-- Backfill baris lama: cash & metode berbasis mesin EDC = offline.
UPDATE tenant_payment_methods
SET channel = 'offline'
WHERE channel <> 'offline'
  AND (
    code = 'cash'
    OR provider = 'cash'
    OR code ILIKE '%edc%'
    OR provider ILIKE '%edc%'
    OR display_name ILIKE '%edc%'
    OR code ILIKE '%tunai%'
    OR display_name ILIKE '%tunai%'
  );

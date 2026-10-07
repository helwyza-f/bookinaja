-- Hapus total fitur "QRIS Bookinaja" (static fallback + rekonsiliasi platform +
-- ledger/withdrawal/auto-withdraw + consent T&C + subscription manual QRIS).
-- Pembayaran langganan tenant→Bookinaja kini sepenuhnya lewat payment gateway
-- (Xendit) akun platform. Pembayaran customer→tenant tidak lagi memakai jalur
-- platform-managed; tenant pakai metode mereka sendiri (gateway/qris_static).
--
-- Catatan: kolom additif pada tabel yang DIPERTAHANKAN (verification_owner,
-- settlement_status, platform_verified_* di *_payment_attempts; provider_fee di
-- tenant_ledger_entries; payment_method/proof_url/payer_note/review_* di
-- billing_orders) SENGAJA tidak di-drop — sebagian masih dipakai kode dan aman
-- dibiarkan bernilai default.

-- 1) Buang metode pembayaran platform-managed yang ter-seed ke tenant.
DELETE FROM tenant_payment_methods WHERE code = 'bookinaja_qris_static';

-- 2) Drop tabel-tabel khusus QRIS Bookinaja (urutan aman thd FK; CASCADE untuk
--    indeks/constraint turunan).
DROP TABLE IF EXISTS tenant_balance_withdrawal_allocations CASCADE;
DROP TABLE IF EXISTS tenant_balance_withdrawals CASCADE;
DROP TABLE IF EXISTS platform_payment_reconciliations CASCADE;
DROP TABLE IF EXISTS qris_financial_audit_events CASCADE;
DROP TABLE IF EXISTS qris_notification_outbox CASCADE;
DROP TABLE IF EXISTS tenant_qris_autowithdraw CASCADE;
DROP TABLE IF EXISTS tenant_qris_service_consents CASCADE;
DROP TABLE IF EXISTS qris_service_terms CASCADE;

-- 3) Langganan: aktifkan gateway (Xendit) produksi + jadikan Xendit gateway aktif.
INSERT INTO platform_feature_settings (key, value_json, updated_at)
VALUES ('subscription_payment', '{"gateway_enabled": true, "gateway_is_sandbox": false}', NOW())
ON CONFLICT (key) DO UPDATE
SET value_json = '{"gateway_enabled": true, "gateway_is_sandbox": false}', updated_at = NOW();

INSERT INTO platform_feature_settings (key, value_json, updated_at)
VALUES ('payment_gateway', '{"active": "xendit"}', NOW())
ON CONFLICT (key) DO UPDATE
SET value_json = jsonb_set(COALESCE(platform_feature_settings.value_json, '{}'::jsonb), '{active}', '"xendit"'), updated_at = NOW();

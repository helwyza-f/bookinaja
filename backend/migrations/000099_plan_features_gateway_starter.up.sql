-- =============================================================================
-- MIGRATION: 000099_plan_features_gateway_starter.up.sql
-- DESCRIPTION: Pindahkan gateway pembayaran otomatis ke plan Starter pada matrix
--   fitur yang TERSIMPAN di DB (platform_feature_settings key 'plan_features').
--   Default kode sudah dipindah, tapi override DB menang — jadi baris tersimpan
--   perlu ditambal agar Starter benar-benar dapat 'payment_method_management'.
--   Idempoten: hanya menambah bila belum ada. Pro/Scale sudah punya (superset).
-- =============================================================================

UPDATE platform_feature_settings
SET value_json = jsonb_set(
      value_json,
      '{plans,starter}',
      (value_json #> '{plans,starter}') || '["payment_method_management"]'::jsonb
    ),
    updated_at = NOW()
WHERE key = 'plan_features'
  AND value_json #> '{plans,starter}' IS NOT NULL
  AND NOT ((value_json #> '{plans,starter}') @> '["payment_method_management"]'::jsonb);

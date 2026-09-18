-- =============================================================================
-- MIGRATION: 000099_plan_features_gateway_starter.down.sql
-- DESCRIPTION: Cabut 'payment_method_management' dari plan Starter di matrix
--   fitur tersimpan (kembalikan ke gateway-di-Pro). Pro/Scale tak disentuh.
-- =============================================================================

UPDATE platform_feature_settings
SET value_json = jsonb_set(
      value_json,
      '{plans,starter}',
      COALESCE(
        (
          SELECT jsonb_agg(e)
          FROM jsonb_array_elements_text(value_json #> '{plans,starter}') AS e
          WHERE e <> 'payment_method_management'
        ),
        '[]'::jsonb
      )
    ),
    updated_at = NOW()
WHERE key = 'plan_features'
  AND (value_json #> '{plans,starter}') @> '["payment_method_management"]'::jsonb;

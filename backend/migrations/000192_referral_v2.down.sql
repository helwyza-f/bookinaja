UPDATE tenants t SET referral_code = a.code
FROM referral_code_aliases a
WHERE a.tenant_id = t.id AND a.reason = 'legacy' AND COALESCE(t.referral_code, '') = '';
DROP TABLE IF EXISTS referral_credits;
DROP TABLE IF EXISTS referral_attributions;
DROP TABLE IF EXISTS referral_code_aliases;

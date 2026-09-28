-- =============================================================================
-- MIGRATION: 000130_membership_fase2.down.sql
-- Membatalkan skema membership Fase 2 (drop terurut: anak → induk).
-- =============================================================================

DROP TABLE IF EXISTS tenant_membership_ledger;
DROP TABLE IF EXISTS tenant_membership_wallets;
DROP TABLE IF EXISTS tenant_customer_memberships;
DROP TABLE IF EXISTS tenant_membership_programs;

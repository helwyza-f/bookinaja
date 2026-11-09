-- =============================================================================
-- MIGRATION: 000160_discover_listed.up.sql
-- DESCRIPTION: Tampil di Jelajah Bookinaja (direktori/discover/sitemap) terpisah
--              dari is_published. false = "unlisted": halaman & link booking
--              tetap jalan bila dibuka langsung (IG/WA), tapi tak muncul di
--              Jelajah & diberi noindex. Default true (perilaku lama).
-- =============================================================================

ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS discover_listed BOOLEAN NOT NULL DEFAULT true;

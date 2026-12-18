-- =============================================================================
-- MIGRATION: 000210_leads_national.up.sql
-- DESCRIPTION: Data lead hasil scraping skala nasional (Google Maps dkk):
--              provinsi, rating, jumlah ulasan, link Maps, website.
-- =============================================================================
ALTER TABLE leads
    ADD COLUMN IF NOT EXISTS province     VARCHAR(64)  NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS rating       REAL         NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS review_count INTEGER      NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS maps_url     TEXT         NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS website      TEXT         NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_leads_province ON leads (province);

-- Attribution akuisisi (first-party) untuk akun bisnis: dari mana owner datang
-- saat daftar (UTM iklan Meta, referrer, halaman landing). Dipakai menjawab
-- "iklan/campaign mana yang menghasilkan tenant" via query first-party sendiri.
ALTER TABLE accounts
    ADD COLUMN IF NOT EXISTS utm_source            VARCHAR(200) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS utm_medium            VARCHAR(200) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS utm_campaign          VARCHAR(200) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS utm_content           VARCHAR(200) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS utm_term              VARCHAR(200) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS acquisition_referrer  TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS acquisition_landing   VARCHAR(300) NOT NULL DEFAULT '';

-- Analitik per campaign/content (mis. GROUP BY utm_campaign, utm_content).
CREATE INDEX IF NOT EXISTS idx_accounts_utm_campaign ON accounts(utm_campaign) WHERE utm_campaign <> '';

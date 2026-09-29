-- Perkaya leads (calon merchant) untuk CRM sales Bookinaja Fase 1:
-- tampung data hasil riset (kategori, mode, wilayah, fit, use case, sumber URL)
-- + kolom dedup nomor ternormalisasi + jejak batch import.

ALTER TABLE leads
    ADD COLUMN IF NOT EXISTS business_category VARCHAR(80)  NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS app_mode          VARCHAR(16)  NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS city              VARCHAR(80)  NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS area              VARCHAR(120) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS fit               VARCHAR(8)   NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS priority          VARCHAR(16)  NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS use_case          TEXT         NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS source_url        TEXT         NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS import_batch_id   UUID,
    ADD COLUMN IF NOT EXISTS phone_norm        VARCHAR(20)  NOT NULL DEFAULT '';

-- fit/priority pakai domain terbatas (kosong = belum dinilai).
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_fit_check;
ALTER TABLE leads ADD CONSTRAINT leads_fit_check
    CHECK (fit IN ('', 'high', 'medium', 'low'));
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_priority_check;
ALTER TABLE leads ADD CONSTRAINT leads_priority_check
    CHECK (priority IN ('', 'prioritize', 'research', 'nurture'));

-- tambah sumber 'import' ke domain source.
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_source_check;
ALTER TABLE leads ADD CONSTRAINT leads_source_check
    CHECK (source IN ('whatsapp', 'landing', 'referral', 'manual', 'import', 'other'));

-- Backfill phone_norm untuk baris lama (0.. -> 62..; buang non-digit).
UPDATE leads
SET phone_norm = CASE
        WHEN regexp_replace(phone, '\D', '', 'g') = '' THEN ''
        WHEN left(regexp_replace(phone, '\D', '', 'g'), 1) = '0'
            THEN '62' || substr(regexp_replace(phone, '\D', '', 'g'), 2)
        ELSE regexp_replace(phone, '\D', '', 'g')
    END
WHERE phone_norm = '';

-- Dedup nomor secara global (abaikan yang kosong). Bila ada duplikat lama,
-- indeks unik gagal dibuat; itu sinyal perlu bersih-bersih manual dulu.
CREATE UNIQUE INDEX IF NOT EXISTS ux_leads_phone_norm
    ON leads (phone_norm) WHERE phone_norm <> '';

-- Indeks untuk worklist (filter wilayah + fit + stage).
CREATE INDEX IF NOT EXISTS idx_leads_worklist ON leads (city, fit, stage);
CREATE INDEX IF NOT EXISTS idx_leads_import_batch ON leads (import_batch_id);

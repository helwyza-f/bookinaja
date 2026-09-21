-- T&C QRIS Bookinaja: simpan isi teks langsung (bisa diedit di admin), bukan
-- hanya URL dokumen. content_hash diturunkan dari teks oleh backend.
ALTER TABLE qris_service_terms
    ADD COLUMN IF NOT EXISTS content_text TEXT NOT NULL DEFAULT '';

ALTER TABLE qris_service_terms
    ALTER COLUMN content_hash SET DEFAULT '';

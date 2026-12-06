-- Kembalikan ke unique global (catatan: akan gagal bila sudah ada >1 users
-- dengan google_subject sama - konsekuensi model account-first).
DROP INDEX IF EXISTS uniq_users_tenant_google_subject;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_users_google_subject
    ON users (google_subject)
    WHERE google_subject IS NOT NULL AND BTRIM(google_subject) <> '';

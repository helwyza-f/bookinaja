-- FIX: tak bisa membuat workspace KEDUA dengan akun Google.
--
-- uniq_users_google_subject (migrasi 000045) memaksa google_subject UNIK secara
-- GLOBAL di tabel users. Itu benar di model lama (1 identitas Google = 1 user =
-- 1 tenant). Tapi sejak model account-first (000048), satu account (satu
-- google_subject) boleh memiliki BANYAK workspace, dan tiap workspace membuat
-- baris users (admin per-tenant) yang menyalin google_subject account. Workspace
-- kedua → google_subject sama → langgar unique global → create gagal (dipetakan
-- keliru jadi "slug sudah dipakai").
--
-- Perbaikan: uniknya cukup PER-TENANT (satu owner-Google per tenant), bukan
-- global. Sumber kebenaran identitas Google tetap di accounts.google_subject
-- (yang punya unique-nya sendiri, benar).
DROP INDEX IF EXISTS uniq_users_google_subject;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_users_tenant_google_subject
    ON users (tenant_id, google_subject)
    WHERE google_subject IS NOT NULL AND BTRIM(google_subject) <> '';

-- Refresh token durable untuk sesi mobile (account staff & customer). Access
-- token tetap JWT stateless berumur pendek; refresh token opaque (acak),
-- disimpan HANYA sebagai hash SHA-256 sehingga bocornya isi tabel tak bisa
-- dipakai login. Mendukung rotasi (tiap refresh menerbitkan token baru dalam
-- satu `family`) + deteksi reuse (token yang sudah dirotasi tapi dipakai lagi
-- => seluruh family dicabut). subject_type menyisakan ruang untuk 'user'
-- (token tenant web) di kemudian hari.
CREATE TABLE IF NOT EXISTS refresh_tokens (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subject_type   TEXT NOT NULL,               -- 'account' | 'customer' | 'user'
    subject_id     UUID NOT NULL,
    tenant_id      UUID,                          -- null untuk account
    tenant_slug    TEXT NOT NULL DEFAULT '',      -- konteks customer (bila ada)
    role           TEXT NOT NULL DEFAULT '',
    token_hash     TEXT NOT NULL,                 -- sha256 hex dari token acak
    family_id      UUID NOT NULL,                 -- satu rantai rotasi per login
    parent_id      UUID,                          -- token sebelumnya dalam rantai
    issued_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at     TIMESTAMPTZ NOT NULL,
    last_used_at   TIMESTAMPTZ,
    revoked_at     TIMESTAMPTZ,
    revoked_reason TEXT,
    user_agent     TEXT NOT NULL DEFAULT '',
    ip             TEXT NOT NULL DEFAULT ''
);

-- Lookup utama saat /auth/refresh: cari token by hash.
CREATE UNIQUE INDEX IF NOT EXISTS ux_refresh_tokens_hash ON refresh_tokens (token_hash);
-- Cabut semua sesi aktif satu subjek (ganti password / hapus akun).
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_subject_active
    ON refresh_tokens (subject_type, subject_id) WHERE revoked_at IS NULL;
-- Deteksi reuse mencabut seluruh family sekaligus.
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family ON refresh_tokens (family_id);
-- Pembersihan berkala token kedaluwarsa.
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expiry
    ON refresh_tokens (expires_at) WHERE revoked_at IS NULL;

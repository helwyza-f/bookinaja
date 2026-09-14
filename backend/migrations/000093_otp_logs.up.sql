-- =============================================================================
-- MIGRATION: 000093_otp_logs.up.sql
-- DESCRIPTION: Audit trail pengiriman OTP (WhatsApp/Fonnte). OTP code tetap di
-- Redis (ephemeral); tabel ini hanya menyimpan metadata pengiriman untuk audit,
-- observability, dan anti-abuse — TIDAK menyimpan kode OTP.
-- =============================================================================

CREATE TABLE IF NOT EXISTS otp_logs (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    channel      VARCHAR(16)  NOT NULL DEFAULT 'whatsapp',
    scope        VARCHAR(32)  NOT NULL DEFAULT 'auth',       -- auth | reset-password | change-phone | ...
    phone        VARCHAR(32)  NOT NULL DEFAULT '',
    recipient    VARCHAR(128) NOT NULL DEFAULT '',           -- nama penerima bila ada
    status       VARCHAR(16)  NOT NULL DEFAULT 'sent',       -- sent | failed
    error_message TEXT        NOT NULL DEFAULT '',
    created_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_otp_logs_created_at ON otp_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_logs_phone ON otp_logs (phone, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_logs_status ON otp_logs (status, created_at DESC);

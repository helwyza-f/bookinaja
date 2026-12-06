-- =============================================================================
-- MIGRATION: 000161_tenant_wa_sender.up.sql
-- DESCRIPTION: Nomor WhatsApp pengirim per tenant. Notifikasi booking ke
--              pelanggan dikirim dari nomor tenant bila terhubung; selain itu
--              (atau bila gagal) fallback ke nomor platform. provider:
--              'fonnte' (device Fonnte per tenant, scan QR) - 'waba' disiapkan
--              utk Embedded Signup (Tech Provider) nanti.
-- =============================================================================

CREATE TABLE IF NOT EXISTS tenant_wa_sender (
    tenant_id      UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    provider       TEXT        NOT NULL DEFAULT 'fonnte',
    device_number  TEXT        NOT NULL DEFAULT '',
    token_enc      BYTEA,
    status         TEXT        NOT NULL DEFAULT 'pending', -- pending | connected | disconnected
    enabled        BOOLEAN     NOT NULL DEFAULT true,
    last_error     TEXT        NOT NULL DEFAULT '',
    connected_at   TIMESTAMPTZ,
    last_checked_at TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

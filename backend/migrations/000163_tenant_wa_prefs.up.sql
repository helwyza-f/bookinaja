-- Preferensi notifikasi WhatsApp per tenant. customer_auto_notif=false →
-- pesan WA otomatis ke pelanggan (konfirmasi booking, pengingat, sesi dimulai,
-- info pembayaran) tidak dikirim. Kirim nota manual & broadcast tetap jalan.
CREATE TABLE IF NOT EXISTS tenant_wa_prefs (
    tenant_id            UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    customer_auto_notif  BOOLEAN     NOT NULL DEFAULT true,
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

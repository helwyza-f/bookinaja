-- Log pengiriman OTP via WABA. Dipakai untuk cap harian agar biaya kategori
-- authentication (selalu berbayar) terkendali; di atas cap → fallback Fonnte.
-- Counter di DB (bukan memori) supaya cap tetap benar di deploy blue-green
-- (2 instance berbagi hitungan yang sama).
CREATE TABLE IF NOT EXISTS whatsapp_otp_log (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id    UUID REFERENCES whatsapp_accounts(id) ON DELETE SET NULL,
    phone         VARCHAR(32) NOT NULL DEFAULT '',
    wa_message_id VARCHAR(128) NOT NULL DEFAULT '',
    status        VARCHAR(16) NOT NULL DEFAULT 'sent', -- sent | failed
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index untuk hitung cepat "OTP terkirim hari ini".
CREATE INDEX IF NOT EXISTS idx_wa_otp_log_created ON whatsapp_otp_log(created_at);

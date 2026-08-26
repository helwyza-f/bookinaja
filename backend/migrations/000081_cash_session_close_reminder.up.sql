-- Penanda pengingat tutup buku harian sudah dikirim untuk sesi kas ini, agar
-- scheduler tak mengirim notifikasi dobel setiap menit.
ALTER TABLE cash_sessions
    ADD COLUMN IF NOT EXISTS close_reminder_sent_at TIMESTAMPTZ;

-- Awareness loyalti: tandai baris ledger yang notifikasinya sudah dikirim ke
-- customer, agar Flush idempoten (tak dobel notif saat earn dipicu di beberapa
-- titik: settle + completed). NULL = belum dinotifikasi.
ALTER TABLE loyalty_ledger ADD COLUMN notified_at TIMESTAMPTZ;

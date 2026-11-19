-- Urutan rincian booking = urutan item ditambahkan (sebelumnya tak ada jejak waktu).
ALTER TABLE booking_options ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

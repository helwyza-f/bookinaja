-- Pesan/request khusus dari customer saat membuat booking (opsional).
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS customer_note TEXT NULL;

-- Konfig alur bayar self-order (dine-in/takeaway) per tenant:
--   'pay_first'  = customer bayar saat memesan (default)
--   'pay_later'  = customer pesan dulu, bayar belakangan
-- Terpisah dari status penyiapan (fulfillment). Order self-order baru "completed"
-- saat Lunas DAN Siap, apa pun timing-nya - timing hanya mengatur kapan customer
-- diarahkan membayar di aplikasi.
ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS self_order_payment_timing TEXT NOT NULL DEFAULT 'pay_first';

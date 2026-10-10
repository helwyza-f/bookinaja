-- Kapabilitas self-order eksplisit (opt-in). NULL = ikuti default kategori
-- (offersSelfOrder: F&B atau kategori ber-tempat-duduk). true/false = override
-- manual owner, sehingga bisnis non-default (mis. bengkel yg jual kopi) bisa
-- mengaktifkan, dan F&B bisa menonaktifkan.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS self_order_enabled BOOLEAN;

-- Status penyiapan (fulfillment) order menu self-order (dine-in/takeaway).
-- Terpisah dari status pembayaran: menandai progres dapur/kasir yang dilihat
-- customer secara live. Tahap: placed (Diterima) → preparing (Disiapkan) →
-- ready (Siap). Order yang ditutup/selesai memakai status order (completed).
-- Default 'placed' agar order lama tampil "Diterima".
ALTER TABLE sales_orders
    ADD COLUMN IF NOT EXISTS fulfillment_status TEXT NOT NULL DEFAULT 'placed';

-- Lane dapur/kasir sering memfilter order yang masih perlu disiapkan.
CREATE INDEX IF NOT EXISTS idx_sales_orders_fulfillment
    ON sales_orders (tenant_id, fulfillment_status)
    WHERE fulfillment_status IN ('placed', 'preparing');

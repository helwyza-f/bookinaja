-- Pesan di Meja (self-order dine-in): konsep "meja" per tenant + penanda asal
-- order. Satu baris per meja; qr_token acak & unik di-encode ke QR meja.
-- sales_orders diperluas: table_id (meja asal), table_label (snapshot label saat
-- order dibuat, tahan terhadap rename/hapus meja), channel ('dinein' | 'kasir').

CREATE TABLE IF NOT EXISTS tenant_tables (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    label VARCHAR(60) NOT NULL,
    qr_token VARCHAR(64) NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tenant_tables_tenant
    ON tenant_tables (tenant_id, is_active);

ALTER TABLE sales_orders
    ADD COLUMN IF NOT EXISTS table_id UUID REFERENCES tenant_tables(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS table_label VARCHAR(60) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS channel VARCHAR(16) NOT NULL DEFAULT 'kasir';

CREATE INDEX IF NOT EXISTS idx_sales_orders_channel
    ON sales_orders (tenant_id, channel, created_at DESC);

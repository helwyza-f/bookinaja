-- Ulasan customer terhadap tenant. Hanya boleh dibuat setelah booking selesai
-- (divalidasi di service). Satu ulasan per booking.
CREATE TABLE IF NOT EXISTS tenant_reviews (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    booking_id  UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    rating      SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment     TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (booking_id)
);

CREATE INDEX IF NOT EXISTS idx_tenant_reviews_tenant ON tenant_reviews (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tenant_reviews_customer ON tenant_reviews (customer_id);

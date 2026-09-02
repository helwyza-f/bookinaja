-- Discoverability "Makan di tempat" (Fase 2 Pesan di Meja). Terpisah dari
-- is_published (yang untuk tayang booking): fnb_published menandai tenant opt-in
-- muncul di feed dine-in customer. Default false — fitur opt-in.
ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS fnb_published BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_tenants_fnb_published
    ON tenants (fnb_published)
    WHERE fnb_published = TRUE;

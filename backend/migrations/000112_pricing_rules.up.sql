-- Aturan harga fleksibel (fitur Pro: pricing_rules_flexible). v1: berbasis waktu
-- (hari + rentang jam), cakupan semua unit / per-resource, efek persen atau
-- nominal. Diterapkan pada harga booking SEBELUM promo. Enforcement dorman:
-- engine hanya menerapkan bila plan tenant punya fitur (dicek di service).
CREATE TABLE IF NOT EXISTS pricing_rules (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name         VARCHAR(120) NOT NULL,
    active       BOOLEAN NOT NULL DEFAULT TRUE,
    priority     INT NOT NULL DEFAULT 0,
    -- cakupan: 'all' | 'resource'
    scope        VARCHAR(20) NOT NULL DEFAULT 'all',
    resource_id  UUID REFERENCES resources(id) ON DELETE CASCADE,
    -- kondisi waktu (dalam timezone tenant, dievaluasi di engine)
    days         SMALLINT[] NOT NULL DEFAULT '{}', -- 0=Min..6=Sab; kosong = semua hari
    start_minute INT NOT NULL DEFAULT 0,           -- menit-of-day mulai (0..1439)
    end_minute   INT NOT NULL DEFAULT 1440,        -- menit-of-day selesai (eksklusif)
    -- efek: 'percent' (efek_value % dari subtotal) | 'amount' (Rp). Positif=naik,
    -- negatif=turun. Contoh happy hour: percent -20.
    effect_type  VARCHAR(12) NOT NULL DEFAULT 'percent',
    effect_value NUMERIC(12,2) NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pricing_rules_tenant_active
    ON pricing_rules(tenant_id, active);

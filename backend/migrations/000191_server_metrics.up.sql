-- Pemantauan VPS (diambil API tiap 5 menit): RAM, swap, CPU, load, disk.
-- bucket = waktu dibulatkan ke 5 menit; UNIQUE agar instance blue/green yang
-- sempat jalan bersamaan tak menulis sampel ganda.
CREATE TABLE IF NOT EXISTS server_metrics (
    id BIGSERIAL PRIMARY KEY,
    bucket TIMESTAMPTZ NOT NULL UNIQUE,
    sampled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    cpu_count INT NOT NULL DEFAULT 0,
    cpu_pct NUMERIC(5,1) NOT NULL DEFAULT 0,
    load1 NUMERIC(6,2) NOT NULL DEFAULT 0,
    load5 NUMERIC(6,2) NOT NULL DEFAULT 0,
    mem_total_mb INT NOT NULL DEFAULT 0,
    mem_available_mb INT NOT NULL DEFAULT 0,
    swap_used_mb INT NOT NULL DEFAULT 0,
    disk_total_gb NUMERIC(8,1) NOT NULL DEFAULT 0,
    disk_used_pct NUMERIC(5,1) NOT NULL DEFAULT 0
);

-- Riwayat peringatan (ambang terlewati) yang dikirim ke grup ops.
CREATE TABLE IF NOT EXISTS server_alerts (
    id BIGSERIAL PRIMARY KEY,
    metric TEXT NOT NULL,
    value NUMERIC(10,2) NOT NULL,
    threshold NUMERIC(10,2) NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_server_alerts_metric_created ON server_alerts (metric, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_server_alerts_created ON server_alerts (created_at DESC);

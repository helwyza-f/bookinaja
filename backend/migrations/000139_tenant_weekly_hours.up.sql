-- Jadwal operasional per-hari + pengecualian tanggal (hari libur).
-- tenants.open_time/close_time/is_24h TETAP ada sebagai fallback/default.
-- Prioritas resolusi window: date_override > weekly_hours[weekday] > tenants.

-- Jadwal mingguan. weekday: 0=Minggu .. 6=Sabtu (ikut Go time.Weekday & pricing engine).
CREATE TABLE IF NOT EXISTS tenant_weekly_hours (
  tenant_id  UUID    NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  weekday    SMALLINT NOT NULL,
  is_closed  BOOLEAN NOT NULL DEFAULT FALSE,
  is_24h     BOOLEAN NOT NULL DEFAULT FALSE,
  open_time  TIME,
  close_time TIME,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, weekday),
  CONSTRAINT tenant_weekly_hours_weekday_check CHECK (weekday BETWEEN 0 AND 6)
);

-- Pengecualian tanggal spesifik (libur nasional, event, maintenance).
CREATE TABLE IF NOT EXISTS tenant_date_overrides (
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  on_date    DATE NOT NULL,
  is_closed  BOOLEAN NOT NULL DEFAULT TRUE,
  is_24h     BOOLEAN NOT NULL DEFAULT FALSE,
  open_time  TIME,
  close_time TIME,
  note       TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, on_date)
);

CREATE INDEX IF NOT EXISTS tenant_date_overrides_tenant_date_idx
  ON tenant_date_overrides (tenant_id, on_date);

-- Backfill: 7 baris mingguan per tenant dari jam global lama (tidak tutup).
-- open_time/close_time lama bertipe VARCHAR; cast aman dgn fallback.
INSERT INTO tenant_weekly_hours (tenant_id, weekday, is_closed, is_24h, open_time, close_time)
SELECT
  t.id,
  d.weekday,
  FALSE,
  COALESCE(t.is_24h, FALSE),
  COALESCE(NULLIF(BTRIM(t.open_time), ''), '09:00')::time,
  COALESCE(NULLIF(BTRIM(t.close_time), ''), '22:00')::time
FROM tenants t
CROSS JOIN (SELECT generate_series(0, 6) AS weekday) d
ON CONFLICT (tenant_id, weekday) DO NOTHING;

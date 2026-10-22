-- BOGO beneran (blocker GOR/sport-center): "beli 1 lapangan GRATIS 1 di jam sama".
-- Jalur A — promo lintas-booking: tiap booking tetap 1 lapangan/1 transaksi, tapi
-- di antara booking customer yg sama pada (tanggal + jam mulai + durasi) yang sama
-- dalam window promo → tiap (buy+get) lapangan, `get` lapangan terakhir GRATIS.
-- buy=1,get=1 → ke-1 bayar, ke-2 gratis, dst. Mesin pairing ada di service.

CREATE TABLE IF NOT EXISTS bogo_promos (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name         VARCHAR(120) NOT NULL,
  active       BOOLEAN NOT NULL DEFAULT TRUE,
  priority     INTEGER NOT NULL DEFAULT 0,
  days         SMALLINT[] NOT NULL DEFAULT '{}', -- 0=Min..6=Sab; kosong = setiap hari
  start_minute INTEGER NOT NULL DEFAULT 0,       -- 0..1440 (menit sejak 00:00)
  end_minute   INTEGER NOT NULL DEFAULT 1440,
  buy_qty      INTEGER NOT NULL DEFAULT 1,
  get_qty      INTEGER NOT NULL DEFAULT 1,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT bogo_promos_window_check CHECK (
    start_minute >= 0 AND start_minute < 1440 AND
    end_minute > 0 AND end_minute <= 1440 AND end_minute <> start_minute
  ),
  CONSTRAINT bogo_promos_qty_check CHECK (buy_qty >= 1 AND get_qty >= 1)
);

CREATE INDEX IF NOT EXISTS bogo_promos_tenant_active_idx
  ON bogo_promos (tenant_id, active);

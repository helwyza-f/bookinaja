-- Inventory & Stock Opname — Fase 1 (simple per-item stock).
-- Opt-in per tenant + per item; ledger-based (stock_movements), cache stock_qty.
-- Katalog = fnb_items (katalog jualan tunggal). Resource dikecualikan.

-- 1) Setelan modul per tenant (mirror pola cash drawer).
ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS inventory_enabled           boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS inventory_allow_negative    boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS inventory_auto_out_of_stock boolean NOT NULL DEFAULT false;

-- 2) Dimensi katalog + stok pada fnb_items.
ALTER TABLE fnb_items
    ADD COLUMN IF NOT EXISTS kind                varchar(16)   NOT NULL DEFAULT 'other',
    ADD COLUMN IF NOT EXISTS sku                 varchar(64),
    ADD COLUMN IF NOT EXISTS unit                varchar(16)   NOT NULL DEFAULT 'pcs',
    ADD COLUMN IF NOT EXISTS track_stock         boolean       NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS stock_qty           numeric(14,3) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS low_stock_threshold numeric(14,3),
    ADD COLUMN IF NOT EXISTS cost_price          numeric(14,2) NOT NULL DEFAULT 0;

-- SKU unik per tenant BILA diisi.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_fnb_items_tenant_sku
    ON fnb_items (tenant_id, sku) WHERE sku IS NOT NULL AND sku <> '';
-- Alert stok menipis (item terlacak + punya ambang).
CREATE INDEX IF NOT EXISTS idx_fnb_items_low_stock
    ON fnb_items (tenant_id) WHERE track_stock AND low_stock_threshold IS NOT NULL;

-- 3) Ledger mutasi stok (sumber kebenaran; stock_qty = cache SUM(delta)).
CREATE TABLE IF NOT EXISTS stock_movements (
    id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    item_id       uuid NOT NULL REFERENCES fnb_items(id) ON DELETE CASCADE,
    delta         numeric(14,3) NOT NULL,          -- + masuk / - keluar
    reason        varchar(24) NOT NULL,            -- restock|sale|void_return|opname_adjust|waste|manual
    ref_type      varchar(24),                     -- sales_order|fnb_order|booking|opname|null
    ref_id        uuid,
    unit_cost     numeric(14,2),                   -- utk valuasi (Fase 3)
    note          text NOT NULL DEFAULT '',
    actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    actor_name    text NOT NULL DEFAULT '',
    created_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT stock_movements_reason_check
        CHECK (reason IN ('restock','sale','void_return','opname_adjust','waste','manual'))
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_item
    ON stock_movements (tenant_id, item_id, created_at DESC);
-- Idempotensi: satu (ref_type, ref_id, item, reason) hanya sekali (anti dobel-kurang).
CREATE UNIQUE INDEX IF NOT EXISTS uniq_stock_movements_ref
    ON stock_movements (tenant_id, ref_type, ref_id, item_id, reason)
    WHERE ref_id IS NOT NULL;

-- 4) Sesi stock opname (mirror cash session; selisih = variance).
CREATE TABLE IF NOT EXISTS stock_opname_sessions (
    id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    status          varchar(12) NOT NULL DEFAULT 'open',  -- open|closed|cancelled
    started_by      uuid REFERENCES users(id) ON DELETE SET NULL,
    started_by_name text NOT NULL DEFAULT '',
    started_at      timestamptz NOT NULL DEFAULT now(),
    closed_by       uuid REFERENCES users(id) ON DELETE SET NULL,
    closed_by_name  text NOT NULL DEFAULT '',
    closed_at       timestamptz,
    note            text NOT NULL DEFAULT '',
    CONSTRAINT stock_opname_status_check CHECK (status IN ('open','closed','cancelled'))
);
-- Maks 1 sesi opname 'open' per tenant.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_opname_open_per_tenant
    ON stock_opname_sessions (tenant_id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS stock_opname_lines (
    id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id  uuid NOT NULL REFERENCES stock_opname_sessions(id) ON DELETE CASCADE,
    item_id     uuid NOT NULL REFERENCES fnb_items(id) ON DELETE CASCADE,
    system_qty  numeric(14,3) NOT NULL,     -- snapshot stok saat baris diinput
    counted_qty numeric(14,3),              -- fisik (diisi staf); NULL = belum
    variance    numeric(14,3),              -- diisi saat tutup: counted - stok live
    note        text NOT NULL DEFAULT '',
    UNIQUE (session_id, item_id)
);

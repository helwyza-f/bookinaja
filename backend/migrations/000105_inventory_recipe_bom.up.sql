-- Inventory Fase 2 — Resep / Bahan Baku (BOM).
-- Bahan baku = baris fnb_items dgn is_sellable=false (kind='ingredient'),
-- disembunyikan dari katalog kasir/etalase. Menu ber-resep memotong bahan baku
-- (bukan stok item jual) saat terjual. Reuse mesin Fase 1 (stock_movements).

-- 1) Flag jual pada fnb_items. Bahan baku murni = is_sellable=false.
ALTER TABLE fnb_items
    ADD COLUMN IF NOT EXISTS is_sellable boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_fnb_items_sellable
    ON fnb_items (tenant_id) WHERE is_sellable;

-- 2) Resep per item jual (1 item = maksimum 1 resep).
CREATE TABLE IF NOT EXISTS recipes (
    id         uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    item_id    uuid NOT NULL REFERENCES fnb_items(id) ON DELETE CASCADE,
    is_active  boolean NOT NULL DEFAULT true,
    yield_qty  numeric(14,3) NOT NULL DEFAULT 1,
    note       text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, item_id)
);

-- 3) Baris resep: bahan + qty per porsi (yield).
CREATE TABLE IF NOT EXISTS recipe_lines (
    id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    recipe_id     uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    ingredient_id uuid NOT NULL REFERENCES fnb_items(id) ON DELETE RESTRICT,
    qty           numeric(14,3) NOT NULL CHECK (qty > 0),
    unit          varchar(16) NOT NULL,
    note          text NOT NULL DEFAULT '',
    UNIQUE (recipe_id, ingredient_id)
);

CREATE INDEX IF NOT EXISTS idx_recipe_lines_ingredient
    ON recipe_lines (ingredient_id);

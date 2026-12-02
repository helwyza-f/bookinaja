-- Opsi bersama menu (Fase 1 varian hibrida): grup opsi milik tenant (mis. Wadah:
-- Gelas/Cup +2.750) yang dipasang ke menu tertentu ATAU satu kategori, dengan
-- pengecualian per menu. Pilihan + harganya di-snapshot ke
-- sales_order_items.metadata.options saat order dibuat (harga dihitung server).
CREATE TABLE IF NOT EXISTS option_groups (
    id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        varchar(80) NOT NULL,
    required    boolean NOT NULL DEFAULT false,
    max_select  integer NOT NULL DEFAULT 1 CHECK (max_select >= 0), -- 0 = tanpa batas
    sort_order  integer NOT NULL DEFAULT 0,
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_option_groups_tenant ON option_groups (tenant_id);

CREATE TABLE IF NOT EXISTS option_choices (
    id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    group_id    uuid NOT NULL REFERENCES option_groups(id) ON DELETE CASCADE,
    name        varchar(80) NOT NULL,
    price_delta numeric(14,2) NOT NULL DEFAULT 0 CHECK (price_delta >= 0),
    is_default  boolean NOT NULL DEFAULT false,
    sort_order  integer NOT NULL DEFAULT 0,
    is_active   boolean NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS idx_option_choices_group ON option_choices (group_id);

-- Pemasangan: ke satu menu (fnb_item_id) ATAU satu kategori. exclude=true hanya
-- utk baris menu → lepaskan grup dari menu itu walau kategorinya terpasang.
CREATE TABLE IF NOT EXISTS option_group_links (
    id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    group_id    uuid NOT NULL REFERENCES option_groups(id) ON DELETE CASCADE,
    fnb_item_id uuid REFERENCES fnb_items(id) ON DELETE CASCADE,
    category    varchar(100),
    exclude     boolean NOT NULL DEFAULT false,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CHECK ((fnb_item_id IS NULL) <> (category IS NULL)),
    CHECK (NOT exclude OR fnb_item_id IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_option_links_item ON option_group_links (group_id, fnb_item_id) WHERE fnb_item_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uniq_option_links_cat ON option_group_links (group_id, lower(category)) WHERE category IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_option_links_tenant ON option_group_links (tenant_id);

-- Varian per menu (varian hibrida Fase 3). Tiap varian = satu baris fnb_items
-- (harga, stok, resep, potong stok & opname pakai mesin yg sudah ada), ditautkan
-- ke menu induk di sini. Menu induk sendiri juga punya baris (variant_item_id =
-- parent_item_id) = varian default (mis. "Reguler") → riwayat/stok/resep lama
-- utuh & klien lama yg memesan induk otomatis dapat varian default.
-- Kolom fnb_items TIDAK diubah (aman utk SELECT * saat swap blue-green).
CREATE TABLE IF NOT EXISTS fnb_item_variants (
    variant_item_id uuid PRIMARY KEY REFERENCES fnb_items(id) ON DELETE CASCADE,
    parent_item_id  uuid NOT NULL REFERENCES fnb_items(id) ON DELETE CASCADE,
    tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name            varchar(60) NOT NULL,
    sort_order      integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_fnb_item_variants_parent ON fnb_item_variants (parent_item_id);
CREATE INDEX IF NOT EXISTS idx_fnb_item_variants_tenant ON fnb_item_variants (tenant_id);

-- Harga khusus pilihan opsi utk satu menu (mis. Cup di menu 1L = +0).
CREATE TABLE IF NOT EXISTS option_choice_overrides (
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    fnb_item_id uuid NOT NULL REFERENCES fnb_items(id) ON DELETE CASCADE,
    choice_id   uuid NOT NULL REFERENCES option_choices(id) ON DELETE CASCADE,
    price_delta numeric(14,2) NOT NULL CHECK (price_delta >= 0),
    PRIMARY KEY (fnb_item_id, choice_id)
);
CREATE INDEX IF NOT EXISTS idx_option_choice_overrides_tenant ON option_choice_overrides (tenant_id);

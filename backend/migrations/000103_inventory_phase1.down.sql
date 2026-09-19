-- Rollback inventory Fase 1. PERINGATAN: data stok (ledger + opname) hilang.
DROP TABLE IF EXISTS stock_opname_lines;
DROP TABLE IF EXISTS stock_opname_sessions;
DROP TABLE IF EXISTS stock_movements;

DROP INDEX IF EXISTS idx_fnb_items_low_stock;
DROP INDEX IF EXISTS uniq_fnb_items_tenant_sku;
ALTER TABLE fnb_items
    DROP COLUMN IF EXISTS kind,
    DROP COLUMN IF EXISTS sku,
    DROP COLUMN IF EXISTS unit,
    DROP COLUMN IF EXISTS track_stock,
    DROP COLUMN IF EXISTS stock_qty,
    DROP COLUMN IF EXISTS low_stock_threshold,
    DROP COLUMN IF EXISTS cost_price;

ALTER TABLE tenants
    DROP COLUMN IF EXISTS inventory_enabled,
    DROP COLUMN IF EXISTS inventory_allow_negative,
    DROP COLUMN IF EXISTS inventory_auto_out_of_stock;

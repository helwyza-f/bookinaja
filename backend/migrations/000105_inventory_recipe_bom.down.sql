-- Rollback Fase 2 (BOM). Bahan baku (fnb_items is_sellable=false) tetap tinggal;
-- owner bisa menghapusnya manual bila perlu.
DROP TABLE IF EXISTS recipe_lines;
DROP TABLE IF EXISTS recipes;
DROP INDEX IF EXISTS idx_fnb_items_sellable;
ALTER TABLE fnb_items DROP COLUMN IF EXISTS is_sellable;

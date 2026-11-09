-- Asal baris pengeluaran. 'inventory_restock' = pembelian stok yang dicatat
-- dari restock modul Stok (tautan: stock_movements.ref_type='purchase',
-- ref_id=expenses.id). Dikecualikan dari "Biaya operasional" di Laba-Rugi
-- karena biayanya sudah masuk HPP saat barang terjual.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_expenses_tenant_source ON expenses(tenant_id, source) WHERE source <> '';

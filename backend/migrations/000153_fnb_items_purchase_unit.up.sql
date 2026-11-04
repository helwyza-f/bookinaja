-- Satuan BELI per bahan/item (mis. "kg" faktor 1000 untuk bahan bersatuan g,
-- atau kemasan "pack" isi 50 pcs). Hanya preferensi tampilan/input: stok tetap
-- disimpan dlm satuan dasar (unit). Diingat agar restock/opname berikutnya
-- otomatis memakai satuan yang sama (cegah salah isi "2" = 2 g, bukan 2 kg).
ALTER TABLE fnb_items ADD COLUMN IF NOT EXISTS purchase_unit text NOT NULL DEFAULT '';
ALTER TABLE fnb_items ADD COLUMN IF NOT EXISTS purchase_factor numeric(14,4) NOT NULL DEFAULT 1;

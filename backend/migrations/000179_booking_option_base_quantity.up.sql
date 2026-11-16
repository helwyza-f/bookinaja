-- Jumlah unit paket AWAL booking. Perpanjangan dgn paket yang sama digabung ke
-- baris yang sama (quantity naik), jadi base_quantity menandai bagian yang
-- tak boleh dikurangi ("paket awal tak bisa habis"; ganti lewat "Ganti paket").
ALTER TABLE booking_options ADD COLUMN IF NOT EXISTS base_quantity INTEGER NOT NULL DEFAULT 0;

-- Backfill data lama: satu baris paket utama per booking (subtotal terbesar,
-- bukan tambahan setelah sesi) dapat base 1 — perpanjangan lama tetap bisa
-- dikurangi sampai tersisa 1 unit paket awal.
UPDATE booking_options bo SET base_quantity = 1
FROM (
	SELECT DISTINCT ON (bo2.booking_id) bo2.id
	FROM booking_options bo2
	JOIN resource_items ri ON ri.id = bo2.resource_item_id
	WHERE ri.item_type IN ('main_option', 'console_option', 'main') AND bo2.post_session = false
	ORDER BY bo2.booking_id, bo2.price_at_booking DESC
) pick
WHERE bo.id = pick.id AND bo.base_quantity = 0;

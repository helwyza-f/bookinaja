-- Aturan baru: booking 'pending' TIDAK mengunci slot. Slot baru terkunci saat
-- sudah "committed" (confirmed/active/ongoing/completed/no_show). Siapa yang
-- lebih dulu berhasil confirmed = pemilik slot. Untuk mencegah double-booking
-- di kasus balapan, pasang exclusion constraint sebagai jaminan tingkat DB.

-- Diperlukan agar kolom UUID (=) bisa ikut ke dalam index gist.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Penanda "perlu refund manual" untuk booking yang kalah balapan slot setelah
-- terlanjur membayar (uang sudah masuk, tapi slot keburu diambil orang lain).
ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS needs_refund BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS needs_refund_reason TEXT NOT NULL DEFAULT '';

-- Dua booking "committed" tak boleh overlap pada resource yang sama.
-- Half-open range [start, end) → jam yang bersentuhan (end==start) tidak dihitung
-- overlap, konsisten dengan query lama (start_time < end2 AND end_time > start2).
--
-- Dibungkus DO/EXCEPTION agar boot tidak gagal bila (kasus langka) sudah ada
-- data committed yang overlap atau constraint sudah ada — cukup RAISE NOTICE.
-- Pengaman utama tetap jalan di level aplikasi (advisory lock + cek slot).
DO $$
BEGIN
    EXECUTE $ddl$
        ALTER TABLE bookings
        ADD CONSTRAINT bookings_committed_no_overlap
        EXCLUDE USING gist (
            resource_id WITH =,
            tstzrange(start_time, end_time, '[)') WITH &&
        )
        WHERE (
            resource_id IS NOT NULL
            AND end_time IS NOT NULL
            AND status IN ('confirmed', 'active', 'ongoing', 'completed', 'no_show')
        )
    $ddl$;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'lewati constraint bookings_committed_no_overlap: %', SQLERRM;
END $$;

// Package bookingslot memuat util penguncian slot booking yang dipakai lintas
// paket (reservation, billing, midtrans) saat mengonfirmasi pembayaran.
//
// Aturan: booking 'pending' tidak mengunci slot. Slot baru terkunci saat
// "committed" (confirmed/active/ongoing/completed/no_show). Untuk mencegah dua
// pembayaran paralel sama-sama meng-confirm slot yang sama (double-booking),
// setiap alur konfirmasi memanggil [Lock] lebih dulu (mengambil advisory lock
// per-resource dalam transaksi) lalu [Taken] untuk memeriksa apakah slot sudah
// keburu diambil booking committed lain.
//
// Jaminan akhir tetap ada di level DB lewat exclusion constraint
// `bookings_committed_no_overlap` (migrasi 000073); helper ini hanya membuat
// alur "kalah balapan" jadi mulus (ditandai perlu refund) alih-alih error keras.
package bookingslot

import (
	"context"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// LostReason default untuk booking yang kalah balapan slot.
const LostReason = "Slot keburu diambil booking lain — pembayaran perlu direfund."

// CommittedOverlapSQL adalah predikat SQL `EXISTS(...)` yang bernilai true bila
// ADA booking committed LAIN yang overlap dengan baris `bookings` yang sedang
// di-update. Disisipkan ke dalam CASE saat flip pending→confirmed agar booking
// yang kalah balapan diarahkan ke 'rejected' + needs_refund, bukan 'confirmed'.
// Catatan: mengacu ke tabel target tanpa alias (`bookings`), jadi hanya valid
// dipakai di dalam `UPDATE bookings ... SET ...`.
const CommittedOverlapSQL = `EXISTS (
	SELECT 1 FROM bookings o
	WHERE o.resource_id = bookings.resource_id AND o.id <> bookings.id
	  AND o.status IN ('confirmed','active','ongoing','completed','no_show')
	  AND o.start_time < bookings.end_time AND o.end_time > bookings.start_time
)`

// Lock mengambil advisory lock transaksi berbasis resource booking agar
// konfirmasi paralel untuk resource yang sama terserialisasi. Lock otomatis
// dilepas saat transaksi selesai. No-op bila booking/resource tak ketemu.
func Lock(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID) error {
	_, err := exec.ExecContext(ctx, `
		SELECT pg_advisory_xact_lock(hashtext('bkslot:' || resource_id::text)::bigint)
		FROM bookings
		WHERE id = $1 AND resource_id IS NOT NULL
	`, bookingID)
	return err
}

// Taken melaporkan apakah slot booking ini sudah dipakai booking committed lain
// yang overlap. Panggil setelah [Lock].
func Taken(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID) (bool, error) {
	var taken bool
	err := sqlx.GetContext(ctx, exec, &taken, `
		SELECT EXISTS (
			SELECT 1
			FROM bookings me
			JOIN bookings other
			  ON other.resource_id = me.resource_id
			 AND other.id <> me.id
			 AND other.status IN ('confirmed','active','ongoing','completed','no_show')
			 AND other.start_time < me.end_time
			 AND other.end_time > me.start_time
			WHERE me.id = $1
		)
	`, bookingID)
	return taken, err
}

// MarkNeedsRefund menandai booking kalah balapan slot: status jadi 'rejected'
// dan flag needs_refund di-set agar admin memproses refund manual.
func MarkNeedsRefund(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID, reason string) error {
	if reason == "" {
		reason = LostReason
	}
	_, err := exec.ExecContext(ctx, `
		UPDATE bookings
		SET status = 'rejected',
			needs_refund = TRUE,
			needs_refund_reason = $2,
			last_status_changed_at = NOW()
		WHERE id = $1
	`, bookingID, reason)
	return err
}

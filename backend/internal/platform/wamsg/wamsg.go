// Package wamsg adalah sumber tunggal untuk teks notifikasi WhatsApp seputar
// booking (konfirmasi, pembayaran diterima) beserta formatter & logika status
// pembayaran. Sebelumnya logika ini ter-copy di paket reservation, midtrans, dan
// billing sehingga rawan drift - termasuk bug "LUNAS palsu": mode full ditagih
// penuh sebagai deposit sehingga balanceDue=0 dan sebagian pesan keliru
// menyatakan "sudah lunas" walau belum dibayar.
//
// Prinsip anti-bug: status "lunas" & "sisa bayar" SELALU diturunkan dari
// (GrandTotal - Paid), tak pernah dari balanceDue lifecycle. Semua fungsi murni
// (string in → string out) agar mudah diuji & dipakai ulang.
package wamsg

import (
	"fmt"
	"math"
	"strings"
)

// Rupiah memformat nominal ke "Rp 1.234".
func Rupiah(v float64) string {
	raw := fmt.Sprintf("%d", int64(math.Round(v)))
	if len(raw) <= 3 {
		return "Rp " + raw
	}
	var b strings.Builder
	for i, r := range raw {
		if i > 0 && (len(raw)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(r)
	}
	return "Rp " + b.String()
}

// ShortRef memendekkan id booking jadi 8 karakter huruf besar untuk ditampilkan.
func ShortRef(id string) string {
	if len(id) >= 8 {
		return strings.ToUpper(id[:8])
	}
	return strings.ToUpper(id)
}

// Payment = keadaan pembayaran kanonik satu booking. Deposit = tagihan di muka
// (DP sebagian atau full); 0 berarti bayar di tempat. Sisa & lunas diturunkan
// dari GrandTotal - Paid, bukan dari balanceDue tersimpan.
type Payment struct {
	GrandTotal float64
	Deposit    float64
	Paid       float64
}

// Remaining = sisa yang masih harus dibayar (tak pernah negatif).
func (p Payment) Remaining() float64 {
	r := p.GrandTotal - p.Paid
	if r < 0 {
		return 0
	}
	return r
}

// Settled true bila pembayaran sudah menutup seluruh tagihan.
func (p Payment) Settled() bool { return p.Remaining() <= 0 }

// SummaryLines merender blok "Total / DP / Sudah bayar / Sisa bayar".
func (p Payment) SummaryLines() string {
	lines := []string{fmt.Sprintf("Total       : %s", Rupiah(p.GrandTotal))}
	if p.Deposit > 0 {
		lines = append(lines, fmt.Sprintf("DP          : %s", Rupiah(p.Deposit)))
	} else {
		lines = append(lines, "DP          : Tidak wajib")
	}
	lines = append(lines, fmt.Sprintf("Sudah bayar : %s", Rupiah(p.Paid)))
	if p.Settled() {
		lines = append(lines, "Sisa bayar  : LUNAS")
	} else {
		lines = append(lines, fmt.Sprintf("Sisa bayar  : %s", Rupiah(p.Remaining())))
	}
	return strings.Join(lines, "\n")
}

// PaymentNote = catatan pembuka pesan pembayaran berdasar mode ("settlement" =
// pelunasan, selain itu DP).
func PaymentNote(mode string) string {
	if strings.EqualFold(strings.TrimSpace(mode), "settlement") {
		return "Pelunasan booking kamu sudah diterima."
	}
	return "DP booking kamu sudah diterima."
}

// statusAfterPayment = baris status untuk pesan "Pembayaran Diterima".
func statusAfterPayment(p Payment) string {
	if p.Settled() {
		return "Status pembayaran: booking kamu sudah lunas."
	}
	return fmt.Sprintf("Status pembayaran: sisa tagihan kamu masih %s.", Rupiah(p.Remaining()))
}

// statusAtCreation = baris status untuk pesan "Booking Berhasil" (saat baru
// dibuat, belum ada pembayaran). Tak pernah "lunas".
func statusAtCreation(p Payment) string {
	if p.Deposit > 0 {
		return "Status pembayaran: belum dibayar - selesaikan pembayaran dulu agar booking aman."
	}
	return "Status pembayaran: bayar di tempat saat sesi berlangsung."
}

// BookingCreated = pesan konfirmasi booking baru. window = rentang jadwal yang
// sudah diformat; detailURL = tautan e-tiket.
func BookingCreated(name, bookingID, window string, p Payment, detailURL string) string {
	return fmt.Sprintf(
		"Booking Berhasil\n\n"+
			"Halo *%s*, booking kamu sudah tercatat.\n\n"+
			"Ref         : *%s*\n"+
			"Jadwal      : %s\n\n"+
			"Ringkasan pembayaran\n%s\n\n"+
			"%s\n\n"+
			"Buka e-tiket & kontrol sesi di sini:\n%s",
		name,
		ShortRef(bookingID),
		window,
		p.SummaryLines(),
		statusAtCreation(p),
		detailURL,
	)
}

// PaymentReceived = pesan setelah pembayaran diterima/diverifikasi. note =
// pembuka (lihat PaymentNote), detailURL = tautan detail booking.
func PaymentReceived(name, note, bookingID, resourceName string, p Payment, detailURL string) string {
	return fmt.Sprintf(
		"Pembayaran Diterima\n\n"+
			"Halo *%s*, %s\n\n"+
			"Ref         : *%s*\n"+
			"Unit        : *%s*\n\n"+
			"Ringkasan pembayaran\n%s\n\n"+
			"%s\n\n"+
			"Buka detail booking:\n%s",
		name,
		note,
		ShortRef(bookingID),
		resourceName,
		p.SummaryLines(),
		statusAfterPayment(p),
		detailURL,
	)
}

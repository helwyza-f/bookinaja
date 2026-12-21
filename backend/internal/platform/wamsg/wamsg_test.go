package wamsg

import (
	"strings"
	"testing"
)

// Regresi bug "LUNAS palsu": booking full-payment yang BARU dibuat (paid=0)
// tak boleh dinyatakan lunas walau deposit == total.
func TestBookingCreatedFullPaymentNotSettled(t *testing.T) {
	msg := BookingCreated(
		"Helwiza",
		"424d3b75-aaaa",
		"23 Oct 2026, 12:00 WIB - 13:00 WIB",
		Payment{GrandTotal: 30000, Deposit: 30000, Paid: 0},
		"https://dev.bookinaja.com/user/verify?code=x",
	).Text
	for _, want := range []string{
		"Sudah bayar : Rp 0",
		"Sisa bayar  : Rp 30.000",
		"belum dibayar",
	} {
		if !strings.Contains(msg, want) {
			t.Fatalf("pesan kurang %q di:\n%s", want, msg)
		}
	}
	if strings.Contains(msg, "LUNAS") || strings.Contains(msg, "sudah lunas") {
		t.Fatalf("booking full belum dibayar keliru dinyatakan lunas:\n%s", msg)
	}
}

func TestPaymentSettledShowsLunas(t *testing.T) {
	p := Payment{GrandTotal: 30000, Deposit: 30000, Paid: 30000}
	if !p.Settled() {
		t.Fatal("paid == total seharusnya settled")
	}
	if !strings.Contains(p.SummaryLines(), "Sisa bayar  : LUNAS") {
		t.Fatalf("ringkasan lunas tak menampilkan LUNAS:\n%s", p.SummaryLines())
	}
}

func TestPaymentPartialRemaining(t *testing.T) {
	p := Payment{GrandTotal: 100000, Deposit: 40000, Paid: 40000}
	if p.Remaining() != 60000 {
		t.Fatalf("Remaining() = %v, want 60000", p.Remaining())
	}
	if p.Settled() {
		t.Fatal("pembayaran sebagian tak boleh settled")
	}
}

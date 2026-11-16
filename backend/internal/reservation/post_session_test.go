package reservation

import (
	"testing"
	"time"
)

func TestEditItemsAllowed(t *testing.T) {
	now := time.Now()
	cases := []struct {
		name string
		d    BookingDetail
		want bool
	}{
		{"selesai belum bayar", BookingDetail{Booking: Booking{Status: "completed", PaymentStatus: "unpaid", BalanceDue: 200000}}, true},
		{"selesai tanpa DP pending", BookingDetail{Booking: Booking{Status: "completed", PaymentStatus: "pending", BalanceDue: 100000}}, true},
		{"sudah lunas", BookingDetail{Booking: Booking{Status: "completed", PaymentStatus: "settled"}}, false},
		{"menunggu verifikasi", BookingDetail{Booking: Booking{Status: "completed", PaymentStatus: "awaiting_verification", BalanceDue: 1}}, false},
		{"sesi masih aktif", BookingDetail{Booking: Booking{Status: "active", PaymentStatus: "unpaid", BalanceDue: 1}}, true},
		{"belum dimulai", BookingDetail{Booking: Booking{Status: "confirmed", PaymentStatus: "unpaid", BalanceDue: 1}}, false},
	}
	for _, c := range cases {
		if got := computeAllowedActions(&c.d, now, false).EditItems; got != c.want {
			t.Errorf("%s: got %v want %v", c.name, got, c.want)
		}
	}
}

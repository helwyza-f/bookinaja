package reservation

import (
	"encoding/json"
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

func TestPackageRulesForNightSession(t *testing.T) {
	loc := time.FixedZone("WIB", 7*3600)
	pagi := json.RawMessage(`{"time_lock":{"enabled":true,"from":"08:00","to":"12:00"}}`)
	malam := json.RawMessage(`{"time_lock":{"enabled":true,"from":"18:00","to":"21:00"}}`)
	// Sesi malam selesai 20:00 → sambung paket pagi 1 jam harus ditolak.
	end := time.Date(2026, 11, 16, 20, 0, 0, 0, loc)
	if err := validatePackageTimeWindow(&pagi, end, end.Add(time.Hour)); err == nil {
		t.Fatal("paket pagi seharusnya ditolak untuk sambungan 20:00–21:00")
	}
	if err := validatePackageTimeWindow(&malam, end, end.Add(time.Hour)); err != nil {
		t.Fatalf("paket malam 20:00–21:00 seharusnya boleh: %v", err)
	}
	// Ganti paket: booking mulai 18:00, 3 unit × 60m → 18:00–21:00.
	start := time.Date(2026, 11, 16, 18, 0, 0, 0, loc)
	if err := validatePackageTimeWindow(&pagi, start, start.Add(3*time.Hour)); err == nil {
		t.Fatal("ganti ke paket pagi untuk booking 18:00 seharusnya ditolak")
	}
}

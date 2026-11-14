package reservation

import (
	"testing"
	"time"
)

// Kasus Whitebox: sesi pagi selesai 12:00, perpanjang dgn paket lain.
func TestExtendSegmentRespectsPackageRules(t *testing.T) {
	loc := time.FixedZone("WIB", 7*3600)
	end := time.Date(2026, 11, 13, 12, 0, 0, 0, loc) // Jumat
	malam := rawMeta(`{"time_lock":{"enabled":true,"from":"18:00","to":"21:00"},"day_lock":{"enabled":false}}`)
	pagi := rawMeta(`{"time_lock":{"enabled":true,"from":"08:00","to":"12:00"}}`)
	bebas := rawMeta(`{"day_lock":{"enabled":false},"time_lock":{"enabled":false}}`)
	weekend := rawMeta(`{"day_lock":{"enabled":true,"days":[6,7]}}`)

	if err := validatePackageTimeWindow(malam, end, end.Add(time.Hour)); err == nil {
		t.Fatal("paket malam 18–21 tak boleh menyambung 12:00–13:00")
	}
	if err := validatePackageTimeWindow(pagi, end, end.Add(4*time.Hour)); err == nil {
		t.Fatal("sesi pagi 08–12 tak boleh diperpanjang ke 16:00")
	}
	if err := validatePackageTimeWindow(bebas, end, end.Add(time.Hour)); err != nil {
		t.Fatalf("paket tanpa aturan harus boleh: %v", err)
	}
	if err := validatePackageDayWindow(weekend, end); err == nil {
		t.Fatal("paket weekend tak boleh dipakai hari Jumat")
	}
	from, to, days := packageRules(malam)
	if from != "18:00" || to != "21:00" || len(days) != 0 {
		t.Fatalf("packageRules malam = %q %q %v", from, to, days)
	}
	if f, tt, d := packageRules(bebas); f != "" || tt != "" || d != nil {
		t.Fatalf("paket bebas harus tanpa aturan, dapat %q %q %v", f, tt, d)
	}
}

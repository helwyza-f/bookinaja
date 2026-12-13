package reservation

import (
	"testing"
	"time"
)

func TestAddBookingUnitsCalendar(t *testing.T) {
	jkt, _ := time.LoadLocation("Asia/Jakarta")
	at := func(s string) time.Time {
		v, err := time.ParseInLocation("2006-01-02 15:04", s, jkt)
		if err != nil {
			t.Fatal(err)
		}
		return v.UTC()
	}
	cases := []struct {
		name  string
		start string
		n     int
		unit  string
		mins  int
		want  string
	}{
		{"1 bulan", "2026-12-13 14:00", 1, "month", 43200, "2027-01-13 14:00"},
		{"2 bulan lintas tahun", "2026-12-20 14:00", 2, "month", 43200, "2027-02-20 14:00"},
		{"31 Jan dijepit ke akhir Feb", "2027-01-31 14:00", 1, "month", 43200, "2027-02-28 14:00"},
		{"kabisat", "2028-01-31 14:00", 1, "month", 43200, "2028-02-29 14:00"},
		{"12 bulan", "2026-12-13 14:00", 12, "month", 43200, "2027-12-13 14:00"},
		{"1 tahun dari 29 Feb", "2028-02-29 14:00", 1, "year", 525600, "2029-02-28 14:00"},
		{"harian tetap menit", "2026-12-13 14:00", 3, "day", 1440, "2026-12-16 14:00"},
		{"per jam tetap menit", "2026-12-13 14:00", 2, "hour", 60, "2026-12-13 16:00"},
	}
	for _, c := range cases {
		got := addBookingUnits(at(c.start), c.n, c.mins, c.unit, jkt)
		if !got.Equal(at(c.want)) {
			t.Errorf("%s: got %s, want %s", c.name, got.In(jkt).Format("2006-01-02 15:04"), c.want)
		}
		if got.Location() != time.UTC {
			t.Errorf("%s: location changed to %s", c.name, got.Location())
		}
	}
}

package reservation

import "testing"

func TestEffectiveWindow(t *testing.T) {
	cases := []struct {
		name              string
		open, close       string
		is24h             bool
		wantOpen, wantEnd int
	}{
		{"normal", "08:00", "22:00", false, 8 * 60, 22 * 60},
		{"overnight raises close +24h", "18:00", "02:00", false, 18 * 60, 26 * 60},
		{"equal treated as overnight", "09:00", "09:00", false, 9 * 60, 33 * 60},
		{"is24h forces full day", "10:00", "02:00", true, 0, 24 * 60},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			o, e := effectiveWindow(c.open, c.close, c.is24h)
			if o != c.wantOpen || e != c.wantEnd {
				t.Fatalf("effectiveWindow(%q,%q,%v) = (%d,%d), want (%d,%d)", c.open, c.close, c.is24h, o, e, c.wantOpen, c.wantEnd)
			}
		})
	}
}

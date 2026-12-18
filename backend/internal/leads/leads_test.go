package leads

import "testing"

func TestNormalizePhone(t *testing.T) {
	tests := map[string]string{
		"0812-3456 7890": "6281234567890",
		"+62 812 3456":   "628123456",
		"6208123456":     "628123456",
		"tanpa nomor":    "",
	}
	for input, want := range tests {
		if got := normalizePhone(input); got != want {
			t.Errorf("normalizePhone(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestNormalizeAppMode(t *testing.T) {
	tests := map[string]string{
		"Booking + POS": "booking_pos",
		"booking":       "booking",
		"POS Only":      "pos",
		"lainnya":       "",
	}
	for input, want := range tests {
		if got := normalizeAppMode(input); got != want {
			t.Errorf("normalizeAppMode(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestAutoFit(t *testing.T) {
	cases := []struct {
		cat     string
		rating  float64
		reviews int
		want    string
	}{
		{"Rental PS", 4.6, 150, "high"},
		{"Lapangan Futsal", 4.0, 30, "medium"},
		{"Toko Bangunan", 4.8, 300, "medium"},
		{"Toko Bangunan", 3.9, 5, "low"},
		{"", 0, 0, ""},
	}
	for _, c := range cases {
		if got := AutoFit(c.cat, c.rating, c.reviews); got != c.want {
			t.Errorf("AutoFit(%q,%v,%d)=%q want %q", c.cat, c.rating, c.reviews, got, c.want)
		}
	}
	if parseRating("4,6") != 4.6 || parseRating("4.5 stars") != 4.5 || parseCount("1.234 ulasan") != 1234 || parseCount("(87)") != 87 {
		t.Error("parse rating/count")
	}
}

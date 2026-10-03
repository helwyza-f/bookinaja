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

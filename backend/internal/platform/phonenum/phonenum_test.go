package phonenum

import "testing"

func TestCanonical(t *testing.T) {
	cases := map[string]string{
		"081234567890":       "081234567890",
		"6281234567890":      "081234567890",
		"+62 812-3456-7890":  "081234567890",
		"81234567890":        "081234567890",
		"0822-7912-8369":     "082279128369",
		"del-ab5690f9b5e440": "del-ab5690f9b5e440",
		"":                   "",
	}
	for in, want := range cases {
		if got := Canonical(in); got != want {
			t.Errorf("Canonical(%q) = %q, want %q", in, got, want)
		}
	}
}

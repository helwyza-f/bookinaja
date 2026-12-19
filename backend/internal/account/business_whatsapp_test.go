package account

import "testing"

func TestNormalizeBusinessWhatsapp(t *testing.T) {
	cases := []struct {
		in, want string
		wantErr  bool
	}{
		{"", "", false},
		{"   ", "", false},
		{"0812-3456-7890", "6281234567890", false},
		{"81234567890", "6281234567890", false},
		{"+62 812 3456 7890", "6281234567890", false},
		{"0812", "", true},
		{"abc", "", true},
		{"0812345678901234567", "", true},
	}
	for _, c := range cases {
		got, err := normalizeBusinessWhatsapp(c.in)
		if got != c.want || (err != nil) != c.wantErr {
			t.Errorf("%q: got %q err=%v, want %q wantErr=%v", c.in, got, err, c.want, c.wantErr)
		}
	}
}

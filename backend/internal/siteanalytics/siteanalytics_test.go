package siteanalytics

import "testing"

func TestClassifySource(t *testing.T) {
	cases := []struct{ ref, utm, want string }{
		{"", "", "langsung"},
		{"https://l.instagram.com/?u=x", "", "instagram"},
		{"https://www.google.com/", "", "google"},
		{"https://wa.me/628", "", "whatsapp"},
		{"https://bookinaja.com/jelajah", "", "bookinaja"},
		{"https://example.org", "", "lainnya"},
		{"https://www.google.com/", "instagram", "instagram"},
		{"", "WA_status", "whatsapp"},
	}
	for _, c := range cases {
		if got := classifySource(c.ref, c.utm); got != c.want {
			t.Errorf("classifySource(%q,%q)=%q want %q", c.ref, c.utm, got, c.want)
		}
	}
}

package referral

import (
	"database/sql"
	"testing"
	"time"
)

func TestNormalizeCode(t *testing.T) {
	cases := map[string]string{
		"whitebox":            "WHITEBOX",
		" White-Box Studio! ": "WHITEBOXSTUDIO",
		"bkn-7f3k":            "BKN7F3K",
		"Café 99":             "CAF99",
		"":                    "",
	}
	for in, want := range cases {
		if got := NormalizeCode(in); got != want {
			t.Errorf("NormalizeCode(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestBaseFromName(t *testing.T) {
	cases := map[string]string{
		"Whitebox Studio Rental": "WHITEBOXSTUD",
		"Whitebox":               "WHITEBOX",
		"AB":                     "ABBOOK",
		"":                       "BOOK",
		"!!!":                    "BOOK",
	}
	for in, want := range cases {
		if got := baseFromName(in); got != want {
			t.Errorf("baseFromName(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestValidCode(t *testing.T) {
	for _, ok := range []string{"WHITEBOX", "ABCD", "A1B2C3D4E5F6G7H8"} {
		if !validCode(ok) {
			t.Errorf("validCode(%q) harus true", ok)
		}
	}
	for _, bad := range []string{"ABC", "whitebox", "WHITE-BOX", "A1B2C3D4E5F6G7H8X"} {
		if validCode(bad) {
			t.Errorf("validCode(%q) harus false", bad)
		}
	}
}

func TestDecideStatus(t *testing.T) {
	now := time.Date(2026, 12, 7, 0, 0, 0, 0, time.UTC)
	future := sql.NullTime{Time: now.AddDate(0, 0, 10), Valid: true}
	past := sql.NullTime{Time: now.AddDate(0, 0, -1), Valid: true}
	cfg := DefaultSettings()

	tests := []struct {
		name   string
		used   int
		status string
		end    sql.NullTime
		want   string
	}{
		{"aktif berbayar → langsung diperpanjang", 0, "active", future, "applied"},
		{"trial → pending", 0, "trial", future, "pending"},
		{"langganan habis → pending", 0, "active", past, "pending"},
		{"tanpa periode → pending", 0, "", sql.NullTime{}, "pending"},
		{"kuota sisa 1 → masih boleh", 11, "active", future, "applied"},
		{"kuota penuh → capped", 12, "active", future, "capped"},
		{"kuota penuh saat trial → capped", 12, "trial", future, "capped"},
	}
	for _, tc := range tests {
		if got := decideStatus(cfg, tc.used, tc.status, tc.end, now); got != tc.want {
			t.Errorf("%s: got %q, want %q", tc.name, got, tc.want)
		}
	}
	off := cfg
	off.ReferrerMonths = 0
	if got := decideStatus(off, 0, "active", future, now); got != "capped" {
		t.Errorf("bonus pengajak 0 bulan harus capped, got %q", got)
	}
}

func TestSettingsNormalize(t *testing.T) {
	s := Settings{Enabled: true, ReferrerMonths: -3, ReferredMonths: 50, YearlyCap: 1000}
	s.normalize()
	if s.ReferrerMonths != 0 || s.ReferredMonths != 12 || s.YearlyCap != 120 {
		t.Errorf("normalize tidak membatasi nilai: %+v", s)
	}
}

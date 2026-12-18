package whatsapp

import (
	"testing"
	"time"
)

func TestWelcomeHour(t *testing.T) {
	for utc, want := range map[int]bool{0: false, 1: true, 12: true, 13: false, 20: false} {
		if got := welcomeHour(time.Date(2026, 12, 20, utc, 0, 0, 0, time.UTC)); got != want {
			t.Errorf("jam %d UTC = %v, mau %v", utc, got, want)
		}
	}
}

func TestWelcomeTemplateParams(t *testing.T) {
	if got := welcomeParam(" Budi\n  Santoso ", "Kak"); got != "Budi Santoso" {
		t.Errorf("param = %q", got)
	}
	if got := welcomeParam(" \n", "Kak"); got != "Kak" {
		t.Errorf("fallback = %q", got)
	}
	if got := renderTemplate("Halo {{1}}, {{2}}", []string{"Budi", "Kafe"}); got != "Halo Budi, Kafe" {
		t.Errorf("render = %q", got)
	}
}

// Menyalakan sapaan menandai waktunya; mematikan mereset supaya tenant yang
// daftar selama mati tidak ikut disapa saat dinyalakan lagi.
func TestWelcomeSince(t *testing.T) {
	b := BotSettings{WelcomeEnabled: true}
	b.normalize()
	if b.WelcomeSince == nil || b.WelcomeTemplate != DefaultWelcomeTemplate {
		t.Fatalf("setelan = %+v", b)
	}
	first := *b.WelcomeSince
	b.normalize()
	if !b.WelcomeSince.Equal(first) {
		t.Error("waktu mulai berubah saat disimpan ulang")
	}
	b.WelcomeEnabled = false
	b.normalize()
	if b.WelcomeSince != nil {
		t.Error("waktu mulai harus direset")
	}
}

func TestToWAPhone(t *testing.T) {
	for in, want := range map[string]string{
		"0812-3456-7890": "6281234567890", "+62 812 3456 7890": "6281234567890",
		"81234567890": "6281234567890", "62081234567890": "6281234567890", "123": "", "": "",
	} {
		if got := toWAPhone(in); got != want {
			t.Errorf("toWAPhone(%q) = %q, mau %q", in, got, want)
		}
	}
}

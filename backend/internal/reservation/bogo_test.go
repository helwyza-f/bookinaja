package reservation

import (
	"testing"
	"time"

	"github.com/lib/pq"
)

func TestBogoFreeAt_Buy1Get1(t *testing.T) {
	// beli 1 gratis 1: ke-1 bayar (0), ke-2 gratis (1), ke-3 bayar (2), ke-4 gratis (3).
	cases := map[int]bool{0: false, 1: true, 2: false, 3: true, 4: false}
	for existing, want := range cases {
		if got := bogoFreeAt(existing, 1, 1); got != want {
			t.Errorf("bogoFreeAt(%d,1,1)=%v, mau %v", existing, got, want)
		}
	}
}

func TestBogoFreeAt_Buy2Get1(t *testing.T) {
	// beli 2 gratis 1: dua pertama bayar (0,1), ketiga gratis (2); lalu berulang.
	cases := map[int]bool{0: false, 1: false, 2: true, 3: false, 4: false, 5: true}
	for existing, want := range cases {
		if got := bogoFreeAt(existing, 2, 1); got != want {
			t.Errorf("bogoFreeAt(%d,2,1)=%v, mau %v", existing, got, want)
		}
	}
}

func TestBogoExcessFree(t *testing.T) {
	cases := []struct {
		name                        string
		buyLegs, freeLegs, buy, get int
		want                        int
	}{
		{"beli1gratis1: beli hangus, gratis yatim", 0, 1, 1, 1, 1},
		{"beli1gratis1: pasangan utuh", 1, 1, 1, 1, 0},
		{"beli1gratis1: dua pasang utuh", 2, 2, 1, 1, 0},
		{"beli1gratis1: 1 beli hangus dari 2 pasang", 1, 2, 1, 1, 1},
		{"beli2gratis1: 2 beli dukung 1 gratis", 2, 1, 2, 1, 0},
		{"beli2gratis1: 1 beli tak cukup", 1, 1, 2, 1, 1},
		{"tak ada gratis", 0, 0, 1, 1, 0},
	}
	for _, c := range cases {
		if got := bogoExcessFree(c.buyLegs, c.freeLegs, c.buy, c.get); got != c.want {
			t.Errorf("%s: bogoExcessFree(%d,%d,%d,%d)=%d, want %d",
				c.name, c.buyLegs, c.freeLegs, c.buy, c.get, got, c.want)
		}
	}
}

func TestBogoFreeAt_InvalidArgs(t *testing.T) {
	if bogoFreeAt(1, 0, 1) || bogoFreeAt(1, 1, 0) || bogoFreeAt(-1, 1, 1) {
		t.Fatal("argumen tak valid harus false")
	}
}

func TestBogoWindowMatches(t *testing.T) {
	// 2024-01-01 adalah Senin (weekday 1). Promo Sen–Rab 16:00–19:00.
	monday := func(h, m int) time.Time { return time.Date(2024, 1, 1, h, m, 0, 0, time.UTC) }
	p := BogoPromo{Days: pq.Int64Array{1, 2, 3}, StartMinute: 16 * 60, EndMinute: 19 * 60}

	if !bogoWindowMatches(p, monday(16, 0)) {
		t.Error("16:00 Senin harus cocok")
	}
	if !bogoWindowMatches(p, monday(18, 59)) {
		t.Error("18:59 Senin harus cocok")
	}
	if bogoWindowMatches(p, monday(19, 0)) {
		t.Error("19:00 (end eksklusif) harus TIDAK cocok")
	}
	if bogoWindowMatches(p, monday(15, 59)) {
		t.Error("15:59 harus TIDAK cocok")
	}
	// Minggu (weekday 0) tak termasuk Sen–Rab.
	sunday := time.Date(2024, 1, 7, 17, 0, 0, 0, time.UTC)
	if bogoWindowMatches(p, sunday) {
		t.Error("Minggu harus TIDAK cocok untuk promo Sen–Rab")
	}
}

func TestBogoWindowMatches_EmptyDaysAllDays(t *testing.T) {
	p := BogoPromo{Days: pq.Int64Array{}, StartMinute: 16 * 60, EndMinute: 22 * 60}
	sunday := time.Date(2024, 1, 7, 17, 0, 0, 0, time.UTC)
	if !bogoWindowMatches(p, sunday) {
		t.Error("days kosong = setiap hari, Minggu 17:00 harus cocok")
	}
}

func TestBogoWindowMatches_Overnight(t *testing.T) {
	// Window lintas tengah malam 22:00–02:00 (tanpa filter hari).
	p := BogoPromo{Days: pq.Int64Array{}, StartMinute: 22 * 60, EndMinute: 2 * 60}
	at := func(h, m int) time.Time { return time.Date(2024, 1, 1, h, m, 0, 0, time.UTC) }
	if !bogoWindowMatches(p, at(23, 0)) {
		t.Error("23:00 harus cocok")
	}
	if !bogoWindowMatches(p, at(1, 0)) {
		t.Error("01:00 harus cocok")
	}
	if bogoWindowMatches(p, at(3, 0)) {
		t.Error("03:00 harus TIDAK cocok")
	}
}

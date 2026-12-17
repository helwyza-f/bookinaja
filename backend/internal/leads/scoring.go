package leads

import (
	"strconv"
	"strings"
)

// fitKeywords = jenis usaha yang paling cocok dgn Bookinaja (booking + kasir).
var fitKeywords = []string{
	"rental ps", "playstation", "ps4", "ps5", "game center", "gaming", "warnet", "internet cafe", "e-sport", "esport",
	"billiard", "biliar", "futsal", "badminton", "bulu tangkis", "padel", "tenis", "mini soccer", "lapangan", "sport center",
	"karaoke", "studio", "photo studio", "studio foto", "musik", "rehearsal", "podcast",
	"salon", "barbershop", "barber", "spa", "massage", "pijat", "nail", "lash", "klinik kecantikan",
	"gym", "fitness", "yoga", "pilates", "kolam renang",
	"car wash", "cuci mobil", "cuci motor", "laundry",
	"coworking", "meeting room", "ruang meeting", "escape room", "trampoline", "playground",
}

// parseRating menerima "4,6" / "4.6" / "4.6 stars".
func parseRating(v string) float64 {
	s := strings.TrimSpace(strings.ReplaceAll(v, ",", "."))
	if i := strings.IndexFunc(s, func(r rune) bool { return (r < '0' || r > '9') && r != '.' }); i >= 0 {
		s = s[:i]
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil || f < 0 || f > 5 {
		return 0
	}
	return f
}

// parseCount menerima "1.234" / "1,234" / "(1234)" / "1234 ulasan".
func parseCount(v string) int {
	var b strings.Builder
	for _, r := range v {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		} else if b.Len() > 0 && r != '.' && r != ',' {
			break
		}
	}
	n, _ := strconv.Atoi(b.String())
	return n
}

// AutoFit menilai suhu lead hasil scraping:
//
//	+2 kategori cocok Bookinaja, +2 ulasan >= 100 (+1 bila >= 20),
//	+1 rating >= 4.3 → >=4 "high" (panas), >=2 "medium" (hangat), sisanya "low".
//
// Tanpa data apa pun (kategori/rating/ulasan kosong) → "" (belum dinilai).
func AutoFit(category string, rating float64, reviews int) string {
	cat := strings.ToLower(category)
	if strings.TrimSpace(cat) == "" && rating == 0 && reviews == 0 {
		return ""
	}
	score := 0
	for _, k := range fitKeywords {
		if strings.Contains(cat, k) {
			score += 2
			break
		}
	}
	switch {
	case reviews >= 100:
		score += 2
	case reviews >= 20:
		score++
	}
	if rating >= 4.3 {
		score++
	}
	switch {
	case score >= 4:
		return "high"
	case score >= 2:
		return "medium"
	default:
		return "low"
	}
}

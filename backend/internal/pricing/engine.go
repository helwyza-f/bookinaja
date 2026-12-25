// Package pricing menghitung ulang aturan harga (happy hour / peak) yang sudah
// tersimpan di bon lama. Fiturnya dihentikan 26 Des 2026: tidak ada aturan baru
// yang dimuat, tapi bon terbuka yang membawa snapshot tetap dihitung sama.
package pricing

import (
	"math"
	"time"

	"github.com/google/uuid"
)

// Rule - representasi murni satu aturan harga (tanpa tag DB). reservation &
// sales memetakan baris pricing_rules mereka ke tipe ini sebelum Apply.
type Rule struct {
	Name        string     `json:"name"`
	Active      bool       `json:"active"`
	Priority    int        `json:"priority"`
	Scope       string     `json:"scope"` // all | resource
	ResourceID  *uuid.UUID `json:"resource_id,omitempty"`
	Days        []int64    `json:"days"` // 0=Min..6=Sab; kosong = semua hari
	StartMinute int        `json:"start_minute"`
	EndMinute   int        `json:"end_minute"`
	EffectType  string     `json:"effect_type"` // percent | amount
	EffectValue float64    `json:"effect_value"`
	Audience    string     `json:"audience"` // all | member (member = hanya anggota)
}

// Applied - jejak satu aturan yang benar-benar terpakai (untuk snapshot & nota).
type Applied struct {
	Name  string  `json:"name"`
	Delta float64 `json:"delta"` // perubahan Rp pada base (negatif = diskon)
}

// TotalDelta menjumlah seluruh delta aturan terpakai.
func TotalDelta(applied []Applied) float64 {
	var sum float64
	for _, a := range applied {
		sum += a.Delta
	}
	return sum
}

// Apply menerapkan aturan yang cocok terhadap SATU angka base (mis. harga baris
// booking dasar, atau harga baris POS), urut priority DESC. Persen dihitung dari
// base AWAL (bukan berjenjang) agar deterministik; nominal ditambah langsung.
// Aturan ber-scope 'resource' hanya cocok bila resourceID sama - untuk POS,
// kirim uuid.Nil agar hanya aturan 'all' yang berlaku. Hasil di-clamp minimal 0.
func Apply(rules []Rule, resourceID uuid.UUID, localStart time.Time, base float64, isMember bool) (float64, []Applied) {
	if base <= 0 || len(rules) == 0 {
		return base, nil
	}
	dow := int(localStart.Weekday()) // 0=Min..6=Sab
	minuteOfDay := localStart.Hour()*60 + localStart.Minute()
	total := base
	applied := make([]Applied, 0, 2)

	for _, r := range rules {
		if !r.Active {
			continue
		}
		// Aturan ber-audience 'member' hanya berlaku untuk anggota resmi.
		if r.Audience == "member" && !isMember {
			continue
		}
		if r.Scope == "resource" && (r.ResourceID == nil || *r.ResourceID != resourceID) {
			continue
		}
		if !matchesWindow(r, dow, minuteOfDay) {
			continue
		}
		var delta float64
		if r.EffectType == "amount" {
			delta = r.EffectValue
		} else { // percent
			delta = base * (r.EffectValue / 100.0)
		}
		if delta == 0 {
			continue
		}
		if total+delta < 0 {
			delta = -total
		}
		if delta == 0 {
			continue
		}
		total += delta
		applied = append(applied, Applied{Name: r.Name, Delta: delta})
	}
	if len(applied) == 0 {
		return base, nil
	}
	// Rupiah pada booking, POS, dan nota harus memakai pembulatan yang sama.
	rounded := math.Round(total)
	applied[len(applied)-1].Delta += rounded - total
	total = rounded
	return total, applied
}

func matchesWindow(r Rule, dow, minute int) bool {
	if r.EndMinute > r.StartMinute {
		return matchesDay(r.Days, dow) && minute >= r.StartMinute && minute < r.EndMinute
	}
	// Rentang lintas tengah malam memakai hari ketika aturan DIMULAI.
	return (minute >= r.StartMinute && matchesDay(r.Days, dow)) ||
		(minute < r.EndMinute && matchesDay(r.Days, (dow+6)%7))
}

func matchesDay(days []int64, dow int) bool {
	if len(days) == 0 {
		return true // kosong = semua hari
	}
	for _, d := range days {
		if int(d) == dow {
			return true
		}
	}
	return false
}

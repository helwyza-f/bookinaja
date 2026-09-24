package pricing

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

func mondayAt(h, m int) time.Time {
	// 2024-01-01 adalah hari Senin.
	return time.Date(2024, 1, 1, h, m, 0, 0, time.UTC)
}

func TestApply_HappyHourPercentDiscount(t *testing.T) {
	rules := []Rule{{
		Name: "Happy hour", Active: true, Scope: "all",
		StartMinute: 14 * 60, EndMinute: 17 * 60,
		EffectType: "percent", EffectValue: -20,
	}}
	// Dalam jendela (15:00) → turun 20% dari 50.000 = 40.000.
	got, applied := Apply(rules, uuid.Nil, mondayAt(15, 0), 50000)
	if got != 40000 {
		t.Fatalf("effective = %v, mau 40000", got)
	}
	if len(applied) != 1 || applied[0].Delta != -10000 {
		t.Fatalf("applied = %+v, mau satu delta -10000", applied)
	}
}

func TestApply_OutsideWindowNoEffect(t *testing.T) {
	rules := []Rule{{
		Name: "Happy hour", Active: true, Scope: "all",
		StartMinute: 14 * 60, EndMinute: 17 * 60,
		EffectType: "percent", EffectValue: -20,
	}}
	got, applied := Apply(rules, uuid.Nil, mondayAt(17, 0), 50000) // end eksklusif
	if got != 50000 || applied != nil {
		t.Fatalf("di luar jendela harus base apa adanya, dapat %v %+v", got, applied)
	}
}

func TestApply_ResourceScopeSkippedForPOS(t *testing.T) {
	resID := uuid.New()
	rules := []Rule{{
		Name: "Unit VIP", Active: true, Scope: "resource", ResourceID: &resID,
		EndMinute:  24 * 60,
		EffectType: "percent", EffectValue: -50,
	}}
	// POS mengirim uuid.Nil → aturan ber-scope resource tidak berlaku.
	got, applied := Apply(rules, uuid.Nil, mondayAt(15, 0), 20000)
	if got != 20000 || applied != nil {
		t.Fatalf("resource rule harus dilewati untuk POS, dapat %v %+v", got, applied)
	}
	// Resource cocok → berlaku.
	got2, _ := Apply(rules, resID, mondayAt(15, 0), 20000)
	if got2 != 10000 {
		t.Fatalf("resource rule cocok harus -50%%, dapat %v", got2)
	}
}

func TestApply_DayFilter(t *testing.T) {
	rules := []Rule{{
		Name: "Akhir pekan", Active: true, Scope: "all",
		Days:       []int64{6}, // Sabtu
		EndMinute:  24 * 60,
		EffectType: "percent", EffectValue: 10,
	}}
	got, _ := Apply(rules, uuid.Nil, mondayAt(15, 0), 10000) // Senin
	if got != 10000 {
		t.Fatalf("hari tak cocok harus tanpa efek, dapat %v", got)
	}
}

func TestApply_ClampAtZeroAdjustsSnapshot(t *testing.T) {
	rules := []Rule{{
		Name: "Gratis promo", Active: true, Scope: "all",
		EffectType: "amount", EffectValue: -80000,
		StartMinute: 0, EndMinute: 24 * 60,
	}}
	got, applied := Apply(rules, uuid.Nil, mondayAt(15, 0), 50000)
	if got != 0 {
		t.Fatalf("harga tak boleh negatif, dapat %v", got)
	}
	// Snapshot dikoreksi agar base + delta = 0 (delta = -50000, bukan -80000).
	if len(applied) != 1 || applied[0].Delta != -50000 {
		t.Fatalf("delta snapshot harus dikoreksi ke -50000, dapat %+v", applied)
	}
}

func TestApply_PercentFromBaseNotCompounded(t *testing.T) {
	rules := []Rule{
		{Name: "A", Active: true, Scope: "all", EndMinute: 24 * 60, EffectType: "percent", EffectValue: -10},
		{Name: "B", Active: true, Scope: "all", EndMinute: 24 * 60, EffectType: "percent", EffectValue: -10},
	}
	// Keduanya dari base 100.000 → -10.000 -10.000 = 80.000 (bukan berjenjang 81.000).
	got, _ := Apply(rules, uuid.Nil, mondayAt(15, 0), 100000)
	if got != 80000 {
		t.Fatalf("persen harus dari base awal, dapat %v", got)
	}
}

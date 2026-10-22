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
	got, applied := Apply(rules, uuid.Nil, mondayAt(15, 0), 50000, false)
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
	got, applied := Apply(rules, uuid.Nil, mondayAt(17, 0), 50000, false) // end eksklusif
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
	got, applied := Apply(rules, uuid.Nil, mondayAt(15, 0), 20000, false)
	if got != 20000 || applied != nil {
		t.Fatalf("resource rule harus dilewati untuk POS, dapat %v %+v", got, applied)
	}
	// Resource cocok → berlaku.
	got2, _ := Apply(rules, resID, mondayAt(15, 0), 20000, false)
	if got2 != 10000 {
		t.Fatalf("resource rule cocok harus -50%%, dapat %v", got2)
	}
}

func TestApply_MemberAudience(t *testing.T) {
	rules := []Rule{{
		Name: "Harga member", Active: true, Scope: "all", Audience: "member",
		EndMinute: 24 * 60, EffectType: "percent", EffectValue: -10,
	}}
	// Non-member → aturan member dilewati (harga tetap base).
	got, applied := Apply(rules, uuid.Nil, mondayAt(10, 0), 110000, false)
	if got != 110000 || applied != nil {
		t.Fatalf("non-member harus base, dapat %v %+v", got, applied)
	}
	// Member → -10% (110.000 → 99.000).
	gotM, appliedM := Apply(rules, uuid.Nil, mondayAt(10, 0), 110000, true)
	if gotM != 99000 || len(appliedM) != 1 {
		t.Fatalf("member harus 99000, dapat %v %+v", gotM, appliedM)
	}
}

func TestApply_DayFilter(t *testing.T) {
	rules := []Rule{{
		Name: "Akhir pekan", Active: true, Scope: "all",
		Days:       []int64{6}, // Sabtu
		EndMinute:  24 * 60,
		EffectType: "percent", EffectValue: 10,
	}}
	got, _ := Apply(rules, uuid.Nil, mondayAt(15, 0), 10000, false) // Senin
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
	got, applied := Apply(rules, uuid.Nil, mondayAt(15, 0), 50000, false)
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
	got, _ := Apply(rules, uuid.Nil, mondayAt(15, 0), 100000, false)
	if got != 80000 {
		t.Fatalf("persen harus dari base awal, dapat %v", got)
	}
}

func TestApply_OvernightUsesStartDay(t *testing.T) {
	rules := []Rule{{Name: "Senin malam", Active: true, Scope: "all", Days: []int64{1},
		StartMinute: 22 * 60, EndMinute: 2 * 60, EffectType: "percent", EffectValue: -10}}
	for _, tc := range []struct {
		at   time.Time
		want float64
	}{
		{mondayAt(23, 0), 9000},
		{mondayAt(0, 30).Add(24 * time.Hour), 9000}, // Selasa dini hari masih milik Senin
		{mondayAt(2, 0).Add(24 * time.Hour), 10000},
		{mondayAt(0, 30), 10000}, // Senin dini hari milik Minggu
	} {
		got, _ := Apply(rules, uuid.Nil, tc.at, 10000, false)
		if got != tc.want {
			t.Errorf("at %v: got %v, want %v", tc.at, got, tc.want)
		}
	}
}

func TestApply_RoundsRupiahAndKeepsSnapshotBalanced(t *testing.T) {
	rules := []Rule{{Name: "Diskon", Active: true, Scope: "all", EndMinute: 1440,
		EffectType: "percent", EffectValue: -12.5}}
	eff, applied := Apply(rules, uuid.Nil, mondayAt(12, 0), 101, false)
	if eff != 88 || 101+TotalDelta(applied) != eff {
		t.Fatalf("effective=%v applied=%+v", eff, applied)
	}
}

func TestApply_StackingIsAdditiveAndCapped(t *testing.T) {
	rules := []Rule{
		{Name: "A", Active: true, Scope: "all", EndMinute: 1440, EffectType: "percent", EffectValue: -60},
		{Name: "B", Active: true, Scope: "all", EndMinute: 1440, EffectType: "percent", EffectValue: -60},
	}
	eff, applied := Apply(rules, uuid.Nil, mondayAt(12, 0), 100, false)
	if eff != 0 || TotalDelta(applied) != -100 {
		t.Fatalf("effective=%v applied=%+v", eff, applied)
	}
}

func TestApply_PriorityOrderMattersAtZero(t *testing.T) {
	rules := []Rule{
		{Name: "Diskon", Active: true, Scope: "all", EndMinute: 1440, EffectType: "amount", EffectValue: -200},
		{Name: "Biaya", Active: true, Scope: "all", EndMinute: 1440, EffectType: "amount", EffectValue: 10},
	}
	eff, applied := Apply(rules, uuid.Nil, mondayAt(12, 0), 100, false)
	if eff != 10 || len(applied) != 2 || applied[0].Delta != -100 || applied[1].Delta != 10 {
		t.Fatalf("effective=%v applied=%+v", eff, applied)
	}
}

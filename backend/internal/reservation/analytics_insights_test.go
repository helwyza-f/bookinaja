package reservation

import (
	"strings"
	"testing"
)

func TestSpanHours(t *testing.T) {
	if h := spanHours("08:00", "22:00"); h != 14 {
		t.Fatalf("08-22 = %v", h)
	}
	if h := spanHours("18:00", "02:00"); h != 8 {
		t.Fatalf("lewat tengah malam = %v", h)
	}
	if h := spanHours("", "22:00"); h != 0 {
		t.Fatalf("kosong = %v", h)
	}
}

func TestFormatRp(t *testing.T) {
	if got := formatRp(1250000); got != "Rp1.250.000" {
		t.Fatalf("got %s", got)
	}
}

func TestBuildAnalyticsInsights(t *testing.T) {
	heat := []AnalyticsHeatCell{
		{Dow: 2, Hour: 16, Count: 8, Revenue: 800000},
		{Dow: 1, Hour: 12, Count: 3, Revenue: 300000},
		{Dow: 4, Hour: 10, Count: 1, Revenue: 50000},
	}
	util := []AnalyticsUtilization{
		{Name: "Studio A", OpenHours: 100, Rate: 0.6},
		{Name: "Studio B", OpenHours: 100, Rate: 0.1},
	}
	menu := []AnalyticsMenuItem{{Name: "Kopi Susu", Share: 0.4}}
	risk := []AnalyticsAtRiskCustomer{{Name: "A"}, {Name: "B"}}
	got := strings.Join(buildAnalyticsInsights(heat, util, menu, risk), "\n")
	for _, want := range []string{"Selasa jam 16:00", "Kamis paling sepi", "Studio B baru terisi 10%", "Kopi Susu menyumbang 40%", "2 pelanggan rutin"} {
		if !strings.Contains(got, want) {
			t.Fatalf("missing %q in:\n%s", want, got)
		}
	}
	if len(buildAnalyticsInsights(nil, nil, nil, nil)) != 0 {
		t.Fatal("data kosong harus tanpa insight")
	}
}

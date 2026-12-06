package servermon

import (
	"strings"
	"testing"
)

func TestParseMeminfo(t *testing.T) {
	in := "MemTotal:        2014848 kB\nMemFree:          210000 kB\nMemAvailable:     960000 kB\nSwapTotal:       4194300 kB\nSwapFree:        4016000 kB\n"
	m := parseMeminfo(strings.NewReader(in))
	if m["MemTotal"] != 2014848 || m["MemAvailable"] != 960000 || m["SwapFree"] != 4016000 {
		t.Fatalf("parse salah: %+v", m)
	}
}

func TestParseLoadavg(t *testing.T) {
	l1, l5 := parseLoadavg("0.41 0.26 0.47 1/164 12345\n")
	if l1 != 0.41 || l5 != 0.26 {
		t.Fatalf("got %v %v", l1, l5)
	}
}

func TestParseCPUStat(t *testing.T) {
	in := "cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 50 0 25 400 25 0 0 0 0 0\ncpu1 50 0 25 400 25 0 0 0 0 0\nintr 1\n"
	idle, total := parseCPUStat(strings.NewReader(in))
	if idle != 850 || total != 1000 {
		t.Fatalf("idle=%d total=%d", idle, total)
	}
	if n := cpuCountFromStat(strings.NewReader(in)); n != 2 {
		t.Fatalf("cpu count = %d", n)
	}
}

func TestEvaluate(t *testing.T) {
	cfg := defaults()
	ok := Sample{MemTotalMB: 1967, MemAvailableMB: 900, SwapUsedMB: 170, Load5: 0.3, CPUCount: 2, DiskTotalGB: 38, DiskUsedPct: 31}
	if b := evaluate(ok, cfg); len(b) != 0 {
		t.Fatalf("sehat tapi ada breach: %+v", b)
	}
	bad := Sample{MemTotalMB: 1967, MemAvailableMB: 200, SwapUsedMB: 2000, Load5: 3.1, CPUCount: 2, DiskTotalGB: 38, DiskUsedPct: 90}
	got := map[string]bool{}
	for _, b := range evaluate(bad, cfg) {
		got[b.metric] = true
	}
	for _, m := range []string{MetricMemAvailable, MetricDisk, MetricLoad, MetricSwap} {
		if !got[m] {
			t.Fatalf("metrik %s harusnya terlewati: %+v", m, got)
		}
	}
	// Ambang 0 = tak dipantau.
	cfg.DiskUsedMaxPct = 0
	for _, b := range evaluate(bad, cfg) {
		if b.metric == MetricDisk {
			t.Fatal("disk dipantau padahal ambang 0")
		}
	}
	// Sampel kosong (gagal baca) tak memicu peringatan RAM/disk.
	if b := evaluate(Sample{}, defaults()); len(b) != 0 {
		t.Fatalf("sampel kosong memicu: %+v", b)
	}
}

func TestNormalize(t *testing.T) {
	s := Settings{DiskUsedMaxPct: 150, AlertCooldownMinutes: 1, RetentionDays: 0, Load5Max: -1}
	s.normalize()
	if s.DiskUsedMaxPct != 100 || s.AlertCooldownMinutes != 5 || s.RetentionDays != 1 || s.Load5Max != 0 {
		t.Fatalf("normalize: %+v", s)
	}
}

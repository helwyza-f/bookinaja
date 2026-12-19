package activation

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestDueStep(t *testing.T) {
	for days, want := range map[float64]string{0.5: "", 1: StepD1, 3.9: StepD1, 4: StepD4, 9.9: StepD4, 10: StepD10, 13.9: StepD10, 14: "", 40: ""} {
		if got := dueStep(time.Duration(days * 24 * float64(time.Hour))); got != want {
			t.Errorf("umur %v hari = %q, mau %q", days, got, want)
		}
	}
}

func TestNextStepStops(t *testing.T) {
	now := time.Now()
	since := now.Add(-30 * 24 * time.Hour)
	base := Row{CreatedAt: now.Add(-25 * time.Hour)}
	if got := base.nextStep(now, since); got != StepD1 {
		t.Fatalf("baris baru = %q", got)
	}
	cases := map[string]func(*Row){
		"sudah chat":           func(r *Row) { r.Chatted = true },
		"bisnis lain aktif":    func(r *Row) { r.OwnerActive = true },
		"berhenti langganan":   func(r *Row) { r.OptedOut = true },
		"sudah dikirim":        func(r *Row) { r.Steps = "d1" },
		"daftar sebelum nyala": func(r *Row) { r.CreatedAt = since.Add(-time.Hour) },
	}
	for name, mut := range cases {
		r := base
		mut(&r)
		if got := r.nextStep(now, since); got != "" {
			t.Errorf("%s: tetap dikirim %q", name, got)
		}
	}
}

func TestStage(t *testing.T) {
	for want, r := range map[string]Row{
		StageSetup:   {},
		StagePublish: {HasItems: true},
		StageFirstTx: {HasItems: true, Published: true},
	} {
		if got := r.stage(); got != want {
			t.Errorf("stage = %q, mau %q", got, want)
		}
	}
	if got := (Row{HasItems: true, AppMode: "pos_only"}).stage(); got != StageFirstTx {
		t.Errorf("kasir saja tidak perlu terbit: %q", got)
	}
}

func TestRenderEscapes(t *testing.T) {
	m := compose(StepD1, StageSetup, `<script>x</script>`, false)
	h, _ := m.render(`<b>Budi`, "https://a/?x=1&y=2", "https://wa.me/1", "https://s")
	if strings.Contains(h, "<script>") || strings.Contains(h, "<b>Budi") {
		t.Error("data pengguna tidak di-escape")
	}
}

func TestStopTokenPerAccount(t *testing.T) {
	t.Setenv("JWT_SECRET", "x")
	a, b := uuid.New(), uuid.New()
	if stopToken(a) == stopToken(b) || stopToken(a) != stopToken(a) {
		t.Error("token harus tetap dan unik per akun")
	}
}

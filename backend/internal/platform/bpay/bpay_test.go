package bpay

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestFeesDefault(t *testing.T) {
	c := Config{Provider: ProviderMidtrans}.withDefaults()
	// 0,7% MDR + 0,3% Bookinaja dari 100.000 → 700 + 300, net 99.000.
	mdr, fee, net := c.Fees(100000)
	if mdr != 700 || fee != 300 || net != 99000 {
		t.Fatalf("got mdr=%d fee=%d net=%d", mdr, fee, net)
	}
	// Pembulatan ke atas per komponen: 25.000 → 175 + 75.
	mdr, fee, net = c.Fees(25000)
	if mdr != 175 || fee != 75 || net != 24750 {
		t.Fatalf("got mdr=%d fee=%d net=%d", mdr, fee, net)
	}
	// Nominal kecil: 1.001 → ceil(7,007)=8 + ceil(3,003)=4.
	mdr, fee, net = c.Fees(1001)
	if mdr != 8 || fee != 4 || net != 989 {
		t.Fatalf("got mdr=%d fee=%d net=%d", mdr, fee, net)
	}
	if m, f, n := c.Fees(0); m != 0 || f != 0 || n != 0 {
		t.Fatalf("zero gross must be zero")
	}
}

func TestFeesFreePlatform(t *testing.T) {
	c := Config{Provider: ProviderMidtrans, FeeBps: -1}.withDefaults()
	mdr, fee, net := c.Fees(100000)
	if mdr != 700 || fee != 0 || net != 99300 {
		t.Fatalf("got mdr=%d fee=%d net=%d", mdr, fee, net)
	}
}

func TestEnabledFor(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	if (Config{}).EnabledFor(a) {
		t.Fatal("default must be off")
	}
	c := Config{Enabled: true, TenantIDs: []string{a.String()}}
	if !c.EnabledFor(a) || c.EnabledFor(b) {
		t.Fatal("allowlist mismatch")
	}
	if !(Config{Enabled: true, AllTenants: true}).EnabledFor(b) {
		t.Fatal("all_tenants must enable everyone")
	}
	if (Config{Enabled: false, AllTenants: true}).EnabledFor(b) {
		t.Fatal("global off must win")
	}
}

func TestFeesQiosPay(t *testing.T) {
	c := Config{}.withDefaults()
	if c.Provider != ProviderQiosPay {
		t.Fatalf("default provider = %q", c.Provider)
	}
	mdr, fee, net := c.Fees(100000)
	if mdr != 0 || fee != 700 || net != 99300 {
		t.Fatalf("got mdr=%d fee=%d net=%d", mdr, fee, net)
	}
}

func TestSettleCutoff(t *testing.T) {
	c := Config{}
	now := time.Date(2026, 12, 15, 3, 0, 0, 0, time.UTC) // 10.00 WIB
	want := time.Date(2026, 12, 15, 0, 0, 0, 0, wib)
	if got := c.SettleCutoff(now); !got.Equal(want) {
		t.Fatalf("cutoff %v want %v", got, want)
	}
}

package fonnte

import (
	"testing"

	"github.com/helwiza/backend/internal/platform/wamsg"
)

func TestPromoNeverUsesTenantNumber(t *testing.T) {
	oldPre, oldDemo, oldSend := TenantPreSend, TenantIsDemo, sendMessage
	defer func() { TenantPreSend, TenantIsDemo, sendMessage = oldPre, oldDemo, oldSend }()
	viaTenant, viaPlatform := 0, 0
	TenantPreSend = func(_, _ string, _ wamsg.Message) bool { viaTenant++; return true }
	TenantIsDemo = func(id string) bool { return id == "demo" }
	sendMessage = func(_, _ string) (bool, error) { viaPlatform++; return true, nil }

	if ok, err := SendPromoForTenant("t1", "0811", "Promo!"); !ok || err != nil {
		t.Fatal(ok, err)
	}
	if _, err := SendPromoForTenant("demo", "0811", "Promo!"); err != nil {
		t.Fatal(err)
	}
	if viaTenant != 0 || viaPlatform != 1 {
		t.Errorf("tenant=%d platform=%d; want 0 dan 1", viaTenant, viaPlatform)
	}
	// Info booking tetap lewat nomor tenant.
	if ok, _ := SendForTenant("t1", "0811", "Booking dikonfirmasi"); !ok || viaTenant != 1 {
		t.Error("info booking harus lewat nomor tenant")
	}
}

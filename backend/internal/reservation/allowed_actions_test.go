package reservation

import (
	"testing"
	"time"
)

func TestAllowedActionsLifecycle(t *testing.T) {
	now := time.Now()
	mk := func(status, pay string, dp, due float64) *BookingDetail {
		d := &BookingDetail{}
		d.Status, d.PaymentStatus, d.DepositAmount, d.BalanceDue = status, pay, dp, due
		d.StartTime = now.Add(-time.Hour)
		return d
	}
	// Sesi aktif + sisa tagihan: tak boleh "Lunasi" langsung, harus Akhiri & Lunasi.
	a := computeAllowedActions(mk("active", "partial_paid", 50, 100), now, true)
	if a.Settle || !a.CompleteAndSettle || !a.Complete || a.NoShow || a.Cancel {
		t.Fatalf("active: %+v", a)
	}
	// Selesai + sisa → Lunasi.
	if a := computeAllowedActions(mk("completed", "partial_paid", 50, 100), now, true); !a.Settle {
		t.Fatalf("completed: %+v", a)
	}
	// Belum DP → tak boleh mulai, boleh catat/override DP.
	a = computeAllowedActions(mk("confirmed", "pending", 50, 150), now, true)
	if a.Start || !a.RecordDeposit || !a.OverrideDeposit || !a.NoShow {
		t.Fatalf("confirmed no dp: %+v", a)
	}
	// Pending + DP terutang: boleh kunci slot (confirm) tapi belum boleh mulai.
	if a := computeAllowedActions(mk("pending", "pending", 50, 150), now, true); !a.Confirm || a.Start || !a.RecordDeposit {
		t.Fatalf("pending dp owed: %+v", a)
	}
	// Pending tanpa DP: boleh konfirmasi.
	if a := computeAllowedActions(mk("pending", "unpaid", 0, 150), now, true); !a.Confirm {
		t.Fatalf("pending no dp: %+v", a)
	}
	// Lunas: nota boleh; server hanya bila diizinkan.
	a = computeAllowedActions(mk("completed", "settled", 0, 0), now, false)
	if !a.SendReceipt || a.SendReceiptServer || a.Settle {
		t.Fatalf("settled: %+v", a)
	}
}

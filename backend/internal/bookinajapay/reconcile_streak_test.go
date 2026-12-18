package bookinajapay

import "testing"

func TestTrackErrorStreak(t *testing.T) {
	errorStreak = map[string]int{}
	fail := ReconcileReport{Items: []ReconcileItem{{OrderID: "a", Result: "error"}, {OrderID: "b", Result: "error"}}}

	trackErrorStreak(fail)
	if errorStreak["a"] != 1 || errorStreak["a"] >= errorAlertAfter {
		t.Fatalf("putaran 1: streak a=%d, belum boleh alert", errorStreak["a"])
	}

	// Putaran 2: a gagal lagi, b berhasil (tak ada di items) → b direset.
	trackErrorStreak(ReconcileReport{Items: []ReconcileItem{{OrderID: "a", Result: "error"}}})
	if errorStreak["a"] < errorAlertAfter {
		t.Fatalf("putaran 2: streak a=%d, mestinya sudah alert", errorStreak["a"])
	}
	if _, ok := errorStreak["b"]; ok {
		t.Fatalf("b berhasil dicek, streak mestinya direset")
	}

	// Hasil selain error tak menambah streak.
	trackErrorStreak(ReconcileReport{Items: []ReconcileItem{{OrderID: "a", Result: "mismatch"}}})
	if errorStreak["a"] != 0 {
		t.Fatalf("a tak lagi error, streak mestinya 0, dapat %d", errorStreak["a"])
	}
}

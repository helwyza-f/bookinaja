package bookinajapay

import "testing"

func TestRupiah(t *testing.T) {
	cases := map[int64]string{0: "0", 999: "999", 1000: "1.000", 50000: "50.000", 1234567: "1.234.567"}
	for in, want := range cases {
		if got := rupiah(in); got != want {
			t.Fatalf("rupiah(%d)=%q want %q", in, got, want)
		}
	}
}

func TestBankChangedRequiresReverify(t *testing.T) {
	old := &accountRow{BankName: "BCA", BankAccountNumber: "123", BankAccountName: "Budi", OwnerName: "Budi", OwnerNIKLast4: "0001"}
	same := *old
	if bankChanged(old, same) {
		t.Fatal("identical data must not require re-verify")
	}
	diff := *old
	diff.BankAccountNumber = "999"
	if !bankChanged(old, diff) {
		t.Fatal("changed account number must require re-verify")
	}
	if !bankChanged(nil, same) {
		t.Fatal("new account must require verify")
	}
}

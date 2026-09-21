package qrisfee

import "testing"

func TestCalculateRegularMDR(t *testing.T) {
	tests := []struct{ gross, fee, net int64 }{
		{100000, 700, 99300},
		{150000, 1050, 148950},
		{100, 1, 99},
		{0, 0, 0},
	}
	for _, tc := range tests {
		fee, net := Calculate(tc.gross, RegularMDRBasisPoints)
		if fee != tc.fee || net != tc.net {
			t.Fatalf("gross %d: got fee=%d net=%d, want fee=%d net=%d", tc.gross, fee, net, tc.fee, tc.net)
		}
	}
}

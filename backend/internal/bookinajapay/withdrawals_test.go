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

func TestMaskName(t *testing.T) {
	cases := map[string]string{"Budi Wicaksono": "B*** W***", "  siti  ": "s***", "": ""}
	for in, want := range cases {
		if got := MaskName(in); got != want {
			t.Fatalf("MaskName(%q)=%q want %q", in, got, want)
		}
	}
}

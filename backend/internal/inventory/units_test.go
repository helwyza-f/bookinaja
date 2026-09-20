package inventory

import "testing"

func TestConvertToBase(t *testing.T) {
	cases := []struct {
		qty  float64
		unit string
		want float64
	}{
		{1, "kg", 1000},
		{18, "g", 18},
		{1, "l", 1000},
		{150, "ml", 150},
		{2, "pcs", 2},
		{3, "sachet", 3}, // tak dikenal → faktor 1
	}
	for _, c := range cases {
		if got := convertToBase(c.qty, c.unit); got != c.want {
			t.Errorf("convertToBase(%v,%q)=%v want %v", c.qty, c.unit, got, c.want)
		}
	}
}

func TestConvert(t *testing.T) {
	got, err := convert(1, "kg", "g")
	if err != nil || got != 1000 {
		t.Errorf("1kg->g = %v,%v want 1000,nil", got, err)
	}
	got, err = convert(500, "ml", "l")
	if err != nil || got != 0.5 {
		t.Errorf("500ml->l = %v,%v want 0.5,nil", got, err)
	}
	if _, err := convert(1, "g", "ml"); err == nil {
		t.Error("g->ml harus error (beda keluarga)")
	}
}

func TestSameFamily(t *testing.T) {
	if !sameFamily("kg", "gram") {
		t.Error("kg & gram harus sekeluarga")
	}
	if sameFamily("g", "ml") {
		t.Error("g & ml tidak boleh sekeluarga")
	}
	if !sameFamily("sachet", "sachet") {
		t.Error("satuan tak dikenal harus sekeluarga dgn dirinya")
	}
}

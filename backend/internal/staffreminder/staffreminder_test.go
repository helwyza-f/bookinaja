package staffreminder

import "testing"

func TestNormalize(t *testing.T) {
	s := Normalize(Settings{Enabled: true, Offsets: []int{60, 7, 1440, 60, 15}})
	if !s.Enabled || len(s.Offsets) != 3 || s.Offsets[0] != 1440 || s.Offsets[2] != 15 {
		t.Fatalf("got %+v", s)
	}
	if s := Normalize(Settings{Enabled: true, Offsets: []int{9}}); s.Enabled {
		t.Fatal("tanpa offset valid harus nonaktif")
	}
	if s := Parse([]byte("garbage")); s.Enabled || s.Offsets[0] != 60 {
		t.Fatalf("parse rusak → default, got %+v", s)
	}
}

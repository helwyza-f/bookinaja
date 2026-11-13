package bookingform

import "testing"

func TestResolveRequiredAndOther(t *testing.T) {
	qs, err := Normalize([]Question{{ID: "jenis", Label: "Jenis Pemotretan", Type: TypeSingle,
		Options: []string{"Prewedding", "Wisuda", "Wisuda"}, AllowOther: true, Required: true}})
	if err != nil || len(qs[0].Options) != 2 {
		t.Fatalf("normalize: %v %v", qs, err)
	}
	if _, err := Resolve(qs, nil, true); err == nil {
		t.Fatal("wajib harus ditolak bila kosong")
	}
	if a, err := Resolve(qs, nil, false); err != nil || len(a) != 0 {
		t.Fatal("klien lama (enforce=false) harus lolos")
	}
	a, err := Resolve(qs, []AnswerInput{{QuestionID: "jenis", Values: []string{"Hacker"}, Other: "Pet photo"}}, true)
	if err != nil || a[0].Answer != "Pet photo" {
		t.Fatalf("lain-lain: %v %v", a, err)
	}
	a, _ = Resolve(qs, []AnswerInput{{QuestionID: "jenis", Values: []string{"Wisuda"}}}, true)
	if a[0].Answer != "Wisuda" {
		t.Fatalf("pilih: %v", a)
	}
}

func TestForResource(t *testing.T) {
	a := "11111111-1111-1111-1111-111111111111"
	qs := []Question{{ID: "all", Label: "Semua"}, {ID: "studio", Label: "Studio", ResourceIDs: []string{a}}}
	if got := ForResource(qs, a); len(got) != 2 {
		t.Fatalf("resource terpilih harus dapat 2, dapat %d", len(got))
	}
	if got := ForResource(qs, "22222222-2222-2222-2222-222222222222"); len(got) != 1 || got[0].ID != "all" {
		t.Fatalf("resource lain hanya dapat pertanyaan 'semua': %v", got)
	}
}

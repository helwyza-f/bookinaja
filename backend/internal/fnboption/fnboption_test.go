package fnboption

import (
	"testing"

	"github.com/google/uuid"
)

func wadah() (Group, Choice, Choice) {
	gelas := Choice{ID: uuid.New(), Name: "Gelas", IsDefault: true}
	cup := Choice{ID: uuid.New(), Name: "Cup", PriceDelta: 2750}
	return Group{ID: uuid.New(), Name: "Wadah", Required: true, MaxSelect: 1, Choices: []Choice{gelas, cup}}, gelas, cup
}

func TestResolveDefaultAndDelta(t *testing.T) {
	g, gelas, cup := wadah()
	sel, d, err := Resolve([]Group{g}, nil)
	if err != nil || len(sel) != 1 || sel[0].ChoiceID != gelas.ID.String() || d != 0 {
		t.Fatalf("default: %v %v %v", sel, d, err)
	}
	sel, d, err = Resolve([]Group{g}, []string{cup.ID.String()})
	if err != nil || len(sel) != 1 || d != 2750 {
		t.Fatalf("cup: %v %v %v", sel, d, err)
	}
	if _, _, err := Resolve([]Group{g}, []string{cup.ID.String(), gelas.ID.String()}); err == nil {
		t.Fatal("pilih-satu harus menolak dua pilihan")
	}
	if _, _, err := Resolve([]Group{g}, []string{uuid.NewString()}); err == nil {
		t.Fatal("pilihan asing harus ditolak")
	}
	g.Choices[0].IsDefault = false
	if _, _, err := Resolve([]Group{g}, nil); err == nil {
		t.Fatal("wajib tanpa default harus error")
	}
}

func TestApplicableCategoryAndExclude(t *testing.T) {
	g, _, _ := wadah()
	groups := map[uuid.UUID]*Group{g.ID: &g}
	latte, espresso, fries := uuid.New(), uuid.New(), uuid.New()
	cat := "Coffee"
	links := []Link{
		{GroupID: g.ID, Category: &cat},
		{GroupID: g.ID, FnbItemID: &espresso, Exclude: true},
		{GroupID: g.ID, FnbItemID: &fries},
	}
	items := []itemRef{{ID: latte, Category: " coffee "}, {ID: espresso, Category: "Coffee"}, {ID: fries, Category: "Makanan"}}
	m := applicable(items, groups, links, nil)
	if len(m[latte]) != 1 || len(m[espresso]) != 0 || len(m[fries]) != 1 {
		t.Fatalf("applicable salah: %v", m)
	}
}

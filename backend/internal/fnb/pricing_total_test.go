package fnb

import "testing"

func TestConfirmExpectedTotalRejectsChangedQuote(t *testing.T) {
	shown := 80000.0
	if err := confirmExpectedTotal(&shown, 100000); err == nil {
		t.Fatal("changed price should require confirmation")
	}
	if err := confirmExpectedTotal(&shown, shown); err != nil {
		t.Fatalf("matching price rejected: %v", err)
	}
	if err := confirmExpectedTotal(nil, shown); err != nil {
		t.Fatalf("legacy client rejected: %v", err)
	}
}

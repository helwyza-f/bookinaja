package customer

import (
	"strings"
	"testing"
)

func TestWrapWhereOuter(t *testing.T) {
	got := wrapWhere(customerListFromSQL)
	if !strings.Contains(got, "WHERE (EXISTS (") || !strings.HasSuffix(strings.TrimSpace(got), "c.tenant_id = $1)") {
		t.Fatalf("outer WHERE not wrapped:\n%s", got)
	}
}

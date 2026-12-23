package leads

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestValidWA(t *testing.T) {
	cases := map[string]bool{
		"0812-3456-7890":  true,
		"+62 812 3456789": true,
		"0778 400005":     false, // telepon kantor
		"":                false,
		"0812":            false,
	}
	for in, want := range cases {
		if got := validWA.MatchString(normalizePhone(in)); got != want {
			t.Errorf("%q: dapat %v, mau %v", in, got, want)
		}
	}
}

func TestLimitedMember(t *testing.T) {
	cases := []struct {
		role  string
		perms []string
		want  bool
	}{
		{"platform_admin", nil, false},
		{"crm_pic", []string{"leads.read", "leads.update"}, true},
		{"crm_pic", nil, true},
		{"crm_pic", []string{"leads.read", "leads.assign"}, false},
	}
	for _, tc := range cases {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Set("userRole", tc.role)
		c.Set("picPermissions", tc.perms)
		if got := limitedMember(c); got != tc.want {
			t.Errorf("%s %v: dapat %v, mau %v", tc.role, tc.perms, got, tc.want)
		}
	}
}

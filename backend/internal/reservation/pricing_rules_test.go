package reservation

import (
	"errors"
	"testing"

	"github.com/google/uuid"
)

func TestValidatePricingRuleRejectsRulesThatCannotMatchSafely(t *testing.T) {
	valid := UpsertPricingRuleReq{
		Name: "Happy hour", Scope: "all", StartMinute: 840, EndMinute: 1020,
		EffectType: "percent", EffectValue: -20,
	}
	otherTenantResource := uuid.New().String()
	tests := []struct {
		name string
		edit func(*UpsertPricingRuleReq)
	}{
		{"empty window", func(r *UpsertPricingRuleReq) { r.EndMinute = r.StartMinute }},
		{"negative start", func(r *UpsertPricingRuleReq) { r.StartMinute = -1 }},
		{"day out of range", func(r *UpsertPricingRuleReq) { r.Days = []int64{7} }},
		{"missing resource", func(r *UpsertPricingRuleReq) { r.Scope = "resource" }},
		{"bad resource ID", func(r *UpsertPricingRuleReq) { r.Scope = "resource"; bad := "wrong"; r.ResourceID = &bad }},
		{"resource on all scope", func(r *UpsertPricingRuleReq) { r.ResourceID = &otherTenantResource }},
		{"unknown effect", func(r *UpsertPricingRuleReq) { r.EffectType = "multiply" }},
		{"zero effect", func(r *UpsertPricingRuleReq) { r.EffectValue = 0 }},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := valid
			tt.edit(&req)
			if err := validatePricingRule(req); !errors.Is(err, ErrInvalidPricingRule) {
				t.Fatalf("got %v, want ErrInvalidPricingRule", err)
			}
		})
	}
	if err := validatePricingRule(valid); err != nil {
		t.Fatalf("valid rule rejected: %v", err)
	}
	overnight := valid
	overnight.StartMinute = 22 * 60
	overnight.EndMinute = 2 * 60
	if err := validatePricingRule(overnight); err != nil {
		t.Fatalf("overnight rule rejected: %v", err)
	}
}

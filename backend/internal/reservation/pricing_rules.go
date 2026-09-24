package reservation

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/access"
	"github.com/lib/pq"
)

// PricingRule — aturan harga fleksibel (v1: berbasis waktu). Diterapkan pada
// subtotal booking SEBELUM promo. Enforcement dorman: hanya diterapkan bila plan
// tenant punya fitur (dicek terpisah), tapi data tetap tersimpan.
type PricingRule struct {
	ID          uuid.UUID  `db:"id" json:"id"`
	TenantID    uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	Name        string     `db:"name" json:"name"`
	Active      bool       `db:"active" json:"active"`
	Priority    int        `db:"priority" json:"priority"`
	Scope       string     `db:"scope" json:"scope"` // all | resource
	ResourceID  *uuid.UUID `db:"resource_id" json:"resource_id,omitempty"`
	Days        pq.Int64Array `db:"days" json:"days"` // 0=Min..6=Sab; kosong=semua
	StartMinute int        `db:"start_minute" json:"start_minute"`
	EndMinute   int        `db:"end_minute" json:"end_minute"`
	EffectType  string     `db:"effect_type" json:"effect_type"` // percent | amount
	EffectValue float64    `db:"effect_value" json:"effect_value"`
	CreatedAt   time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt   time.Time  `db:"updated_at" json:"updated_at"`
}

// AppliedPricingRule — jejak aturan yang benar-benar terpakai (untuk ditampilkan).
type AppliedPricingRule struct {
	Name   string  `json:"name"`
	Delta  float64 `json:"delta"` // perubahan Rp (negatif = diskon)
}

type UpsertPricingRuleReq struct {
	Name        string   `json:"name" binding:"required"`
	Active      *bool    `json:"active"`
	Priority    int      `json:"priority"`
	Scope       string   `json:"scope"`
	ResourceID  *string  `json:"resource_id"`
	Days        []int64  `json:"days"`
	StartMinute int      `json:"start_minute"`
	EndMinute   int      `json:"end_minute"`
	EffectType  string   `json:"effect_type"`
	EffectValue float64  `json:"effect_value"`
}

// ── Engine (murni) ──────────────────────────────────────────────────────────
// applyPricingRules menerapkan aturan yang cocok terhadap subtotal, urut
// priority DESC. Persen dihitung dari subtotal AWAL (bukan berjenjang) agar
// deterministik; nominal ditambах langsung. Hasil di-clamp minimal 0.
func applyPricingRules(rules []PricingRule, resourceID uuid.UUID, localStart time.Time, subtotal float64) (float64, []AppliedPricingRule) {
	if subtotal <= 0 || len(rules) == 0 {
		return subtotal, nil
	}
	dow := int(localStart.Weekday()) // 0=Min..6=Sab
	minuteOfDay := localStart.Hour()*60 + localStart.Minute()
	base := subtotal
	total := subtotal
	applied := make([]AppliedPricingRule, 0, 2)

	for _, r := range rules {
		if !r.Active {
			continue
		}
		if r.Scope == "resource" && (r.ResourceID == nil || *r.ResourceID != resourceID) {
			continue
		}
		if !ruleMatchesDay(r.Days, dow) {
			continue
		}
		if minuteOfDay < r.StartMinute || minuteOfDay >= r.EndMinute {
			continue
		}
		var delta float64
		if r.EffectType == "amount" {
			delta = r.EffectValue
		} else { // percent
			delta = base * (r.EffectValue / 100.0)
		}
		if delta == 0 {
			continue
		}
		total += delta
		applied = append(applied, AppliedPricingRule{Name: r.Name, Delta: delta})
	}
	if total < 0 {
		total = 0
	}
	return total, applied
}

func ruleMatchesDay(days pq.Int64Array, dow int) bool {
	if len(days) == 0 {
		return true // kosong = semua hari
	}
	for _, d := range days {
		if int(d) == dow {
			return true
		}
	}
	return false
}

// pricingRulesActive — dorman-aware: true bila plan tenant berhak fitur.
func (s *Service) pricingRulesActive(ctx context.Context, tenantID uuid.UUID) bool {
	plan, status, periodEnd, err := s.repo.getTenantBillingStateForPricing(ctx, tenantID)
	if err != nil {
		return false
	}
	return access.HasFeature(plan, status, access.FeaturePricingRulesFlexible, periodEnd)
}

// applyTenantPricingRules — helper terpakai di Preview/Create: bila fitur aktif,
// ambil aturan aktif & terapkan. Mengembalikan (harga, jejak). Aman dipanggil
// walau tak berhak (kembalikan subtotal apa adanya).
func (s *Service) applyTenantPricingRules(ctx context.Context, tenantID, resourceID uuid.UUID, localStart time.Time, subtotal float64) (float64, []AppliedPricingRule) {
	if !s.pricingRulesActive(ctx, tenantID) {
		return subtotal, nil
	}
	rules, err := s.repo.ListActivePricingRules(ctx, tenantID)
	if err != nil || len(rules) == 0 {
		return subtotal, nil
	}
	return applyPricingRules(rules, resourceID, localStart, subtotal)
}

// ── Repository ──────────────────────────────────────────────────────────────
func (r *Repository) getTenantBillingStateForPricing(ctx context.Context, tenantID uuid.UUID) (plan, status string, periodEnd *time.Time, err error) {
	var row struct {
		Plan      string     `db:"plan"`
		Status    string     `db:"subscription_status"`
		PeriodEnd *time.Time `db:"subscription_current_period_end"`
	}
	err = r.db.GetContext(ctx, &row,
		`SELECT plan, subscription_status, subscription_current_period_end FROM tenants WHERE id = $1 LIMIT 1`, tenantID)
	if err != nil {
		return "", "", nil, err
	}
	return row.Plan, row.Status, row.PeriodEnd, nil
}

func (r *Repository) ListActivePricingRules(ctx context.Context, tenantID uuid.UUID) ([]PricingRule, error) {
	rules := make([]PricingRule, 0, 8)
	err := r.db.SelectContext(ctx, &rules, `
		SELECT id, tenant_id, name, active, priority, scope, resource_id, days,
		       start_minute, end_minute, effect_type, effect_value, created_at, updated_at
		FROM pricing_rules
		WHERE tenant_id = $1 AND active = TRUE
		ORDER BY priority DESC, created_at ASC`, tenantID)
	return rules, err
}

func (r *Repository) ListPricingRules(ctx context.Context, tenantID uuid.UUID) ([]PricingRule, error) {
	rules := make([]PricingRule, 0, 8)
	err := r.db.SelectContext(ctx, &rules, `
		SELECT id, tenant_id, name, active, priority, scope, resource_id, days,
		       start_minute, end_minute, effect_type, effect_value, created_at, updated_at
		FROM pricing_rules
		WHERE tenant_id = $1
		ORDER BY priority DESC, created_at ASC`, tenantID)
	return rules, err
}

func (r *Repository) CreatePricingRule(ctx context.Context, tenantID uuid.UUID, req UpsertPricingRuleReq) (*PricingRule, error) {
	active := true
	if req.Active != nil {
		active = *req.Active
	}
	var resID *uuid.UUID
	if req.ResourceID != nil {
		if id, err := uuid.Parse(*req.ResourceID); err == nil {
			resID = &id
		}
	}
	var out PricingRule
	err := r.db.GetContext(ctx, &out, `
		INSERT INTO pricing_rules
			(tenant_id, name, active, priority, scope, resource_id, days,
			 start_minute, end_minute, effect_type, effect_value)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
		RETURNING id, tenant_id, name, active, priority, scope, resource_id, days,
		          start_minute, end_minute, effect_type, effect_value, created_at, updated_at`,
		tenantID, req.Name, active, req.Priority, normalizeScope(req.Scope), resID,
		pq.Int64Array(req.Days), req.StartMinute, clampEndMinute(req.EndMinute),
		normalizeEffectType(req.EffectType), req.EffectValue)
	if err != nil {
		return nil, err
	}
	return &out, nil
}

func (r *Repository) UpdatePricingRule(ctx context.Context, id, tenantID uuid.UUID, req UpsertPricingRuleReq) (*PricingRule, error) {
	active := true
	if req.Active != nil {
		active = *req.Active
	}
	var resID *uuid.UUID
	if req.ResourceID != nil {
		if pid, err := uuid.Parse(*req.ResourceID); err == nil {
			resID = &pid
		}
	}
	var out PricingRule
	err := r.db.GetContext(ctx, &out, `
		UPDATE pricing_rules SET
			name=$3, active=$4, priority=$5, scope=$6, resource_id=$7, days=$8,
			start_minute=$9, end_minute=$10, effect_type=$11, effect_value=$12, updated_at=now()
		WHERE id=$1 AND tenant_id=$2
		RETURNING id, tenant_id, name, active, priority, scope, resource_id, days,
		          start_minute, end_minute, effect_type, effect_value, created_at, updated_at`,
		id, tenantID, req.Name, active, req.Priority, normalizeScope(req.Scope), resID,
		pq.Int64Array(req.Days), req.StartMinute, clampEndMinute(req.EndMinute),
		normalizeEffectType(req.EffectType), req.EffectValue)
	if err != nil {
		return nil, err
	}
	return &out, nil
}

func (r *Repository) DeletePricingRule(ctx context.Context, id, tenantID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx,
		`DELETE FROM pricing_rules WHERE id=$1 AND tenant_id=$2`, id, tenantID)
	return err
}

func normalizeScope(s string) string {
	if s == "resource" {
		return "resource"
	}
	return "all"
}

func normalizeEffectType(s string) string {
	if s == "amount" {
		return "amount"
	}
	return "percent"
}

func clampEndMinute(m int) int {
	if m <= 0 || m > 1440 {
		return 1440
	}
	return m
}

// ── Service CRUD ────────────────────────────────────────────────────────────
func (s *Service) ListPricingRules(ctx context.Context, tenantID string) ([]PricingRule, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.ListPricingRules(ctx, tID)
}

func (s *Service) CreatePricingRule(ctx context.Context, tenantID string, req UpsertPricingRuleReq) (*PricingRule, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.CreatePricingRule(ctx, tID, req)
}

func (s *Service) UpdatePricingRule(ctx context.Context, id, tenantID string, req UpsertPricingRuleReq) (*PricingRule, error) {
	rID, err := uuid.Parse(id)
	if err != nil {
		return nil, err
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.UpdatePricingRule(ctx, rID, tID, req)
}

func (s *Service) DeletePricingRule(ctx context.Context, id, tenantID string) error {
	rID, err := uuid.Parse(id)
	if err != nil {
		return err
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return err
	}
	return s.repo.DeletePricingRule(ctx, rID, tID)
}

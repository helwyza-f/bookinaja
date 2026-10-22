package reservation

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/pricing"
	"github.com/lib/pq"
)

// PricingRule — aturan harga fleksibel (v1: berbasis waktu). Diterapkan pada
// subtotal booking SEBELUM promo. Enforcement dorman: hanya diterapkan bila plan
// tenant punya fitur (dicek terpisah), tapi data tetap tersimpan.
type PricingRule struct {
	ID          uuid.UUID     `db:"id" json:"id"`
	TenantID    uuid.UUID     `db:"tenant_id" json:"tenant_id"`
	Name        string        `db:"name" json:"name"`
	Active      bool          `db:"active" json:"active"`
	Priority    int           `db:"priority" json:"priority"`
	Scope       string        `db:"scope" json:"scope"` // all | resource
	ResourceID  *uuid.UUID    `db:"resource_id" json:"resource_id,omitempty"`
	Days        pq.Int64Array `db:"days" json:"days"` // 0=Min..6=Sab; kosong=semua
	StartMinute int           `db:"start_minute" json:"start_minute"`
	EndMinute   int           `db:"end_minute" json:"end_minute"`
	EffectType  string        `db:"effect_type" json:"effect_type"` // percent | amount
	EffectValue float64       `db:"effect_value" json:"effect_value"`
	Audience    string        `db:"audience" json:"audience"` // all | member
	CreatedAt   time.Time     `db:"created_at" json:"created_at"`
	UpdatedAt   time.Time     `db:"updated_at" json:"updated_at"`
}

type UpsertPricingRuleReq struct {
	Name        string  `json:"name" binding:"required"`
	Active      *bool   `json:"active"`
	Priority    int     `json:"priority"`
	Scope       string  `json:"scope"`
	ResourceID  *string `json:"resource_id"`
	Days        []int64 `json:"days"`
	StartMinute int     `json:"start_minute"`
	EndMinute   int     `json:"end_minute"`
	EffectType  string  `json:"effect_type"`
	EffectValue float64 `json:"effect_value"`
	Audience    string  `json:"audience"` // all | member (default all)
}

var ErrInvalidPricingRule = errors.New("aturan harga tidak valid")

// normalizeAudience → 'member' hanya bila eksplisit, selain itu 'all'.
func normalizeAudience(v string) string {
	if strings.TrimSpace(strings.ToLower(v)) == "member" {
		return "member"
	}
	return "all"
}

func validatePricingRule(req UpsertPricingRuleReq) error {
	if name := strings.TrimSpace(req.Name); name == "" || len(name) > 120 {
		return fmt.Errorf("%w: nama wajib diisi (maksimal 120 karakter)", ErrInvalidPricingRule)
	}
	if req.Scope != "all" && req.Scope != "resource" {
		return fmt.Errorf("%w: scope harus all atau resource", ErrInvalidPricingRule)
	}
	if req.Scope == "resource" {
		if req.ResourceID == nil {
			return fmt.Errorf("%w: resource_id wajib diisi", ErrInvalidPricingRule)
		}
		if _, err := uuid.Parse(*req.ResourceID); err != nil {
			return fmt.Errorf("%w: resource_id tidak valid", ErrInvalidPricingRule)
		}
	} else if req.ResourceID != nil && strings.TrimSpace(*req.ResourceID) != "" {
		return fmt.Errorf("%w: resource_id hanya untuk scope resource", ErrInvalidPricingRule)
	}
	if req.StartMinute < 0 || req.StartMinute >= 1440 || req.EndMinute <= 0 || req.EndMinute > 1440 || req.EndMinute == req.StartMinute {
		return fmt.Errorf("%w: rentang jam tidak valid", ErrInvalidPricingRule)
	}
	for _, day := range req.Days {
		if day < 0 || day > 6 {
			return fmt.Errorf("%w: hari harus 0 sampai 6", ErrInvalidPricingRule)
		}
	}
	if req.EffectType != "percent" && req.EffectType != "amount" {
		return fmt.Errorf("%w: effect_type tidak valid", ErrInvalidPricingRule)
	}
	if math.IsNaN(req.EffectValue) || math.IsInf(req.EffectValue, 0) || req.EffectValue == 0 || math.Abs(req.EffectValue) > 9999999999.99 {
		return fmt.Errorf("%w: nilai efek tidak valid", ErrInvalidPricingRule)
	}
	return nil
}

func defaultPricingRuleFields(req UpsertPricingRuleReq) UpsertPricingRuleReq {
	if req.Scope == "" {
		req.Scope = "all"
	}
	if req.EffectType == "" {
		req.EffectType = "percent"
	}
	if req.EndMinute == 0 {
		req.EndMinute = 1440
	}
	return req
}

func (r *Repository) validatePricingRuleResource(ctx context.Context, tenantID uuid.UUID, req UpsertPricingRuleReq) error {
	if req.Scope != "resource" {
		return nil
	}
	id, _ := uuid.Parse(*req.ResourceID)
	var exists bool
	if err := r.db.GetContext(ctx, &exists, `SELECT EXISTS(SELECT 1 FROM resources WHERE id = $1 AND tenant_id = $2 AND COALESCE(status, '') <> 'deleted')`, id, tenantID); err != nil {
		return err
	}
	if !exists {
		return fmt.Errorf("%w: unit tidak ditemukan pada tenant ini", ErrInvalidPricingRule)
	}
	return nil
}

// applyTenantPricingRules — helper terpakai di Preview/Create: delegasi ke engine
// bersama (internal/pricing). Dorman-aware & aman dipanggil walau tak berhak
// (kembalikan base apa adanya). Diterapkan pada harga baris booking DASAR saja
// (bukan add-on/biaya/promo), sesuai kontrak v1.
func (s *Service) applyTenantPricingRules(ctx context.Context, tenantID, resourceID uuid.UUID, localStart time.Time, base float64, isMember bool) (float64, []pricing.Applied) {
	return s.pricing.EffectiveBase(ctx, tenantID, resourceID, localStart, base, isMember)
}

// ── Repository ──────────────────────────────────────────────────────────────
func (r *Repository) ListPricingRules(ctx context.Context, tenantID uuid.UUID) ([]PricingRule, error) {
	rules := make([]PricingRule, 0, 8)
	err := r.db.SelectContext(ctx, &rules, `
		SELECT id, tenant_id, name, active, priority, scope, resource_id, days,
		       start_minute, end_minute, effect_type, effect_value, audience, created_at, updated_at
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
			 start_minute, end_minute, effect_type, effect_value, audience)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
		RETURNING id, tenant_id, name, active, priority, scope, resource_id, days,
		          start_minute, end_minute, effect_type, effect_value, audience, created_at, updated_at`,
		tenantID, req.Name, active, req.Priority, normalizeScope(req.Scope), resID,
		pq.Int64Array(req.Days), req.StartMinute, clampEndMinute(req.EndMinute),
		normalizeEffectType(req.EffectType), req.EffectValue, normalizeAudience(req.Audience))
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
			start_minute=$9, end_minute=$10, effect_type=$11, effect_value=$12, audience=$13, updated_at=now()
		WHERE id=$1 AND tenant_id=$2
		RETURNING id, tenant_id, name, active, priority, scope, resource_id, days,
		          start_minute, end_minute, effect_type, effect_value, audience, created_at, updated_at`,
		id, tenantID, req.Name, active, req.Priority, normalizeScope(req.Scope), resID,
		pq.Int64Array(req.Days), req.StartMinute, clampEndMinute(req.EndMinute),
		normalizeEffectType(req.EffectType), req.EffectValue, normalizeAudience(req.Audience))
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
	req = defaultPricingRuleFields(req)
	if err := validatePricingRule(req); err != nil {
		return nil, err
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	if err := s.repo.validatePricingRuleResource(ctx, tID, req); err != nil {
		return nil, err
	}
	return s.repo.CreatePricingRule(ctx, tID, req)
}

func (s *Service) UpdatePricingRule(ctx context.Context, id, tenantID string, req UpsertPricingRuleReq) (*PricingRule, error) {
	req = defaultPricingRuleFields(req)
	if err := validatePricingRule(req); err != nil {
		return nil, err
	}
	rID, err := uuid.Parse(id)
	if err != nil {
		return nil, err
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	if err := s.repo.validatePricingRuleResource(ctx, tID, req); err != nil {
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

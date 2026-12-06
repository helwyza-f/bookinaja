// Package pricing berisi engine aturan harga fleksibel (happy hour / peak
// pricing) yang dipakai lintas-surface: booking (reservation) dan kasir/POS
// (sales). Engine murni (Apply) tak menyentuh DB; Engine dengan DB (Loader)
// menangani gating fitur + pemuatan aturan aktif. Satu sumber kebenaran agar
// booking dan POS tak pernah divergen.
package pricing

import (
	"context"
	"math"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"

	"github.com/helwiza/backend/internal/platform/access"
)

// Rule - representasi murni satu aturan harga (tanpa tag DB). reservation &
// sales memetakan baris pricing_rules mereka ke tipe ini sebelum Apply.
type Rule struct {
	Name        string     `json:"name"`
	Active      bool       `json:"active"`
	Priority    int        `json:"priority"`
	Scope       string     `json:"scope"` // all | resource
	ResourceID  *uuid.UUID `json:"resource_id,omitempty"`
	Days        []int64    `json:"days"` // 0=Min..6=Sab; kosong = semua hari
	StartMinute int        `json:"start_minute"`
	EndMinute   int        `json:"end_minute"`
	EffectType  string     `json:"effect_type"`     // percent | amount
	EffectValue float64    `json:"effect_value"`
	Audience    string     `json:"audience"` // all | member (member = hanya anggota)
}

// Applied - jejak satu aturan yang benar-benar terpakai (untuk snapshot & nota).
type Applied struct {
	Name  string  `json:"name"`
	Delta float64 `json:"delta"` // perubahan Rp pada base (negatif = diskon)
}

// TotalDelta menjumlah seluruh delta aturan terpakai.
func TotalDelta(applied []Applied) float64 {
	var sum float64
	for _, a := range applied {
		sum += a.Delta
	}
	return sum
}

// Apply menerapkan aturan yang cocok terhadap SATU angka base (mis. harga baris
// booking dasar, atau harga baris POS), urut priority DESC. Persen dihitung dari
// base AWAL (bukan berjenjang) agar deterministik; nominal ditambah langsung.
// Aturan ber-scope 'resource' hanya cocok bila resourceID sama - untuk POS,
// kirim uuid.Nil agar hanya aturan 'all' yang berlaku. Hasil di-clamp minimal 0.
func Apply(rules []Rule, resourceID uuid.UUID, localStart time.Time, base float64, isMember bool) (float64, []Applied) {
	if base <= 0 || len(rules) == 0 {
		return base, nil
	}
	dow := int(localStart.Weekday()) // 0=Min..6=Sab
	minuteOfDay := localStart.Hour()*60 + localStart.Minute()
	total := base
	applied := make([]Applied, 0, 2)

	for _, r := range rules {
		if !r.Active {
			continue
		}
		// Aturan ber-audience 'member' hanya berlaku untuk anggota resmi.
		if r.Audience == "member" && !isMember {
			continue
		}
		if r.Scope == "resource" && (r.ResourceID == nil || *r.ResourceID != resourceID) {
			continue
		}
		if !matchesWindow(r, dow, minuteOfDay) {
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
		if total+delta < 0 {
			delta = -total
		}
		if delta == 0 {
			continue
		}
		total += delta
		applied = append(applied, Applied{Name: r.Name, Delta: delta})
	}
	if len(applied) == 0 {
		return base, nil
	}
	// Rupiah pada booking, POS, dan nota harus memakai pembulatan yang sama.
	rounded := math.Round(total)
	applied[len(applied)-1].Delta += rounded - total
	total = rounded
	return total, applied
}

func matchesWindow(r Rule, dow, minute int) bool {
	if r.EndMinute > r.StartMinute {
		return matchesDay(r.Days, dow) && minute >= r.StartMinute && minute < r.EndMinute
	}
	// Rentang lintas tengah malam memakai hari ketika aturan DIMULAI.
	return (minute >= r.StartMinute && matchesDay(r.Days, dow)) ||
		(minute < r.EndMinute && matchesDay(r.Days, (dow+6)%7))
}

func matchesDay(days []int64, dow int) bool {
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

// ── Engine (DB-aware) ────────────────────────────────────────────────────────

// Engine memuat aturan aktif tenant + gating fitur plan, lalu menerapkan.
type Engine struct {
	db *sqlx.DB
}

// New membangun Engine dari koneksi DB bersama.
func New(db *sqlx.DB) *Engine { return &Engine{db: db} }

// EffectiveBase menghitung harga efektif atas satu base untuk tenant tertentu.
// Dorman-aware: bila plan tenant tak berhak fitur, kembalikan base apa adanya.
// Aman dipanggil walau engine nil (kembalikan base).
func (e *Engine) EffectiveBase(ctx context.Context, tenantID, resourceID uuid.UUID, localStart time.Time, base float64, isMember bool) (float64, []Applied) {
	if e == nil || base <= 0 {
		return base, nil
	}
	if !e.active(ctx, tenantID) {
		return base, nil
	}
	rules, err := e.loadActive(ctx, tenantID)
	if err != nil || len(rules) == 0 {
		return base, nil
	}
	return Apply(rules, resourceID, localStart, base, isMember)
}

// Enabled melaporkan apakah fitur pricing rules aktif untuk tenant (untuk katalog
// menghindari query aturan bila dorman).
func (e *Engine) Enabled(ctx context.Context, tenantID uuid.UUID) bool {
	if e == nil {
		return false
	}
	return e.active(ctx, tenantID)
}

// ActiveRules mengambil definisi rule saat order dibuat. Hasilnya dapat disimpan
// sebagai snapshot agar perubahan plan atau rule tidak mengubah bon terbuka.
func (e *Engine) ActiveRules(ctx context.Context, tenantID uuid.UUID) ([]Rule, error) {
	if e == nil || !e.active(ctx, tenantID) {
		return []Rule{}, nil
	}
	return e.loadActive(ctx, tenantID)
}

func (e *Engine) active(ctx context.Context, tenantID uuid.UUID) bool {
	var row struct {
		Plan      string     `db:"plan"`
		Status    string     `db:"subscription_status"`
		PeriodEnd *time.Time `db:"subscription_current_period_end"`
	}
	err := e.db.GetContext(ctx, &row,
		`SELECT plan, subscription_status, subscription_current_period_end
		   FROM tenants WHERE id = $1 LIMIT 1`, tenantID)
	if err != nil {
		return false
	}
	return access.HasFeature(row.Plan, row.Status, access.FeaturePricingRulesFlexible, row.PeriodEnd)
}

func (e *Engine) loadActive(ctx context.Context, tenantID uuid.UUID) ([]Rule, error) {
	var rows []ruleRow
	err := e.db.SelectContext(ctx, &rows, `
		SELECT name, active, priority, scope, resource_id, days,
		       start_minute, end_minute, effect_type, effect_value, audience
		FROM pricing_rules
		WHERE tenant_id = $1 AND active = TRUE
		ORDER BY priority DESC, created_at ASC`, tenantID)
	if err != nil {
		return nil, err
	}
	out := make([]Rule, 0, len(rows))
	for _, r := range rows {
		out = append(out, Rule{
			Name:        r.Name,
			Active:      r.Active,
			Priority:    r.Priority,
			Scope:       r.Scope,
			ResourceID:  r.ResourceID,
			Days:        []int64(r.Days),
			StartMinute: r.StartMinute,
			EndMinute:   r.EndMinute,
			EffectType:  r.EffectType,
			EffectValue: r.EffectValue,
			Audience:    r.Audience,
		})
	}
	return out, nil
}

type ruleRow struct {
	Name        string        `db:"name"`
	Active      bool          `db:"active"`
	Priority    int           `db:"priority"`
	Scope       string        `db:"scope"`
	ResourceID  *uuid.UUID    `db:"resource_id"`
	Days        pq.Int64Array `db:"days"`
	StartMinute int           `db:"start_minute"`
	EndMinute   int           `db:"end_minute"`
	EffectType  string        `db:"effect_type"`
	EffectValue float64       `db:"effect_value"`
	Audience    string        `db:"audience"`
}

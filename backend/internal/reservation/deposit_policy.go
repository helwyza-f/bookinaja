package reservation

import (
	"context"
	"database/sql"
	"math"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/tenant"
)

// DepositPolicy = kebijakan bayar efektif satu booking.
type DepositPolicy struct {
	Mode        string
	Percentage  float64
	Nominal     float64 // > 0 = DP nominal tetap (hanya dari setelan tenant, mode partial)
	HoldMinutes int     // lama slot ditahan menunggu pembayaran
}

const defaultHoldMinutes = holdMinutes

// ResolveDepositPolicyFull = ResolveDepositPolicy + DP nominal & batas waktu bayar.
// Override per-unit (persentase) tetap menang atas DP nominal tenant.
func (r *Repository) ResolveDepositPolicyFull(ctx context.Context, tenantID, resourceID uuid.UUID) (DepositPolicy, error) {
	mode, pct, err := r.ResolveDepositPolicy(ctx, tenantID, resourceID)
	if err != nil {
		return DepositPolicy{}, err
	}
	policy := DepositPolicy{Mode: mode, Percentage: pct, HoldMinutes: defaultHoldMinutes}

	var extras struct {
		Nominal     float64 `db:"dp_nominal"`
		HoldMinutes int     `db:"payment_hold_minutes"`
	}
	if err := r.db.GetContext(ctx, &extras, `
		SELECT dp_nominal, payment_hold_minutes FROM tenant_deposit_settings WHERE tenant_id = $1`, tenantID); err != nil {
		if err == sql.ErrNoRows {
			return policy, nil
		}
		return DepositPolicy{}, err
	}
	if extras.HoldMinutes >= 5 {
		policy.HoldMinutes = extras.HoldMinutes
	}

	var overridden bool
	_ = r.db.GetContext(ctx, &overridden, `
		SELECT COALESCE(bool_or(override_dp), false) FROM tenant_resource_deposit_overrides
		WHERE tenant_id = $1 AND resource_id = $2`, tenantID, resourceID)
	if !overridden && mode == tenant.PaymentModePartial && extras.Nominal > 0 {
		policy.Nominal = extras.Nominal
	}
	return policy, nil
}

// lifecycleForPolicy = resolveBookingLifecycle + DP nominal tetap.
func lifecycleForPolicy(grandTotal float64, p DepositPolicy) (status string, depositAmount float64, paidAmount float64, balanceDue float64, paymentStatus string, paymentMethod string) {
	status, depositAmount, paidAmount, balanceDue, paymentStatus, paymentMethod = resolveBookingLifecycle(grandTotal, p.Mode, p.Percentage)
	if p.Nominal > 0 && p.Mode == tenant.PaymentModePartial && grandTotal > 0 {
		depositAmount = math.Min(math.Round(p.Nominal), grandTotal)
		balanceDue = math.Max(grandTotal-depositAmount, 0)
	}
	return
}

// Package membership mengimplementasikan kartu stempel / membership reward
// per-tenant (Loyalty Fase 2). Customer tetap global; seluruh state loyalty
// (progress, reward credit, ledger) disimpan per-tenant di entitas membership,
// BUKAN di tabel customers. Lihat docs/tenant-membership-implementation-plan.md.
package membership

import (
	"database/sql/driver"
	"fmt"
	"time"

	"github.com/google/uuid"
)

// Status program.
const (
	ProgramStatusActive          = "active"
	ProgramStatusSuspendedByPlan = "suspended_by_plan"
	ProgramStatusInactive        = "inactive"
)

// Mode & tipe reward (v1).
const (
	JoinModeAuto            = "auto"
	RewardModePurchaseCount = "purchase_count"
	CountModeVisit          = "visit"
	CountModeItem           = "item"
	RewardTypeFreeItem      = "free_item"
	RewardTypeDiscount      = "discount"
)

// Event ledger.
const (
	EventAutoJoined       = "auto_joined"
	EventPurchaseEarned   = "purchase_earned"
	EventRewardIssued     = "reward_issued"
	EventRewardReserved   = "reward_reserved"
	EventRewardRedeemed   = "reward_redeemed"
	EventRewardReleased   = "reward_released"
	EventManualAdjustment = "manual_adjustment"
	EventPurchaseReversed = "purchase_reversed"
)

// JSONRaw = pembungkus JSON mentah untuk kolom jsonb yang bisa NULL. Berbeda dgn
// json.RawMessage: implement sql.Scanner (tahan NULL) + driver.Valuer, sekaligus
// marshal/unmarshal sebagai JSON apa adanya (bukan base64 seperti []byte).
type JSONRaw []byte

func (j *JSONRaw) Scan(src any) error {
	switch v := src.(type) {
	case nil:
		*j = nil
	case []byte:
		*j = append([]byte(nil), v...)
	case string:
		*j = []byte(v)
	default:
		return fmt.Errorf("JSONRaw: tipe scan tak didukung %T", src)
	}
	return nil
}

func (j JSONRaw) Value() (driver.Value, error) {
	if len(j) == 0 {
		return nil, nil
	}
	return []byte(j), nil
}

func (j JSONRaw) MarshalJSON() ([]byte, error) {
	if len(j) == 0 {
		return []byte("null"), nil
	}
	return j, nil
}

func (j *JSONRaw) UnmarshalJSON(b []byte) error {
	if len(b) == 0 || string(b) == "null" {
		*j = nil
		return nil
	}
	*j = append([]byte(nil), b...)
	return nil
}

// Program = konfigurasi kartu stempel satu tenant (v1: satu program/tenant).
type Program struct {
	ID                uuid.UUID  `db:"id" json:"id"`
	TenantID          uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	Name              string     `db:"name" json:"name"`
	Status            string     `db:"status" json:"status"`
	JoinMode          string     `db:"join_mode" json:"join_mode"`
	RewardMode        string     `db:"reward_mode" json:"reward_mode"`
	Threshold         int        `db:"threshold" json:"threshold"`
	CountMode         string  `db:"count_mode" json:"count_mode"`
	ItemScope         JSONRaw `db:"item_scope" json:"item_scope,omitempty"`
	RewardType        string  `db:"reward_type" json:"reward_type"`
	RewardValue       JSONRaw `db:"reward_value" json:"reward_value,omitempty"`
	MaxDiscountAmount *int64     `db:"max_discount_amount" json:"max_discount_amount,omitempty"`
	IsActive          bool       `db:"is_active" json:"is_active"`
	CreatedAt         time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt         time.Time  `db:"updated_at" json:"updated_at"`
}

// Membership = relasi resmi customer global ↔ tenant.
type Membership struct {
	ID               uuid.UUID  `db:"id" json:"id"`
	TenantID         uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	CustomerID       uuid.UUID  `db:"customer_id" json:"customer_id"`
	ProgramID        uuid.UUID  `db:"program_id" json:"program_id"`
	MembershipStatus string     `db:"membership_status" json:"membership_status"`
	JoinedAt         time.Time  `db:"joined_at" json:"joined_at"`
	ApprovedAt       *time.Time `db:"approved_at" json:"approved_at,omitempty"`
	EnrollmentSource string     `db:"enrollment_source" json:"enrollment_source"`
	CurrentTierCode  *string    `db:"current_tier_code" json:"current_tier_code,omitempty"`
	LastActivityAt   *time.Time `db:"last_activity_at" json:"last_activity_at,omitempty"`
	CreatedAt        time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt        time.Time  `db:"updated_at" json:"updated_at"`
}

// Wallet = state cepat-baca progress & reward credit (1:1 dgn Membership).
type Wallet struct {
	ID                        uuid.UUID  `db:"id" json:"id"`
	MembershipID              uuid.UUID  `db:"membership_id" json:"membership_id"`
	TenantID                  uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	CustomerID                uuid.UUID  `db:"customer_id" json:"customer_id"`
	CurrentCycleProgress      int        `db:"current_cycle_progress" json:"current_cycle_progress"`
	RewardCreditsAvailable    int        `db:"reward_credits_available" json:"reward_credits_available"`
	RewardCreditsReserved     int        `db:"reward_credits_reserved" json:"reward_credits_reserved"`
	RewardCreditsRedeemed     int        `db:"reward_credits_redeemed" json:"reward_credits_redeemed"`
	LifetimeEligiblePurchases int        `db:"lifetime_eligible_purchases" json:"lifetime_eligible_purchases"`
	LifetimeRewardIssued      int        `db:"lifetime_reward_issued" json:"lifetime_reward_issued"`
	LastEarnedAt              *time.Time `db:"last_earned_at" json:"last_earned_at,omitempty"`
	CreatedAt                 time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt                 time.Time  `db:"updated_at" json:"updated_at"`
}

// LedgerEntry = satu perubahan state (audit trail).
type LedgerEntry struct {
	ID           uuid.UUID  `db:"id" json:"id"`
	MembershipID uuid.UUID  `db:"membership_id" json:"membership_id"`
	TenantID     uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	CustomerID   uuid.UUID  `db:"customer_id" json:"customer_id"`
	BookingID    *uuid.UUID `db:"booking_id" json:"booking_id,omitempty"`
	SalesOrderID *uuid.UUID `db:"sales_order_id" json:"sales_order_id,omitempty"`
	EventType    string     `db:"event_type" json:"event_type"`
	Quantity     int        `db:"quantity" json:"quantity"`
	Description  string     `db:"description" json:"description"`
	Metadata     []byte     `db:"metadata" json:"metadata,omitempty"`
	CreatedAt    time.Time  `db:"created_at" json:"created_at"`
}

// Summary = ringkasan membership+wallet untuk satu (tenant, customer). Dipakai
// API customer & detail pelanggan admin.
type Summary struct {
	Membership *Membership `json:"membership"`
	Wallet     *Wallet     `json:"wallet"`
	Program    *Program    `json:"program"`
}

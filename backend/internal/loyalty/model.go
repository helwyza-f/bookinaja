// Package loyalty mengimplementasikan Program Loyalti terpadu: satu modul, satu
// tipe (kind) per tenant, satu mesin earn/redeem, satu ledger, satu QR.
// Menggantikan konsep kartu stempel lama (modul membership). Customer tetap
// global; seluruh state loyalty disimpan per-tenant di loyalty_cards + ledger.
// Lihat docs/loyalty-program-spec.md.
package loyalty

import (
	"database/sql/driver"
	"fmt"
	"time"

	"github.com/google/uuid"
)

// Kind = tipe program loyalti (satu per tenant).
const (
	KindStamp      = "stamp"
	KindPoints     = "points"
	KindTier       = "tier"
	KindCoupon     = "coupon"
	KindBalance    = "balance"
	KindVisitPack  = "visit_pack"
	KindMembership = "membership"
)

// implemented = kind yang sudah punya logika earn/redeem penuh. Sisanya tampil
// "segera hadir" di pemilih & tak bisa diaktifkan.
var implemented = map[string]bool{
	KindStamp:  true,
	KindPoints: true,
}

// IsImplemented melaporkan apakah kind sudah berfungsi penuh (bukan "segera hadir").
func IsImplemented(kind string) bool { return implemented[kind] }

// Unit ledger (makna delta).
const (
	UnitStamp   = "stamp"
	UnitPoint   = "point"
	UnitBalance = "balance"
	UnitVisit   = "visit"
)

// UnitForKind memetakan kind program → unit ledger-nya (utk filter metrik).
func UnitForKind(kind string) string {
	switch kind {
	case KindPoints:
		return UnitPoint
	case KindBalance:
		return UnitBalance
	case KindVisitPack:
		return UnitVisit
	default:
		return UnitStamp
	}
}

// Reason ledger.
const (
	ReasonEarnBooking  = "earn_booking"
	ReasonEarnSale     = "earn_sale"
	ReasonEarnManual   = "earn_manual"
	ReasonRedeemReward = "redeem_reward"
	ReasonRedeemPoints = "redeem_points" // tukar poin → diskon checkout (Fase 1b)
	ReasonReverse      = "reverse"
	ReasonAdjustManual = "adjust_manual" // admin set jumlah stempel (migrasi data lama/koreksi); tanpa notif
)

// JSONRaw = pembungkus jsonb yang tahan NULL & marshal apa adanya (bukan base64).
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
		return []byte("{}"), nil
	}
	return []byte(j), nil
}

func (j JSONRaw) MarshalJSON() ([]byte, error) {
	if len(j) == 0 {
		return []byte("{}"), nil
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

// Program = konfigurasi loyalti satu tenant (satu program/tenant).
type Program struct {
	ID         uuid.UUID `db:"id" json:"id"`
	TenantID   uuid.UUID `db:"tenant_id" json:"tenant_id"`
	Kind       string    `db:"kind" json:"kind"`
	Active     bool      `db:"active" json:"active"`
	Name       string    `db:"name" json:"name"`
	BrandColor string    `db:"brand_color" json:"brand_color"`
	Config     JSONRaw   `db:"config" json:"config"`
	CreatedAt  time.Time `db:"created_at" json:"created_at"`
	UpdatedAt  time.Time `db:"updated_at" json:"updated_at"`
	// KindChangedAt: terakhir ganti tipe; ledger sebelum ini = tipe lama (disembunyikan).
	KindChangedAt *time.Time `db:"kind_changed_at" json:"kind_changed_at,omitempty"`
}

// Card = kartu loyalti satu (tenant, customer).
type Card struct {
	ID         uuid.UUID  `db:"id" json:"id"`
	TenantID   uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	CustomerID uuid.UUID  `db:"customer_id" json:"customer_id"`
	ProgramID  uuid.UUID  `db:"program_id" json:"program_id"`
	CardToken  string     `db:"card_token" json:"card_token"`
	Counter    float64    `db:"counter" json:"counter"`
	Target     *float64   `db:"target" json:"target,omitempty"`
	TierLabel  *string    `db:"tier_label" json:"tier_label,omitempty"`
	Status     *string    `db:"status" json:"status,omitempty"`
	ValidUntil *time.Time `db:"valid_until" json:"valid_until,omitempty"`
	CreatedAt  time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt  time.Time  `db:"updated_at" json:"updated_at"`
}

// LedgerEntry = satu mutasi kartu (audit + idempotensi).
type LedgerEntry struct {
	ID             uuid.UUID  `db:"id" json:"id"`
	TenantID       uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	CardID         uuid.UUID  `db:"card_id" json:"card_id"`
	CustomerID     uuid.UUID  `db:"customer_id" json:"customer_id"`
	Delta          float64    `db:"delta" json:"delta"`
	Unit           string     `db:"unit" json:"unit"`
	Reason         string     `db:"reason" json:"reason"`
	RefType        *string    `db:"ref_type" json:"ref_type,omitempty"`
	RefID          *uuid.UUID `db:"ref_id" json:"ref_id,omitempty"`
	Actor          *string    `db:"actor" json:"actor,omitempty"`
	IdempotencyKey *string    `db:"idempotency_key" json:"-"`
	CreatedAt      time.Time  `db:"created_at" json:"created_at"`
	// Penanda awareness (migrasi 000143): wajib dipetakan karena SELECT * pada
	// loyalty_ledger (RecentActivity/LedgerForCard) di sqlx safe-mode.
	NotifiedAt *time.Time `db:"notified_at" json:"-"`
}

// CardView = DTO seragam untuk 7 tipe; UI render dari sini (lihat spec §6).
type CardView struct {
	Kind        string     `json:"kind"`
	TenantID    uuid.UUID  `json:"tenant_id"`
	TenantName  string     `json:"tenant_name"`
	BrandColor  string     `json:"brand_color"`
	Primary     ValueLabel `json:"primary"`
	Secondary   string     `json:"secondary,omitempty"`
	Progress    *Progress  `json:"progress,omitempty"`
	TierLabel   *string    `json:"tier_label,omitempty"`
	Status      *string    `json:"status,omitempty"`
	ValidUntil  *time.Time `json:"valid_until,omitempty"`
	RewardReady bool       `json:"reward_ready"`
	// RewardReserved: hadiah yg sudah dipasang di booking/order belum selesai
	// (belum memotong stempel). RewardReady sudah memperhitungkannya.
	RewardReserved int    `json:"reward_reserved,omitempty"`
	RewardLabel    string `json:"reward_label,omitempty"`
	RewardValue    int64  `json:"reward_value,omitempty"` // nilai diskon hadiah (cap) - utk tombol tebus di booking
	QRToken        string `json:"qr_token"`
	Cardholder     string `json:"cardholder,omitempty"`
	// Tukar poin (kind=points, Fase 1b): saldo numerik + nilai tukar, dipakai UI
	// checkout (booking) utk menawarkan tukar poin ke customer login. EarnPerAmount/
	// EarnPoints menjelaskan cara dapat poin di detail kartu customer.
	PointsBalance   float64 `json:"points_balance,omitempty"`
	RpPerPoint      int64   `json:"rp_per_point,omitempty"`
	EarnPerAmount   int64   `json:"earn_per_amount,omitempty"`
	EarnPoints      int     `json:"earn_points,omitempty"`
	MinRedeemPoints int64   `json:"min_redeem_points,omitempty"`
}

// ValueLabel = angka utama + label kecil pada kartu.
type ValueLabel struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// Progress = x/target untuk kind yang punya target (stamp, visit_pack).
type Progress struct {
	Current float64 `json:"current"`
	Target  float64 `json:"target"`
}

package membership

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

type Service struct {
	repo *Repository
	db   *sqlx.DB
}

func NewService(repo *Repository, db *sqlx.DB) *Service {
	return &Service{repo: repo, db: db}
}

// DefaultProgram = konfigurasi awal saat tenant belum pernah menyimpan program.
func DefaultProgram(tenantID uuid.UUID) *Program {
	return &Program{
		TenantID:   tenantID,
		Name:       "Kartu Stempel",
		Status:     ProgramStatusInactive, // belum aktif sampai owner menyalakan
		JoinMode:   JoinModeAuto,
		RewardMode: RewardModePurchaseCount,
		Threshold:  5,
		CountMode:  CountModeVisit,
		RewardType: RewardTypeFreeItem,
		IsActive:   false,
	}
}

// GetProgram mengembalikan program tenant, atau default (belum tersimpan) bila
// belum ada — sehingga UI settings selalu punya bentuk yang bisa diedit.
func (s *Service) GetProgram(ctx context.Context, tenantID uuid.UUID) (*Program, error) {
	p, err := s.repo.GetProgram(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return DefaultProgram(tenantID), nil
	}
	return p, nil
}

// UpsertProgramReq = payload edit settings program.
type UpsertProgramReq struct {
	Name              string  `json:"name"`
	Enabled           bool    `json:"enabled"` // true → status active
	Threshold         int     `json:"threshold"`
	CountMode         string  `json:"count_mode"`
	ItemScope         JSONRaw `json:"item_scope,omitempty"` // JSON mentah (bukan base64 spt []byte)
	RewardType        string  `json:"reward_type"`
	RewardValue       JSONRaw `json:"reward_value,omitempty"`
	MaxDiscountAmount *int64  `json:"max_discount_amount,omitempty"`
}

func (s *Service) UpsertProgram(ctx context.Context, tenantID uuid.UUID, req UpsertProgramReq) (*Program, error) {
	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = "Kartu Stempel"
	}
	if req.Threshold <= 0 {
		return nil, errors.New("threshold harus lebih dari 0")
	}
	countMode := req.CountMode
	if countMode != CountModeVisit && countMode != CountModeItem {
		countMode = CountModeVisit
	}
	rewardType := req.RewardType
	if rewardType != RewardTypeFreeItem && rewardType != RewardTypeDiscount {
		rewardType = RewardTypeFreeItem
	}
	status := ProgramStatusInactive
	if req.Enabled {
		status = ProgramStatusActive
	}
	return s.repo.UpsertProgram(ctx, &Program{
		TenantID:          tenantID,
		Name:              name,
		Status:            status,
		JoinMode:          JoinModeAuto,
		RewardMode:        RewardModePurchaseCount,
		Threshold:         req.Threshold,
		CountMode:         countMode,
		ItemScope:         req.ItemScope,
		RewardType:        rewardType,
		RewardValue:       req.RewardValue,
		MaxDiscountAmount: req.MaxDiscountAmount,
		IsActive:          true,
	})
}

func (s *Service) Summary(ctx context.Context, tenantID, customerID uuid.UUID) (*Summary, error) {
	return s.repo.GetSummary(ctx, tenantID, customerID)
}

func (s *Service) ListMembers(ctx context.Context, tenantID uuid.UUID, limit, offset int) ([]MemberRow, error) {
	return s.repo.ListMembers(ctx, tenantID, limit, offset)
}

// ListCustomerMemberships = kartu stempel pelanggan di semua tenant (app customer).
func (s *Service) ListCustomerMemberships(ctx context.Context, customerID uuid.UUID) ([]CustomerMembershipRow, error) {
	return s.repo.ListByCustomer(ctx, customerID)
}

// CustomerMembershipHistory = histori stempel satu kartu milik customer.
func (s *Service) CustomerMembershipHistory(ctx context.Context, membershipID, customerID uuid.UUID) ([]LedgerEntry, error) {
	return s.repo.LedgerForCustomer(ctx, membershipID, customerID, 50)
}

// MemberDetail = membership + wallet + histori ledger untuk satu member.
type MemberDetail struct {
	Membership *Membership   `json:"membership"`
	Wallet     *Wallet       `json:"wallet"`
	Ledger     []LedgerEntry `json:"ledger"`
}

func (s *Service) MemberDetail(ctx context.Context, tenantID, membershipID uuid.UUID) (*MemberDetail, error) {
	var m Membership
	if err := s.db.GetContext(ctx, &m, `
		SELECT * FROM tenant_customer_memberships WHERE id = $1 AND tenant_id = $2`, membershipID, tenantID); err != nil {
		return nil, err
	}
	out := &MemberDetail{Membership: &m}
	var w Wallet
	if err := s.db.GetContext(ctx, &w, `SELECT * FROM tenant_membership_wallets WHERE membership_id = $1`, m.ID); err == nil {
		out.Wallet = &w
	}
	ledger, err := s.repo.ListLedger(ctx, m.ID, 100)
	if err != nil {
		return nil, err
	}
	out.Ledger = ledger
	return out, nil
}

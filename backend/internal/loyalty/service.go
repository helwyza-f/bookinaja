package loyalty

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"
)

// Service membungkus Repository dengan validasi & penyusunan DTO.
type Service struct {
	repo *Repository
}

func NewService(repo *Repository) *Service { return &Service{repo: repo} }

// GetProgram mengembalikan program tenant (nil bila belum ada).
func (s *Service) GetProgram(ctx context.Context, tenantID uuid.UUID) (*Program, error) {
	return s.repo.GetProgram(ctx, tenantID)
}

// UpsertProgramReq = payload set/ubah program loyalti.
type UpsertProgramReq struct {
	Kind       string  `json:"kind"`
	Active     bool    `json:"active"`
	Name       string  `json:"name"`
	BrandColor string  `json:"brand_color"`
	Config     JSONRaw `json:"config"`
}

// UpsertProgram memvalidasi & menyimpan program. Kind yang belum
// diimplementasikan ("segera hadir") ditolak.
func (s *Service) UpsertProgram(ctx context.Context, tenantID uuid.UUID, req UpsertProgramReq) (*Program, error) {
	kind := strings.TrimSpace(req.Kind)
	if !isKnownKind(kind) {
		return nil, errors.New("tipe loyalti tidak dikenal")
	}
	if !IsImplemented(kind) {
		return nil, errors.New("tipe ini belum tersedia (segera hadir)")
	}
	if err := ValidateConfig(kind, req.Config); err != nil {
		return nil, err
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = "Kartu Loyalti"
	}
	return s.repo.UpsertProgram(ctx, &Program{
		TenantID:   tenantID,
		Kind:       kind,
		Active:     req.Active,
		Name:       name,
		BrandColor: strings.TrimSpace(req.BrandColor),
		Config:     req.Config,
	})
}

// DashboardView = data layar dashboard admin: program + metrik + aktivitas.
type DashboardView struct {
	Program *Program      `json:"program"`
	Stats   *Stats        `json:"stats"`
	Recent  []ActivityRow `json:"recent"`
}

// Dashboard menyusun data dashboard (program bisa nil bila belum diset).
func (s *Service) Dashboard(ctx context.Context, tenantID uuid.UUID) (*DashboardView, error) {
	prog, err := s.repo.GetProgram(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	out := &DashboardView{Program: prog, Stats: &Stats{}, Recent: []ActivityRow{}}
	if prog == nil {
		return out, nil
	}
	stats, err := s.repo.Summary(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	recent, err := s.repo.RecentActivity(ctx, tenantID, 8)
	if err != nil {
		return nil, err
	}
	out.Stats = stats
	out.Recent = recent
	return out, nil
}

// ListCards mengembalikan pemegang kartu tenant.
func (s *Service) ListCards(ctx context.Context, tenantID uuid.UUID, limit, offset int) ([]CardRow, error) {
	return s.repo.ListCards(ctx, tenantID, limit, offset)
}

// LedgerForCard mengembalikan riwayat satu kartu (guard tenant di handler).
func (s *Service) LedgerForCard(ctx context.Context, cardID uuid.UUID, limit int) ([]LedgerEntry, error) {
	return s.repo.LedgerForCard(ctx, cardID, limit)
}

// ScanAction = aksi scan kasir.
const (
	ScanActionRedeem = "redeem"
	ScanActionEarn   = "earn"
)

// ScanResult = hasil scan untuk kasir (+ view kartu terbaru).
type ScanResult struct {
	Action      string   `json:"action"`
	Card        CardView `json:"card"`
	RewardLabel string   `json:"reward_label,omitempty"`
	Message     string   `json:"message"`
}

// Scan menjalankan aksi kasir pada kartu (redeem hadiah atau +1 manual).
func (s *Service) Scan(ctx context.Context, tenantID uuid.UUID, cardToken, action, staffID string) (*ScanResult, error) {
	switch action {
	case ScanActionRedeem:
		res, err := s.repo.RedeemReward(ctx, tenantID, cardToken, staffID)
		if err != nil {
			return nil, err
		}
		view := s.viewFor(ctx, res.Program, res.Card)
		return &ScanResult{Action: action, Card: view, RewardLabel: res.RewardLabel, Message: "Hadiah berhasil ditebus"}, nil
	case ScanActionEarn:
		card, prog, err := s.repo.EarnManual(ctx, tenantID, cardToken, staffID)
		if err != nil {
			return nil, err
		}
		view := s.viewFor(ctx, prog, card)
		return &ScanResult{Action: action, Card: view, Message: "Stempel ditambahkan"}, nil
	default:
		return nil, errors.New("aksi scan tidak dikenal")
	}
}

// LookupResult = pratinjau kartu + aksi yang tersedia untuk kasir.
type LookupResult struct {
	Card       CardView `json:"card"`
	Redeemable bool     `json:"redeemable"`
}

// LookupByToken mengembalikan state kartu via token (read-only) untuk kasir.
func (s *Service) LookupByToken(ctx context.Context, tenantID uuid.UUID, cardToken string) (*LookupResult, error) {
	prog, card, err := s.repo.CardByToken(ctx, tenantID, cardToken)
	if err != nil {
		return nil, err
	}
	v := s.viewFor(ctx, prog, card)
	return &LookupResult{Card: v, Redeemable: Redeemable(prog, card)}, nil
}

// CardViewForCustomer menyusun DTO kartu pelanggan di satu tenant (nil bila tak
// ada program aktif).
func (s *Service) CardViewForCustomer(ctx context.Context, tenantID, customerID uuid.UUID) (*CardView, error) {
	prog, card, err := s.repo.CardFor(ctx, tenantID, customerID)
	if err != nil {
		return nil, err
	}
	if prog == nil || card == nil {
		return nil, nil
	}
	v := s.viewFor(ctx, prog, card)
	return &v, nil
}

// MyCards menyusun daftar kartu pelanggan lintas tenant (dompet bertumpuk).
func (s *Service) MyCards(ctx context.Context, customerID uuid.UUID) ([]CardView, error) {
	rows, err := s.repo.ListByCustomer(ctx, customerID)
	if err != nil {
		return nil, err
	}
	cardholder, _ := s.repo.CustomerName(ctx, customerID)
	out := make([]CardView, 0, len(rows))
	for i := range rows {
		prog := &Program{
			TenantID:   rows[i].TenantID,
			Kind:       rows[i].Kind,
			BrandColor: rows[i].BrandColor,
			Config:     rows[i].ProgramCfg,
		}
		card := rows[i].Card
		out = append(out, BuildView(prog, &card, rows[i].TenantName, cardholder))
	}
	return out, nil
}

// viewFor menyusun satu CardView (mengisi nama tenant & pelanggan).
func (s *Service) viewFor(ctx context.Context, prog *Program, card *Card) CardView {
	tenantName, _ := s.repo.TenantName(ctx, prog.TenantID)
	cardholder, _ := s.repo.CustomerName(ctx, card.CustomerID)
	return BuildView(prog, card, tenantName, cardholder)
}

func isKnownKind(kind string) bool {
	switch kind {
	case KindStamp, KindPoints, KindTier, KindCoupon, KindBalance, KindVisitPack, KindMembership:
		return true
	}
	return false
}

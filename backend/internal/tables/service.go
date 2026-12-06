package tables

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"
)

type Service struct {
	repo *Repository
}

func NewService(repo *Repository) *Service {
	return &Service{repo: repo}
}

func (s *Service) List(ctx context.Context, tenantID uuid.UUID) ([]Table, error) {
	return s.repo.ListByTenant(ctx, tenantID)
}

func (s *Service) Create(ctx context.Context, tenantID uuid.UUID, req UpsertTableReq) (*Table, error) {
	label := strings.TrimSpace(req.Label)
	if label == "" {
		return nil, errors.New("label meja wajib diisi")
	}
	return s.repo.Create(ctx, tenantID, label)
}

func (s *Service) Update(ctx context.Context, tenantID, id uuid.UUID, req UpsertTableReq) (*Table, error) {
	label := strings.TrimSpace(req.Label)
	if label == "" {
		return nil, errors.New("label meja wajib diisi")
	}
	isActive := true
	if req.IsActive != nil {
		isActive = *req.IsActive
	}
	t, err := s.repo.Update(ctx, tenantID, id, label, isActive)
	if err != nil {
		return nil, err
	}
	if t == nil {
		return nil, errors.New("meja tidak ditemukan")
	}
	return t, nil
}

func (s *Service) RotateToken(ctx context.Context, tenantID, id uuid.UUID) (*Table, error) {
	t, err := s.repo.RotateToken(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if t == nil {
		return nil, errors.New("meja tidak ditemukan")
	}
	return t, nil
}

func (s *Service) Delete(ctx context.Context, tenantID, id uuid.UUID) error {
	return s.repo.Delete(ctx, tenantID, id)
}

// Resolve memetakan qr_token → konteks tenant + meja untuk customer.
func (s *Service) Resolve(ctx context.Context, token string) (*ResolvedTable, error) {
	token = strings.TrimSpace(token)
	if token == "" {
		return nil, errors.New("token meja kosong")
	}
	out, err := s.repo.ResolveToken(ctx, token)
	if err != nil {
		return nil, err
	}
	if out == nil {
		return nil, errors.New("QR meja tidak dikenal atau sudah nonaktif")
	}
	return out, nil
}

// ListActivePublic mengembalikan meja aktif tenant untuk customer. Hanya bila
// tenant benar-benar menerima self-order dine-in (fnb_published & bukan
// booking_only) - kalau tidak, kembalikan kosong agar UI (mis. ajakan "scan QR
// meja" di cart) tak muncul saat meja lama masih ada tapi dine-in dimatikan.
func (s *Service) ListActivePublic(ctx context.Context, tenantID uuid.UUID) ([]PublicTable, error) {
	allowed, err := s.repo.TenantAllowsDineIn(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return []PublicTable{}, nil
	}
	return s.repo.ListActivePublic(ctx, tenantID)
}

// ValidateTenantForDineIn memastikan tenant menerima order dine-in tanpa meja
// (takeaway/bawa pulang): opt-in fnb_published & bukan booking_only.
func (s *Service) ValidateTenantForDineIn(ctx context.Context, tenantID uuid.UUID) error {
	ok, err := s.repo.TenantAllowsDineIn(ctx, tenantID)
	if err != nil {
		return err
	}
	if !ok {
		return errors.New("tenant ini tidak menerima pesanan di tempat")
	}
	return nil
}

// ValidateTable memastikan meja milik tenant & aktif, mengembalikan label untuk
// snapshot order. Guard: tenant dgn app_mode "booking_only" mematikan penjualan →
// order dine-in ditolak. Dipakai saat customer membuat order dine-in.
func (s *Service) ValidateTable(ctx context.Context, tenantID, tableID uuid.UUID) (string, error) {
	label, appMode, fnbPublished, ok, err := s.repo.TableBelongsToTenant(ctx, tenantID, tableID)
	if err != nil {
		return "", err
	}
	if !ok {
		return "", errors.New("meja tidak valid untuk tenant ini")
	}
	if appMode == "booking_only" {
		return "", errors.New("tenant ini tidak menerima pesanan di meja")
	}
	// Master switch "Terima pesanan dari customer": pure kasir (fnb_published=false)
	// menolak order eksternal dari semua kanal, termasuk self-order QR meja.
	if !fnbPublished {
		return "", errors.New("tenant ini sedang tidak menerima pesanan online")
	}
	return label, nil
}

package fnb

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	platformrealtime "github.com/helwiza/backend/internal/platform/realtime"
)

// realtimeBroadcaster mempublikasikan event realtime (opsional; nil = mati).
type realtimeBroadcaster interface {
	Publish(channel string, event platformrealtime.Event) error
}

type Service struct {
	repo     *Repository
	realtime realtimeBroadcaster
}

// NewService — realtime opsional (varargs supaya pemanggil lama tetap valid).
func NewService(repo *Repository, realtime ...realtimeBroadcaster) *Service {
	var rt realtimeBroadcaster
	if len(realtime) > 0 {
		rt = realtime[0]
	}
	return &Service{repo: repo, realtime: rt}
}

// AddItem sekarang mendukung Description dan inisialisasi CreatedAt
func (s *Service) AddItem(ctx context.Context, tenantID uuid.UUID, req UpsertItemReq) (*Item, error) {
	// Normalisasi kategori agar tidak kosong
	if req.Category == "" {
		req.Category = "General"
	}

	item := Item{
		ID:          uuid.New(),
		TenantID:    tenantID,
		Name:        req.Name,
		Description: req.Description,
		Price:       req.Price,
		Category:    req.Category,
		ImageURL:    req.ImageURL,
		IsAvailable: true, // Default menu baru langsung ready
		CreatedAt:   time.Now(),

		Kind:              normalizeKind(req.Kind),
		SKU:               normalizeSKU(req.SKU),
		Unit:              normalizeUnit(req.Unit),
		TrackStock:        req.TrackStock,
		LowStockThreshold: req.LowStockThreshold,
		CostPrice:         req.CostPrice,
		// StockQty awal 0; penerimaan stok lewat ledger inventory (restock).
	}

	if err := s.repo.Create(ctx, item); err != nil {
		fmt.Printf("❌ SERVICE_ERROR (AddItem): %v\n", err)
		return nil, err
	}
	s.emitMenuChanged(tenantID)
	return &item, nil
}

// emitMenuChanged memberi tahu klien (kasir) bahwa katalog F&B berubah, supaya
// menu di-refresh realtime. Dikirim di channel dashboard & orders yang sudah
// di-subscribe shell/kasir. Best-effort — kegagalan diabaikan.
func (s *Service) emitMenuChanged(tenantID uuid.UUID) {
	if s.realtime == nil {
		return
	}
	ev := platformrealtime.NewEvent("fnb.changed")
	ev.TenantID = tenantID.String()
	ev.EntityType = "fnb"
	_ = s.realtime.Publish(platformrealtime.TenantDashboardChannel(tenantID.String()), ev)
	_ = s.realtime.Publish(platformrealtime.TenantOrdersChannel(tenantID.String()), ev)
}

// normalizeKind membatasi jenis item ke nilai kanonik (default 'other').
func normalizeKind(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "food", "drink", "retail", "service", "other":
		return strings.ToLower(strings.TrimSpace(v))
	default:
		return "other"
	}
}

// normalizeUnit default 'pcs' bila kosong.
func normalizeUnit(v string) string {
	v = strings.TrimSpace(v)
	if v == "" {
		return "pcs"
	}
	return v
}

// normalizeSKU: kosong → NULL (agar partial-unique SKU tak bentrok antar item kosong).
func normalizeSKU(v *string) *string {
	if v == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*v)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

// GetMenu mendukung parameter Search (pencarian nama/deskripsi)
func (s *Service) GetMenu(ctx context.Context, tenantID uuid.UUID, search string) ([]Item, error) {
	return s.repo.ListByTenant(ctx, tenantID, search)
}

// UpdateItem memperbarui detail menu dengan proteksi kepemilikan tenant
func (s *Service) UpdateItem(ctx context.Context, id, tenantID uuid.UUID, req UpsertItemReq) (*Item, error) {
	// 1. Cek keberadaan item dan hak akses
	curr, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}

	if curr == nil || curr.TenantID != tenantID {
		return nil, errors.New("menu tidak ditemukan atau anda tidak memiliki akses")
	}

	// 2. Normalisasi input
	if req.Category == "" {
		req.Category = "General"
	}

	// 3. Map update field
	curr.Name = req.Name
	curr.Description = req.Description
	curr.Price = req.Price
	curr.Category = req.Category
	curr.ImageURL = req.ImageURL
	curr.IsAvailable = req.IsAvailable
	curr.Kind = normalizeKind(req.Kind)
	curr.SKU = normalizeSKU(req.SKU)
	curr.Unit = normalizeUnit(req.Unit)
	curr.TrackStock = req.TrackStock
	curr.LowStockThreshold = req.LowStockThreshold
	curr.CostPrice = req.CostPrice
	// StockQty TIDAK diubah di sini (dikelola ledger inventory).

	// 4. Eksekusi ke Repo
	if err := s.repo.Update(ctx, *curr); err != nil {
		fmt.Printf("❌ SERVICE_ERROR (UpdateItem): %v\n", err)
		return nil, err
	}
	// Nama & kategori varian ikut menu induk (mis. "BW CLASSIC 1L").
	s.repo.syncVariantNames(ctx, tenantID, id)
	s.emitMenuChanged(tenantID)
	return curr, nil
}

// RemoveItem menghapus menu dari katalog
func (s *Service) RemoveItem(ctx context.Context, id, tenantID uuid.UUID) error {
	// Varian non-induk ikut dihapus/diarsip agar tak muncul sbg item lepas.
	if err := s.repo.deleteVariantsOf(ctx, tenantID, id); err != nil {
		return err
	}
	if err := s.repo.Delete(ctx, id, tenantID); err != nil {
		return err
	}
	s.emitMenuChanged(tenantID)
	return nil
}

func (s *Service) CreateOrder(ctx context.Context, tenantID uuid.UUID, userID string, req CreateOrderReq) (*Order, error) {
	var createdBy *uuid.UUID
	if strings.TrimSpace(userID) != "" {
		parsed, err := uuid.Parse(strings.TrimSpace(userID))
		if err == nil {
			createdBy = &parsed
		}
	}
	return s.repo.CreateOrder(ctx, tenantID, createdBy, req)
}

func (s *Service) ListOrders(ctx context.Context, tenantID uuid.UUID, source string, limit int) ([]Order, error) {
	return s.repo.ListOrders(ctx, tenantID, source, limit)
}

func (s *Service) OrderSummary(ctx context.Context, tenantID uuid.UUID) (OrderSummary, error) {
	return s.repo.OrderSummary(ctx, tenantID)
}

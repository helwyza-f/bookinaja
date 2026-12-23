package resource

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/access"
)

type Service struct {
	repo *Repository
}

func NewService(r *Repository) *Service {
	return &Service{repo: r}
}

// OperatingModeTimed adalah satu-satunya mode resource: unit dipesan untuk
// rentang waktu tertentu (booking berbasis slot/jadwal). Mode "direct_sale"/
// "hybrid" (jual langsung tanpa jadwal) sudah dihapus - barang yang dijual
// langsung tanpa jadwal masuk lewat Menu (fnb), bukan resource.
const OperatingModeTimed = "timed"

// NormalizeOperatingMode selalu mengembalikan "timed" - dipertahankan sebagai
// titik tunggal penyeragaman nilai kolom (mis. input legacy klien lama yang
// masih mengirim "direct_sale"/"hybrid").
func NormalizeOperatingMode(_ string) string {
	return OperatingModeTimed
}

// CreateResource membuat unit utama dengan informasi visual untuk marketing
func (s *Service) CreateResource(ctx context.Context, tenantID, name, category, description, about, imageURL, operatingMode string) (*Resource, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}

	// Enforcement quota unit per tier (Free=2, Starter=10, lainnya unlimited).
	// Fail-safe: kalau snapshot langganan gagal dibaca, jangan blokir operasional.
	if snap, snapErr := s.repo.GetTenantPlanSnapshot(ctx, tID); snapErr == nil {
		plan := access.EffectivePlan(snap.Plan, snap.Status, snap.PeriodEnd)
		if limit := access.UnitLimit(plan); limit >= 0 {
			if count, _ := s.repo.CountActiveByTenant(ctx, tID); count >= limit {
				return nil, fmt.Errorf(
					"batas unit paket %s tercapai (maks %d unit). Upgrade paket untuk menambah unit lagi",
					plan, limit,
				)
			}
		}
	}

	// Inisialisasi metadata & gallery kosong agar tidak NULL di database (Clean JSON)
	emptyMeta := json.RawMessage("{}")

	res := Resource{
		ID:            uuid.New(),
		TenantID:      tID,
		Name:          name,
		Category:      category,
		OperatingMode: NormalizeOperatingMode(operatingMode),
		Description:   description,
		About:         about,
		ImageURL:      imageURL,
		Gallery:       []string{}, // [] bukan null
		Status:        "available",
		Metadata:      &emptyMeta,
	}

	created, err := s.repo.Create(ctx, res)
	if err == nil {
		// INVALIDASI CACHE: Hapus landing data agar unit baru langsung muncul
		s.repo.InvalidateTenantCache(ctx, tID)
	}
	return created, err
}

// UpdateResource memperbarui data utama unit (termasuk deskripsi dan foto)
func (s *Service) UpdateResource(ctx context.Context, id string, req Resource) error {
	resID, err := uuid.Parse(id)
	if err != nil {
		return err
	}

	// Ambil data lama untuk memastikan tenant_id tetap aman (Proteksi Cross-Tenant)
	existing, err := s.repo.GetOneWithItems(ctx, resID)
	if err != nil {
		return err
	}

	req.ID = resID
	req.TenantID = existing.TenantID // Proteksi: jangan ubah kepemilikan tenant
	if strings.TrimSpace(req.OperatingMode) == "" {
		req.OperatingMode = existing.OperatingMode
	} else {
		req.OperatingMode = NormalizeOperatingMode(req.OperatingMode)
	}

	if req.Metadata == nil {
		req.Metadata = existing.Metadata
	}

	err = s.repo.Update(ctx, req)
	if err == nil {
		s.repo.InvalidateTenantCache(ctx, existing.TenantID)
	}
	return err
}

// ListResources mengambil semua resource milik tenant beserta items-nya
func (s *Service) ListResources(ctx context.Context, tenantID string) (any, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}

	resources, category, bType, err := s.repo.ListByTenant(ctx, tID)
	if err != nil {
		return nil, err
	}

	// Kembalikan objek gabungan agar frontend dapet konteks kategori bisnisnya
	return gin.H{
		"business_category": category,
		"business_type":     bType,
		"resources":         resources,
	}, nil
}

func (s *Service) ListPublicCatalog(ctx context.Context, tenantID string) (any, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}

	resources, category, bType, err := s.repo.ListPublicCatalogByTenant(ctx, tID)
	if err != nil {
		return nil, err
	}

	return gin.H{
		"business_category": category,
		"business_type":     bType,
		"resources":         resources,
	}, nil
}

func (s *Service) ListResourceSummaries(ctx context.Context, tenantID string) ([]ResourceSummary, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.ListSummariesByTenant(ctx, tID)
}

func (s *Service) ListAdminResources(ctx context.Context, tenantID string) ([]ResourceListItem, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.ListAdminByTenant(ctx, tID)
}

func (s *Service) ListPricingCatalog(ctx context.Context, tenantID string) ([]ResourcePricingCatalogItem, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.ListPricingCatalogByTenant(ctx, tID)
}

func (s *Service) ListAddonCatalog(ctx context.Context, tenantID string) ([]ResourceAddonCatalogItem, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.ListAddonCatalogByTenant(ctx, tID)
}

func (s *Service) ListDeviceMap(ctx context.Context, tenantID string) ([]ResourceDeviceMapItem, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.ListDeviceMapByTenant(ctx, tID)
}

// AddResourceItem menambahkan opsi harga/layanan/addons ke dalam resource
func (s *Service) AddResourceItem(ctx context.Context, resID, name string, price float64, priceUnit, iType string, isDefault bool, customDuration int, metadata *json.RawMessage) (*ResourceItem, error) {
	rID, err := uuid.Parse(resID)
	if err != nil {
		return nil, err
	}

	// Logic Otomatis Penentuan Durasi (Menit) berdasarkan Unit
	duration := customDuration
	if duration <= 0 {
		switch strings.ToLower(priceUnit) {
		case "hour":
			duration = 60
		case "day":
			duration = 1440
		case "session":
			duration = 120
		default:
			duration = 0
		}
	}

	emptyMeta := json.RawMessage("{}")
	itemMeta := &emptyMeta
	if metadata != nil && len(*metadata) > 0 {
		itemMeta = metadata
	}

	item := ResourceItem{
		ID:           uuid.New(),
		ResourceID:   rID,
		Name:         name,
		Price:        price,
		PriceUnit:    priceUnit,
		UnitDuration: duration,
		ItemType:     iType,
		IsDefault:    isDefault,
		Metadata:     itemMeta,
	}

	created, err := s.repo.CreateItem(ctx, item)
	if err == nil {
		// Ambil tenant_id dari resource induk untuk hapus cache landing
		res, _ := s.repo.GetOneWithItems(ctx, rID)
		if res != nil {
			s.repo.InvalidateTenantCache(ctx, res.TenantID)
		}
	}
	return created, err
}

// GetItems mengambil daftar item berdasarkan Resource ID
func (s *Service) GetItems(ctx context.Context, resourceID string) ([]ResourceItem, error) {
	rID, err := uuid.Parse(resourceID)
	if err != nil {
		return nil, err
	}
	return s.repo.ListItemsByResource(ctx, rID)
}

// DeleteResource menghapus unit secara permanen
func (s *Service) DeleteResource(ctx context.Context, id string) error {
	uID, err := uuid.Parse(id)
	if err != nil {
		return err
	}

	// Cari tahu tenant_id sebelum dihapus buat invalidate cache
	existing, _ := s.repo.GetOneWithItems(ctx, uID)

	err = s.repo.Delete(ctx, uID)
	if err == nil && existing != nil {
		s.repo.InvalidateTenantCache(ctx, existing.TenantID)
	}
	return err
}

// UpdateItem memperbarui detail harga/opsi
func (s *Service) UpdateItem(ctx context.Context, id string, item ResourceItem) error {
	uID, err := uuid.Parse(id)
	if err != nil {
		return err
	}

	existing, err := s.repo.GetItemByID(ctx, uID)
	if err != nil {
		return err
	}
	if item.ResourceID == uuid.Nil {
		item.ResourceID = existing.ResourceID
	}
	item.Metadata = mergeItemMetadata(existing.Metadata, item.Metadata)

	err = s.repo.UpdateItem(ctx, uID, item)
	if err == nil {
		if tenantID, _ := s.repo.GetTenantIDByItemID(ctx, uID); tenantID != nil {
			s.repo.InvalidateTenantCache(ctx, *tenantID)
		}
	}
	return err
}

// DeleteItem menghapus item (addons/opsi harga)
func (s *Service) DeleteItem(ctx context.Context, id string) error {
	uID, err := uuid.Parse(id)
	if err != nil {
		return err
	}
	tenantID, _ := s.repo.GetTenantIDByItemID(ctx, uID)
	err = s.repo.DeleteItem(ctx, uID)
	if err == nil && tenantID != nil {
		s.repo.InvalidateTenantCache(ctx, *tenantID)
	}
	return err
}

// GetResourceDetail mengambil data lengkap satu unit
func (s *Service) GetResourceDetail(ctx context.Context, id string) (*Resource, error) {
	uID, err := uuid.Parse(id)
	if err != nil {
		return nil, err
	}
	return s.repo.GetOneWithItems(ctx, uID)
}

func (s *Service) ReorderResources(ctx context.Context, tenantID string, ids []string) error {
	tid, err := uuid.Parse(tenantID)
	if err != nil {
		return err
	}
	parsed := make([]uuid.UUID, 0, len(ids))
	for _, id := range ids {
		u, err := uuid.Parse(id)
		if err != nil {
			return err
		}
		parsed = append(parsed, u)
	}
	return s.repo.Reorder(ctx, tid, parsed)
}

// ReorderItems menyimpan urutan paket/add-on sebuah resource.
func (s *Service) ReorderItems(ctx context.Context, tenantID, resourceID string, ids []string) error {
	tid, err := uuid.Parse(tenantID)
	if err != nil {
		return err
	}
	rid, err := uuid.Parse(resourceID)
	if err != nil {
		return err
	}
	parsed := make([]uuid.UUID, 0, len(ids))
	for _, id := range ids {
		u, err := uuid.Parse(id)
		if err != nil {
			return err
		}
		parsed = append(parsed, u)
	}
	return s.repo.ReorderItems(ctx, tid, rid, parsed)
}

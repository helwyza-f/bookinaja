package review

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
)

var (
	ErrNotEligible = errors.New("hanya booking yang sudah selesai yang bisa diberi ulasan")
	ErrBadRating   = errors.New("rating harus antara 1 sampai 5")
)

type Service struct {
	repo          *Repository
	staffNotifier StaffNotifier
}

// StaffNotifier = notifier inbox+push staff (notification.Service). Opsional.
type StaffNotifier interface {
	NotifyTenantStaff(ctx context.Context, tenantID, excludeOwnerID, title, body string, data map[string]string)
}

func NewService(repo *Repository) *Service { return &Service{repo: repo} }

// SetStaffNotifier menyuntik notifier staff.
func (s *Service) SetStaffNotifier(n StaffNotifier) { s.staffNotifier = n }

// Create membuat/memperbarui ulasan setelah memverifikasi kelayakan booking.
func (s *Service) Create(ctx context.Context, customerID uuid.UUID, req CreateReq) (Review, error) {
	if req.Rating < 1 || req.Rating > 5 {
		return Review{}, ErrBadRating
	}
	bookingID, err := uuid.Parse(strings.TrimSpace(req.BookingID))
	if err != nil {
		return Review{}, errors.New("ID booking tidak valid")
	}
	tenantID, err := s.repo.EligibleTenant(ctx, customerID, bookingID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return Review{}, ErrNotEligible
		}
		return Review{}, err
	}
	rv, err := s.repo.Upsert(ctx, Review{
		TenantID:   tenantID,
		CustomerID: customerID,
		BookingID:  bookingID,
		Rating:     req.Rating,
		Comment:    strings.TrimSpace(req.Comment),
	})
	if err == nil && s.staffNotifier != nil {
		stars := strings.Repeat("⭐", req.Rating)
		body := stars
		if c := strings.TrimSpace(req.Comment); c != "" {
			body = fmt.Sprintf("%s · “%s”", stars, c)
		}
		data := map[string]string{"type": "review.created", "booking_id": bookingID.String()}
		go s.staffNotifier.NotifyTenantStaff(context.Background(), tenantID.String(), "", "Ulasan baru", body, data)
	}
	return rv, err
}

func (s *Service) GetByBooking(ctx context.Context, customerID, bookingID uuid.UUID) (*Review, error) {
	return s.repo.GetByBooking(ctx, customerID, bookingID)
}

func (s *Service) ListForTenant(ctx context.Context, tenantID uuid.UUID, limit int) ([]Review, Aggregate, error) {
	items, err := s.repo.ListForTenant(ctx, tenantID, limit)
	if err != nil {
		return nil, Aggregate{}, err
	}
	if items == nil {
		items = []Review{}
	}
	agg, err := s.repo.Aggregate(ctx, tenantID)
	if err != nil {
		return nil, Aggregate{}, err
	}
	return items, agg, nil
}

func (s *Service) Aggregate(ctx context.Context, tenantID uuid.UUID) (Aggregate, error) {
	return s.repo.Aggregate(ctx, tenantID)
}

func (s *Service) AggregateBatch(ctx context.Context, tenantIDs []string) (map[string]Aggregate, error) {
	return s.repo.AggregateBatch(ctx, tenantIDs)
}

func (s *Service) ListMine(ctx context.Context, customerID uuid.UUID) ([]Review, error) {
	items, err := s.repo.ListMine(ctx, customerID)
	if err != nil {
		return nil, err
	}
	if items == nil {
		items = []Review{}
	}
	return items, nil
}

func (s *Service) ListPending(ctx context.Context, customerID uuid.UUID, limit int) ([]PendingReview, error) {
	items, err := s.repo.ListPending(ctx, customerID, limit)
	if err != nil {
		return nil, err
	}
	if items == nil {
		items = []PendingReview{}
	}
	return items, nil
}

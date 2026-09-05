package favorite

import (
	"context"

	"github.com/google/uuid"
)

type Service struct{ repo *Repository }

func NewService(repo *Repository) *Service { return &Service{repo: repo} }

func (s *Service) Add(ctx context.Context, customerID, tenantID uuid.UUID) error {
	return s.repo.Add(ctx, customerID, tenantID)
}

func (s *Service) Remove(ctx context.Context, customerID, tenantID uuid.UUID) error {
	return s.repo.Remove(ctx, customerID, tenantID)
}

func (s *Service) List(ctx context.Context, customerID uuid.UUID) ([]FavoriteTenant, error) {
	items, err := s.repo.List(ctx, customerID)
	if err != nil {
		return nil, err
	}
	if items == nil {
		items = []FavoriteTenant{}
	}
	return items, nil
}

func (s *Service) Exists(ctx context.Context, customerID, tenantID uuid.UUID) (bool, error) {
	return s.repo.Exists(ctx, customerID, tenantID)
}

func (s *Service) IDs(ctx context.Context, customerID uuid.UUID) ([]string, error) {
	ids, err := s.repo.IDs(ctx, customerID)
	if err != nil {
		return nil, err
	}
	if ids == nil {
		ids = []string{}
	}
	return ids, nil
}

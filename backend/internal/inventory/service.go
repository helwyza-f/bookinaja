package inventory

import (
	"context"

	"github.com/google/uuid"
)

// Service = lapisan tipis di atas Repository (pola sama dgn modul cash).
type Service struct {
	repo *Repository
}

func NewService(repo *Repository) *Service {
	return &Service{repo: repo}
}

func (s *Service) GetSettings(ctx context.Context, tenantID uuid.UUID) (Settings, error) {
	return s.repo.GetSettings(ctx, tenantID)
}

func (s *Service) UpdateSettings(ctx context.Context, tenantID uuid.UUID, req UpdateSettingsReq) (Settings, error) {
	return s.repo.UpdateSettings(ctx, tenantID, req)
}

func (s *Service) ListItems(ctx context.Context, tenantID uuid.UUID, onlyTracked bool, search string) ([]Item, error) {
	return s.repo.ListItems(ctx, tenantID, onlyTracked, search)
}

func (s *Service) Adjust(ctx context.Context, tenantID uuid.UUID, actorID *uuid.UUID, req AdjustReq) (Item, error) {
	return s.repo.Adjust(ctx, tenantID, actorID, req)
}

func (s *Service) ItemMovements(ctx context.Context, tenantID, itemID uuid.UUID, limit, offset int, dir string) ([]Movement, int, error) {
	return s.repo.ItemMovements(ctx, tenantID, itemID, limit, offset, dir)
}

func (s *Service) SetTracking(ctx context.Context, tenantID, itemID uuid.UUID, req SetTrackingReq) (Item, error) {
	return s.repo.SetTracking(ctx, tenantID, itemID, req)
}

func (s *Service) CurrentOpname(ctx context.Context, tenantID uuid.UUID) (*OpnameView, error) {
	return s.repo.CurrentOpname(ctx, tenantID)
}

func (s *Service) OpenOpname(ctx context.Context, tenantID uuid.UUID, actorID *uuid.UUID, note string) (*OpnameView, error) {
	return s.repo.OpenOpname(ctx, tenantID, actorID, note)
}

func (s *Service) UpsertLine(ctx context.Context, tenantID uuid.UUID, req OpnameLineReq) (*OpnameLine, error) {
	return s.repo.UpsertLine(ctx, tenantID, req)
}

func (s *Service) CloseOpname(ctx context.Context, tenantID uuid.UUID, actorID *uuid.UUID) (*OpnameView, error) {
	return s.repo.CloseOpname(ctx, tenantID, actorID)
}

func (s *Service) CancelOpname(ctx context.Context, tenantID uuid.UUID, actorID *uuid.UUID) error {
	return s.repo.CancelOpname(ctx, tenantID, actorID)
}

// ---------- Fase 2: Resep / Bahan Baku ----------

func (s *Service) GetRecipe(ctx context.Context, tenantID, itemID uuid.UUID) (*Recipe, error) {
	return s.repo.GetRecipe(ctx, tenantID, itemID)
}

func (s *Service) UpsertRecipe(ctx context.Context, tenantID, itemID uuid.UUID, req UpsertRecipeReq) (*Recipe, error) {
	return s.repo.UpsertRecipe(ctx, tenantID, itemID, req)
}

func (s *Service) DeleteRecipe(ctx context.Context, tenantID, itemID uuid.UUID) error {
	return s.repo.DeleteRecipe(ctx, tenantID, itemID)
}

func (s *Service) ListIngredients(ctx context.Context, tenantID uuid.UUID, search string, includeSellable bool) ([]Item, error) {
	return s.repo.ListIngredients(ctx, tenantID, search, includeSellable)
}

func (s *Service) CreateIngredient(ctx context.Context, tenantID uuid.UUID, actorID *uuid.UUID, req CreateIngredientReq) (Item, error) {
	return s.repo.CreateIngredient(ctx, tenantID, actorID, req)
}

func (s *Service) UpdateIngredient(ctx context.Context, tenantID, itemID uuid.UUID, req UpdateIngredientReq) (Item, error) {
	return s.repo.UpdateIngredient(ctx, tenantID, itemID, req)
}

func (s *Service) DeleteIngredient(ctx context.Context, tenantID, itemID uuid.UUID) (bool, []string, error) {
	return s.repo.DeleteIngredient(ctx, tenantID, itemID)
}

func (s *Service) ListRecipeMenus(ctx context.Context, tenantID uuid.UUID) ([]RecipeMenu, error) {
	return s.repo.ListRecipeMenus(ctx, tenantID)
}

func (s *Service) OpnameHistory(ctx context.Context, tenantID uuid.UUID, limit int) ([]OpnameView, error) {
	return s.repo.OpnameHistory(ctx, tenantID, limit)
}

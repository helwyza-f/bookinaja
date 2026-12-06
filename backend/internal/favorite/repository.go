package favorite

import (
	"context"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

type Repository struct{ db *sqlx.DB }

func NewRepository(db *sqlx.DB) *Repository { return &Repository{db: db} }

// Add menandai tenant sebagai favorit. Idempoten (ON CONFLICT DO NOTHING).
func (r *Repository) Add(ctx context.Context, customerID, tenantID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO customer_favorites (customer_id, tenant_id)
		VALUES ($1, $2)
		ON CONFLICT (customer_id, tenant_id) DO NOTHING
	`, customerID, tenantID)
	return err
}

func (r *Repository) Remove(ctx context.Context, customerID, tenantID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		DELETE FROM customer_favorites WHERE customer_id = $1 AND tenant_id = $2
	`, customerID, tenantID)
	return err
}

// List mengembalikan tenant favorit customer, terbaru dulu.
func (r *Repository) List(ctx context.Context, customerID uuid.UUID) ([]FavoriteTenant, error) {
	var out []FavoriteTenant
	err := r.db.SelectContext(ctx, &out, `
		SELECT t.id AS tenant_id, t.name, t.slug, t.business_category,
		       t.logo_url, t.banner_url, t.address, f.created_at
		FROM customer_favorites f
		JOIN tenants t ON t.id = f.tenant_id
		WHERE f.customer_id = $1
		ORDER BY f.created_at DESC
	`, customerID)
	return out, err
}

// Exists cek cepat apakah satu tenant difavoritkan (untuk penanda hati di
// detail tenant) - tanpa menarik seluruh daftar favorit.
func (r *Repository) Exists(ctx context.Context, customerID, tenantID uuid.UUID) (bool, error) {
	var exists bool
	err := r.db.GetContext(ctx, &exists, `
		SELECT EXISTS(SELECT 1 FROM customer_favorites WHERE customer_id = $1 AND tenant_id = $2)
	`, customerID, tenantID)
	return exists, err
}

// IDs mengembalikan himpunan tenant_id yang difavoritkan (untuk penanda hati).
func (r *Repository) IDs(ctx context.Context, customerID uuid.UUID) ([]string, error) {
	var out []string
	err := r.db.SelectContext(ctx, &out, `
		SELECT tenant_id::text FROM customer_favorites WHERE customer_id = $1
	`, customerID)
	return out, err
}

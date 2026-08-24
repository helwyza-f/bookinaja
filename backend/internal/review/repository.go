package review

import (
	"context"
	"database/sql"
	"errors"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

type Repository struct{ db *sqlx.DB }

func NewRepository(db *sqlx.DB) *Repository { return &Repository{db: db} }

// EligibleTenant mengembalikan tenant_id bila booking milik customer dan sudah
// berstatus completed. sql.ErrNoRows bila tak memenuhi syarat.
func (r *Repository) EligibleTenant(ctx context.Context, customerID, bookingID uuid.UUID) (uuid.UUID, error) {
	var tid uuid.UUID
	err := r.db.GetContext(ctx, &tid, `
		SELECT tenant_id FROM bookings
		WHERE id = $1 AND customer_id = $2 AND status = 'completed'
	`, bookingID, customerID)
	return tid, err
}

// Upsert membuat/memperbarui ulasan (kunci: booking_id).
func (r *Repository) Upsert(ctx context.Context, rv Review) (Review, error) {
	var out Review
	err := r.db.GetContext(ctx, &out, `
		INSERT INTO tenant_reviews (tenant_id, customer_id, booking_id, rating, comment)
		VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (booking_id) DO UPDATE SET
			rating = EXCLUDED.rating,
			comment = EXCLUDED.comment,
			updated_at = NOW()
		RETURNING id, tenant_id, customer_id, booking_id, rating, comment, created_at, updated_at, '' AS customer_name
	`, rv.TenantID, rv.CustomerID, rv.BookingID, rv.Rating, rv.Comment)
	return out, err
}

func (r *Repository) GetByBooking(ctx context.Context, customerID, bookingID uuid.UUID) (*Review, error) {
	var out Review
	err := r.db.GetContext(ctx, &out, `
		SELECT id, tenant_id, customer_id, booking_id, rating, comment, created_at, updated_at, '' AS customer_name
		FROM tenant_reviews WHERE booking_id = $1 AND customer_id = $2
	`, bookingID, customerID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &out, nil
}

func (r *Repository) ListForTenant(ctx context.Context, tenantID uuid.UUID, limit int) ([]Review, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	var out []Review
	err := r.db.SelectContext(ctx, &out, `
		SELECT rv.id, rv.tenant_id, rv.customer_id, rv.booking_id, rv.rating, rv.comment,
		       rv.created_at, rv.updated_at, COALESCE(c.name, 'Pelanggan') AS customer_name
		FROM tenant_reviews rv
		LEFT JOIN customers c ON c.id = rv.customer_id
		WHERE rv.tenant_id = $1
		ORDER BY rv.created_at DESC
		LIMIT $2
	`, tenantID, limit)
	return out, err
}

func (r *Repository) Aggregate(ctx context.Context, tenantID uuid.UUID) (Aggregate, error) {
	var agg Aggregate
	err := r.db.GetContext(ctx, &agg, `
		SELECT COALESCE(ROUND(AVG(rating)::numeric, 2), 0)::float8 AS average, COUNT(*) AS count
		FROM tenant_reviews WHERE tenant_id = $1
	`, tenantID)
	return agg, err
}

// AggregateBatch mengembalikan agregat rating untuk beberapa tenant sekaligus
// (untuk kartu discover). Key map = tenant_id string.
func (r *Repository) AggregateBatch(ctx context.Context, tenantIDs []string) (map[string]Aggregate, error) {
	out := map[string]Aggregate{}
	if len(tenantIDs) == 0 {
		return out, nil
	}
	q, args, err := sqlx.In(`
		SELECT tenant_id::text AS tid, COALESCE(ROUND(AVG(rating)::numeric, 2), 0)::float8 AS average, COUNT(*) AS count
		FROM tenant_reviews WHERE tenant_id IN (?)
		GROUP BY tenant_id
	`, tenantIDs)
	if err != nil {
		return out, err
	}
	rows, err := r.db.QueryxContext(ctx, r.db.Rebind(q), args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var tid string
		var agg Aggregate
		if err := rows.Scan(&tid, &agg.Average, &agg.Count); err != nil {
			return out, err
		}
		out[tid] = agg
	}
	return out, rows.Err()
}

func (r *Repository) ListMine(ctx context.Context, customerID uuid.UUID) ([]Review, error) {
	var out []Review
	err := r.db.SelectContext(ctx, &out, `
		SELECT id, tenant_id, customer_id, booking_id, rating, comment, created_at, updated_at, '' AS customer_name
		FROM tenant_reviews WHERE customer_id = $1 ORDER BY created_at DESC
	`, customerID)
	return out, err
}

// ListPending mengambil booking selesai milik customer yang belum diulas.
func (r *Repository) ListPending(ctx context.Context, customerID uuid.UUID, limit int) ([]PendingReview, error) {
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	var out []PendingReview
	err := r.db.SelectContext(ctx, &out, `
		SELECT b.id AS booking_id, b.tenant_id, COALESCE(t.name, '') AS tenant_name,
		       COALESCE(res.name, '') AS resource_name, b.start_time
		FROM bookings b
		LEFT JOIN tenants t ON t.id = b.tenant_id
		LEFT JOIN resources res ON res.id = b.resource_id
		LEFT JOIN tenant_reviews rv ON rv.booking_id = b.id
		WHERE b.customer_id = $1 AND b.status = 'completed' AND rv.id IS NULL
		ORDER BY b.start_time DESC
		LIMIT $2
	`, customerID, limit)
	return out, err
}

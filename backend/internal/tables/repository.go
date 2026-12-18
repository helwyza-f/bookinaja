package tables

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

type Repository struct {
	db *sqlx.DB
}

func NewRepository(db *sqlx.DB) *Repository {
	return &Repository{db: db}
}

// generateToken menghasilkan qr_token acak (32 hex char) yang sulit ditebak,
// sehingga order iseng dari luar lokasi tidak bisa mengarang token meja.
func generateToken() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

func (r *Repository) Create(ctx context.Context, tenantID uuid.UUID, label string) (*Table, error) {
	token, err := generateToken()
	if err != nil {
		return nil, err
	}
	var t Table
	err = r.db.GetContext(ctx, &t, `
		INSERT INTO tenant_tables (tenant_id, label, qr_token)
		VALUES ($1, $2, $3)
		RETURNING *`, tenantID, label, token)
	if err != nil {
		return nil, err
	}
	return &t, nil
}

func (r *Repository) ListByTenant(ctx context.Context, tenantID uuid.UUID) ([]Table, error) {
	items := []Table{}
	err := r.db.SelectContext(ctx, &items, `
		SELECT * FROM tenant_tables
		WHERE tenant_id = $1
		ORDER BY created_at ASC`, tenantID)
	return items, err
}

func (r *Repository) GetByID(ctx context.Context, tenantID, id uuid.UUID) (*Table, error) {
	var t Table
	err := r.db.GetContext(ctx, &t, `
		SELECT * FROM tenant_tables
		WHERE id = $1 AND tenant_id = $2
		LIMIT 1`, id, tenantID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &t, nil
}

func (r *Repository) Update(ctx context.Context, tenantID, id uuid.UUID, label string, isActive bool) (*Table, error) {
	var t Table
	err := r.db.GetContext(ctx, &t, `
		UPDATE tenant_tables
		SET label = $3, is_active = $4, updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2
		RETURNING *`, id, tenantID, label, isActive)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &t, nil
}

// RotateToken mengganti qr_token meja (mencabut QR lama). Dipakai bila QR bocor
// atau meja dipindah.
func (r *Repository) RotateToken(ctx context.Context, tenantID, id uuid.UUID) (*Table, error) {
	token, err := generateToken()
	if err != nil {
		return nil, err
	}
	var t Table
	err = r.db.GetContext(ctx, &t, `
		UPDATE tenant_tables
		SET qr_token = $3, updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2
		RETURNING *`, id, tenantID, token)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &t, nil
}

func (r *Repository) Delete(ctx context.Context, tenantID, id uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		DELETE FROM tenant_tables WHERE id = $1 AND tenant_id = $2`, id, tenantID)
	return err
}

// ListActivePublic mengembalikan meja aktif tenant (id + label saja) untuk picker
// customer di alur "di tempat" tanpa scan. Tanpa qr_token.
func (r *Repository) ListActivePublic(ctx context.Context, tenantID uuid.UUID) ([]PublicTable, error) {
	items := []PublicTable{}
	err := r.db.SelectContext(ctx, &items, `
		SELECT id, label FROM tenant_tables
		WHERE tenant_id = $1 AND is_active = TRUE
		ORDER BY created_at ASC`, tenantID)
	return items, err
}

// allowsOnlineOrders checks the tenant-wide ordering switch and, for orders
// without a table, the separate takeaway setting.
func (r *Repository) allowsOnlineOrders(ctx context.Context, tenantID uuid.UUID, requireTakeaway bool) (bool, error) {
	var ok bool
	err := r.db.GetContext(ctx, &ok, `
		SELECT COALESCE(fnb_published, false) = true
		   AND COALESCE(booking_form_config->>'app_mode', '') <> 'booking_only'
		   AND (NOT $2 OR takeaway_enabled)
		FROM tenants WHERE id = $1 LIMIT 1`, tenantID, requireTakeaway)
	if err == sql.ErrNoRows {
		return false, nil
	}
	return ok, err
}

// ResolveToken memetakan qr_token aktif → konteks tenant + meja untuk customer.
// Meja nonaktif atau token tak dikenal → tidak ditemukan.
func (r *Repository) ResolveToken(ctx context.Context, token string) (*ResolvedTable, error) {
	var row struct {
		ResolvedTable
		FnbPublished bool `db:"fnb_published"`
	}
	err := r.db.GetContext(ctx, &row, `
		SELECT
			t.id                                              AS table_id,
			t.label                                           AS table_label,
			tn.id                                             AS tenant_id,
			tn.slug                                           AS tenant_slug,
			tn.name                                           AS tenant_name,
			COALESCE(tn.booking_form_config->>'app_mode', '') AS app_mode,
			COALESCE(tn.fnb_published, false)                 AS fnb_published
		FROM tenant_tables t
		JOIN tenants tn ON tn.id = t.tenant_id
		WHERE t.qr_token = $1 AND t.is_active = TRUE
		LIMIT 1`, token)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	out := row.ResolvedTable
	// Dine-in diizinkan hanya bila tenant menerima pesanan eksternal
	// (fnb_published = master switch "Terima pesanan dari customer") DAN bisa jual
	// (app_mode ≠ booking_only). Pure kasir (fnb_published=false) → QR discan tetap
	// resolve, tapi AllowsDineIn=false → app customer menampilkan "tak menerima
	// pesanan online".
	out.AllowsDineIn = out.AppMode != "booking_only" && row.FnbPublished
	return &out, nil
}

// TableBelongsToTenant memastikan meja milik tenant yang sama & aktif, mengembalikan
// label meja + app_mode tenant untuk guard order dine-in. Guard wajib saat membuat
// order (cegah order orphan / lintas-tenant).
func (r *Repository) TableBelongsToTenant(ctx context.Context, tenantID, tableID uuid.UUID) (label, appMode string, fnbPublished, ok bool, err error) {
	var row struct {
		Label        string `db:"label"`
		AppMode      string `db:"app_mode"`
		FnbPublished bool   `db:"fnb_published"`
	}
	err = r.db.GetContext(ctx, &row, `
		SELECT
			t.label                                           AS label,
			COALESCE(tn.booking_form_config->>'app_mode', '') AS app_mode,
			COALESCE(tn.fnb_published, false)                 AS fnb_published
		FROM tenant_tables t
		JOIN tenants tn ON tn.id = t.tenant_id
		WHERE t.id = $1 AND t.tenant_id = $2 AND t.is_active = TRUE
		LIMIT 1`, tableID, tenantID)
	if err == sql.ErrNoRows {
		return "", "", false, false, nil
	}
	if err != nil {
		return "", "", false, false, err
	}
	return row.Label, row.AppMode, row.FnbPublished, true, nil
}

package tables

import (
	"time"

	"github.com/google/uuid"
)

// Table adalah satu meja fisik milik tenant untuk self-order dine-in.
// qr_token acak & unik di-encode ke QR yang ditempel di meja.
type Table struct {
	ID        uuid.UUID `db:"id" json:"id"`
	TenantID  uuid.UUID `db:"tenant_id" json:"tenant_id"`
	Label     string    `db:"label" json:"label"`
	QRToken   string    `db:"qr_token" json:"qr_token"`
	IsActive  bool      `db:"is_active" json:"is_active"`
	CreatedAt time.Time `db:"created_at" json:"created_at"`
	UpdatedAt time.Time `db:"updated_at" json:"updated_at"`
}

// UpsertTableReq adalah input create/update meja (admin).
type UpsertTableReq struct {
	Label    string `json:"label" binding:"required"`
	IsActive *bool  `json:"is_active"`
}

// PublicTable adalah meja aktif untuk picker customer (alur "di tempat" tanpa
// scan). Sengaja TANPA qr_token - token hanya untuk QR fisik, bukan dibagikan.
type PublicTable struct {
	ID    uuid.UUID `db:"id" json:"id"`
	Label string    `db:"label" json:"label"`
}

// ResolvedTable adalah hasil resolve QR token untuk customer: konteks tenant +
// nomor meja, tanpa membocorkan data internal lain.
type ResolvedTable struct {
	TenantID     uuid.UUID `db:"tenant_id" json:"tenant_id"`
	TenantSlug   string    `db:"tenant_slug" json:"tenant_slug"`
	TenantName   string    `db:"tenant_name" json:"tenant_name"`
	TableID      uuid.UUID `db:"table_id" json:"table_id"`
	TableLabel   string    `db:"table_label" json:"table_label"`
	AppMode      string    `db:"app_mode" json:"app_mode"`
	AllowsDineIn bool      `db:"-" json:"allows_dinein"`
}

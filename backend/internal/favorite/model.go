package favorite

import "time"

// FavoriteTenant = satu tenant yang difavoritkan customer, lengkap dengan data
// ringkas tenant untuk ditampilkan sebagai kartu di daftar favorit.
type FavoriteTenant struct {
	TenantID         string    `db:"tenant_id" json:"tenant_id"`
	Name             string    `db:"name" json:"name"`
	Slug             string    `db:"slug" json:"slug"`
	BusinessCategory string    `db:"business_category" json:"business_category"`
	LogoURL          string    `db:"logo_url" json:"logo_url"`
	BannerURL        string    `db:"banner_url" json:"banner_url"`
	Address          string    `db:"address" json:"address"`
	CreatedAt        time.Time `db:"created_at" json:"created_at"`
}

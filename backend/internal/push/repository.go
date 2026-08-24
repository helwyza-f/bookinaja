package push

import (
	"context"

	"github.com/jmoiron/sqlx"
)

type Repository struct{ db *sqlx.DB }

func NewRepository(db *sqlx.DB) *Repository { return &Repository{db: db} }

// Upsert menyimpan/memperbarui token (kunci: fcm_token). Token yang berpindah
// pemilik (mis. ganti akun di device sama) ikut ter-update.
func (r *Repository) Upsert(ctx context.Context, t DeviceToken) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO device_tokens (owner_type, owner_id, tenant_id, fcm_token, platform, app_version, last_seen_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
		ON CONFLICT (fcm_token) DO UPDATE SET
			owner_type   = EXCLUDED.owner_type,
			owner_id     = EXCLUDED.owner_id,
			tenant_id    = EXCLUDED.tenant_id,
			platform     = EXCLUDED.platform,
			app_version  = EXCLUDED.app_version,
			last_seen_at = NOW(),
			updated_at   = NOW()
	`, t.OwnerType, t.OwnerID, t.TenantID, t.FCMToken, t.Platform, t.AppVersion)
	return err
}

func (r *Repository) DeleteByToken(ctx context.Context, token string) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM device_tokens WHERE fcm_token = $1`, token)
	return err
}

// DeleteTokens membersihkan token yang ditolak FCM (UNREGISTERED/INVALID).
func (r *Repository) DeleteTokens(ctx context.Context, tokens []string) error {
	if len(tokens) == 0 {
		return nil
	}
	q, args, err := sqlx.In(`DELETE FROM device_tokens WHERE fcm_token IN (?)`, tokens)
	if err != nil {
		return err
	}
	_, err = r.db.ExecContext(ctx, r.db.Rebind(q), args...)
	return err
}

// TokensForOwner mengambil semua token milik satu pemilik (mis. seorang
// customer di banyak perangkat) untuk push personal.
func (r *Repository) TokensForOwner(ctx context.Context, ownerType, ownerID string) ([]DeviceToken, error) {
	var out []DeviceToken
	err := r.db.SelectContext(ctx, &out, `
		SELECT id, owner_type, owner_id, tenant_id, fcm_token, platform, app_version, last_seen_at, created_at, updated_at
		FROM device_tokens
		WHERE owner_type = $1 AND owner_id::text = $2
	`, ownerType, ownerID)
	return out, err
}

// TokensForTenant mengambil token milik staff/owner tenant (untuk notifikasi
// "pesanan masuk"). [excludeOwnerID] menyaring pelaku aksi sendiri.
func (r *Repository) TokensForTenant(ctx context.Context, tenantID, excludeOwnerID string) ([]DeviceToken, error) {
	var out []DeviceToken
	err := r.db.SelectContext(ctx, &out, `
		SELECT id, owner_type, owner_id, tenant_id, fcm_token, platform, app_version, last_seen_at, created_at, updated_at
		FROM device_tokens
		WHERE tenant_id = $1
		  AND owner_type IN ('account','user')
		  AND ($2 = '' OR owner_id::text <> $2)
	`, tenantID, excludeOwnerID)
	return out, err
}

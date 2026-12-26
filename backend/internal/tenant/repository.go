package tenant

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/fnb"
	"github.com/helwiza/backend/internal/platform/access"
	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/helwiza/backend/internal/resource"
	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"
	"github.com/redis/go-redis/v9"
)

type Repository struct {
	db  *sqlx.DB
	rdb *redis.Client
}

func NewRepository(db *sqlx.DB, rdb *redis.Client) *Repository {
	return &Repository{
		db:  db,
		rdb: rdb,
	}
}

// --- REDIS KEY HELPERS ---

func (r *Repository) getProfileCacheKey(slug string) string {
	return fmt.Sprintf("tenant:profile:slug:%s", strings.ToLower(strings.TrimSpace(slug)))
}

func (r *Repository) getPublicProfileCacheKey(slug string) string {
	return fmt.Sprintf("tenant:public_profile:v2:slug:%s", strings.ToLower(strings.TrimSpace(slug)))
}

func (r *Repository) getProfileByIDCacheKey(id string) string {
	return fmt.Sprintf("tenant:profile:id:%s", id)
}

func (r *Repository) getLandingCacheKey(slug string) string {
	return fmt.Sprintf("landing:full:%s", strings.ToLower(strings.TrimSpace(slug)))
}

func (r *Repository) getUserCacheKey(id string) string {
	return fmt.Sprintf("user:profile:%s", id)
}

func (r *Repository) getPublicTenantsCacheKey() string {
	// v4: tambah city/province (wilayah kartu Jelajah) - bump agar cache lama
	// (tanpa field lokasi) tak dipakai setelah deploy.
	return "tenant:public:list:v5"
}

func (r *Repository) getPublicDiscoverFeedCacheKey() string {
	return "discover:public:feed:v4"
}

func (r *Repository) getPlatformBooleanSettingCacheKey(key string) string {
	return fmt.Sprintf("platform:feature:%s", strings.ToLower(strings.TrimSpace(key)))
}

func (r *Repository) getPlanFeatureMatrixCacheKey() string {
	return "platform:plan-features:v1"
}

func (r *Repository) getPlanFeatureMatrixVersionCacheKey() string {
	return "platform:plan-features:version"
}

func (r *Repository) invalidateUserCache(ctx context.Context, userIDs ...uuid.UUID) {
	if r.rdb == nil || len(userIDs) == 0 {
		return
	}
	keys := make([]string, 0, len(userIDs))
	for _, userID := range userIDs {
		if userID != uuid.Nil {
			keys = append(keys, r.getUserCacheKey(userID.String()))
		}
	}
	if len(keys) > 0 {
		_ = r.rdb.Del(ctx, keys...).Err()
	}
}

func (r *Repository) invalidateReservationCacheForTenant(ctx context.Context, tenantID uuid.UUID) {
	if r.rdb == nil || tenantID == uuid.Nil {
		return
	}

	keys := []string{
		fmt.Sprintf("reservation:booking:active:%s", tenantID.String()),
		fmt.Sprintf("reservation:payment-methods:%s", tenantID.String()),
		fmt.Sprintf("reservation:booking:list:%s:all", tenantID.String()),
	}

	var bookingRows []struct {
		ID          uuid.UUID  `db:"id"`
		CustomerID  *uuid.UUID `db:"customer_id"`
		AccessToken *uuid.UUID `db:"access_token"`
		Status      string     `db:"status"`
	}
	if err := r.db.SelectContext(ctx, &bookingRows, `
		SELECT id, customer_id, access_token, status
		FROM bookings
		WHERE tenant_id = $1`, tenantID); err != nil {
		return
	}

	for _, row := range bookingRows {
		if row.ID == uuid.Nil {
			continue
		}
		keys = append(keys,
			fmt.Sprintf("reservation:booking:admin:%s:%s", row.ID.String(), tenantID.String()),
			fmt.Sprintf("reservation:booking:list:%s:%s", tenantID.String(), strings.ToLower(strings.TrimSpace(row.Status))),
		)
		if row.CustomerID != nil && *row.CustomerID != uuid.Nil {
			keys = append(keys, fmt.Sprintf("reservation:booking:customer:%s:%s", row.ID.String(), row.CustomerID.String()))
		}
		if row.AccessToken != nil && *row.AccessToken != uuid.Nil {
			keys = append(keys, fmt.Sprintf("reservation:booking:public:%s", row.AccessToken.String()))
		}
	}

	if len(keys) == 0 {
		return
	}
	_ = r.rdb.Del(ctx, keys...).Err()
}

func (r *Repository) invalidateStaffCacheByRole(ctx context.Context, tenantID, roleID uuid.UUID) {
	if r.rdb == nil || tenantID == uuid.Nil || roleID == uuid.Nil {
		return
	}
	var userIDs []uuid.UUID
	err := r.db.SelectContext(ctx, &userIDs, `
		SELECT id
		FROM users
		WHERE tenant_id = $1 AND role_id = $2 AND role = 'staff'`,
		tenantID, roleID,
	)
	if err == nil {
		r.invalidateUserCache(ctx, userIDs...)
	}
}

func (r *Repository) GetPlatformBooleanSetting(ctx context.Context, key string, field string) (bool, bool, error) {
	if r.rdb != nil {
		cacheKey := r.getPlatformBooleanSettingCacheKey(key)
		var payload map[string]bool
		if val, err := r.rdb.Get(ctx, cacheKey).Result(); err == nil {
			if err := json.Unmarshal([]byte(val), &payload); err == nil {
				value, ok := payload[field]
				return value, ok, nil
			}
		}
	}

	var raw json.RawMessage
	err := r.db.GetContext(ctx, &raw, `
		SELECT value_json
		FROM platform_feature_settings
		WHERE key = $1
		LIMIT 1`,
		key,
	)
	if err == sql.ErrNoRows {
		return false, false, nil
	}
	if err != nil {
		return false, false, err
	}

	var payload map[string]any
	if err := json.Unmarshal(raw, &payload); err != nil {
		return false, false, err
	}
	value, ok := payload[field]
	if !ok {
		return false, false, nil
	}
	booleanValue, ok := value.(bool)
	if !ok {
		return false, false, nil
	}
	if r.rdb != nil {
		cacheKey := r.getPlatformBooleanSettingCacheKey(key)
		if raw, err := json.Marshal(map[string]bool{field: booleanValue}); err == nil {
			_ = r.rdb.Set(ctx, cacheKey, raw, 5*time.Minute).Err()
		}
	}
	return booleanValue, true, nil
}

func (r *Repository) GetPlanFeatureMatrix(ctx context.Context) (map[string][]string, error) {
	if r.rdb != nil {
		if val, err := r.rdb.Get(ctx, r.getPlanFeatureMatrixCacheKey()).Result(); err == nil && strings.TrimSpace(val) != "" {
			var payload struct {
				Plans map[string][]string `json:"plans"`
			}
			if err := json.Unmarshal([]byte(val), &payload); err == nil {
				return access.NormalizePlanFeatureMatrix(payload.Plans), nil
			}
		}
	}

	var raw json.RawMessage
	err := r.db.GetContext(ctx, &raw, `
		SELECT value_json
		FROM platform_feature_settings
		WHERE key = 'plan_features'
		LIMIT 1`)
	if err == sql.ErrNoRows {
		return access.GetPlanFeatureMatrix(), nil
	}
	if err != nil {
		return nil, err
	}

	var payload struct {
		Plans map[string][]string `json:"plans"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, err
	}

	matrix := access.NormalizePlanFeatureMatrix(payload.Plans)
	if r.rdb != nil {
		if encoded, err := access.MarshalNormalizedPlanFeatureMatrix(matrix); err == nil {
			_ = r.rdb.Set(ctx, r.getPlanFeatureMatrixCacheKey(), encoded, 30*time.Minute).Err()
		}
	}
	return matrix, nil
}

func (r *Repository) GetPlanFeatureMatrixVersion(ctx context.Context) (string, error) {
	if r.rdb != nil {
		if val, err := r.rdb.Get(ctx, r.getPlanFeatureMatrixVersionCacheKey()).Result(); err == nil && strings.TrimSpace(val) != "" {
			return strings.TrimSpace(val), nil
		}
	}

	var updatedAt time.Time
	err := r.db.GetContext(ctx, &updatedAt, `
		SELECT updated_at
		FROM platform_feature_settings
		WHERE key = 'plan_features'
		LIMIT 1`)
	if err == sql.ErrNoRows {
		return "", nil
	}
	if err != nil {
		return "", err
	}

	version := updatedAt.UTC().Format(time.RFC3339Nano)
	if r.rdb != nil && version != "" {
		_ = r.rdb.Set(ctx, r.getPlanFeatureMatrixVersionCacheKey(), version, 30*time.Minute).Err()
	}
	return version, nil
}

func (r *Repository) GetCachedPublicDiscoverFeed(ctx context.Context) (*PublicDiscoverFeedResponse, bool) {
	if r.rdb == nil {
		return nil, false
	}
	val, err := r.rdb.Get(ctx, r.getPublicDiscoverFeedCacheKey()).Result()
	if err != nil {
		return nil, false
	}
	var feed PublicDiscoverFeedResponse
	if err := json.Unmarshal([]byte(val), &feed); err != nil {
		return nil, false
	}
	if len(feed.Featured) == 0 && len(feed.Sections) == 0 {
		return nil, false
	}
	return &feed, true
}

func (r *Repository) CachePublicDiscoverFeed(ctx context.Context, feed *PublicDiscoverFeedResponse, ttl time.Duration) {
	if r.rdb == nil || feed == nil {
		return
	}
	if len(feed.Featured) == 0 && len(feed.Sections) == 0 {
		return
	}
	raw, err := json.Marshal(feed)
	if err != nil {
		return
	}
	_ = r.rdb.Set(ctx, r.getPublicDiscoverFeedCacheKey(), raw, ttl).Err()
}

// --- CORE REPOSITORY LOGIC ---

func (r *Repository) GetBySlug(ctx context.Context, slug string) (*Tenant, error) {
	slug = strings.ToLower(strings.TrimSpace(slug))
	cacheKey := r.getProfileCacheKey(slug)

	// 1. Try Redis
	val, err := r.rdb.Get(ctx, cacheKey).Result()
	if err == nil {
		var t Tenant
		if err := json.Unmarshal([]byte(val), &t); err == nil {
			return &t, nil
		}
	}

	// 2. Database Lookup
	var t Tenant
	query := `SELECT * FROM tenants WHERE LOWER(TRIM(slug)) = $1 LIMIT 1`
	err = r.db.GetContext(ctx, &t, query, slug)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	// 3. Set Cache (TTL 24 Jam)
	jsonData, _ := json.Marshal(t)
	r.rdb.Set(ctx, cacheKey, jsonData, 24*time.Hour)

	return &t, nil
}

func (r *Repository) GetPublicProfileBySlug(ctx context.Context, slug string) (*PublicTenantProfile, error) {
	slug = strings.ToLower(strings.TrimSpace(slug))
	cacheKey := r.getPublicProfileCacheKey(slug)

	if r.rdb != nil {
		val, err := r.rdb.Get(ctx, cacheKey).Result()
		if err == nil {
			var profile PublicTenantProfile
			if err := json.Unmarshal([]byte(val), &profile); err == nil && profile.SelfOrderPaymentTiming != "" {
				return &profile, nil
			}
		}
	}

	var profile PublicTenantProfile
	err := r.db.GetContext(ctx, &profile, `
		SELECT
			t.id,
			t.name,
			t.slug,
			COALESCE(t.is_published, false) AS is_published,
			COALESCE(owner.email, '') AS owner_email,
			COALESCE(t.fnb_published, false) AS fnb_published,
			t.takeaway_enabled,
			COALESCE(NULLIF(BTRIM(t.self_order_payment_timing), ''), 'pay_first') AS self_order_payment_timing,
			COALESCE(t.menu_public, true) AS menu_public,
			COALESCE(t.discover_listed, true) AS discover_listed,
			COALESCE(t.business_category, '') AS business_category,
			COALESCE(t.business_type, '') AS business_type,
			COALESCE(t.slogan, '') AS slogan,
			COALESCE(t.tagline, '') AS tagline,
			COALESCE(t.about_us, '') AS about_us,
			COALESCE(t.features, ARRAY[]::text[]) AS features,
			COALESCE(t.terms_content, '') AS terms_content,
			COALESCE(t.privacy_content, '') AS privacy_content,
			COALESCE(t.primary_color, '#3b82f6') AS primary_color,
			COALESCE(t.logo_url, '') AS logo_url,
			COALESCE(t.banner_url, '') AS banner_url,
			COALESCE(t.gallery, ARRAY[]::text[]) AS gallery,
			COALESCE(t.address, '') AS address,
			t.latitude,
			t.longitude,
			COALESCE(t.whatsapp_number, '') AS whatsapp_number,
			COALESCE(t.phone, '') AS phone,
			COALESCE(t.business_email, '') AS business_email,
			COALESCE(t.instagram_url, '') AS instagram_url,
			COALESCE(t.tiktok_url, '') AS tiktok_url,
			CASE WHEN jsonb_typeof(t.socials) = 'array' THEN t.socials ELSE '[]'::jsonb END AS socials,
			COALESCE(t.map_iframe_url, '') AS map_iframe_url,
			COALESCE(t.google_place_id, '') AS google_place_id,
			COALESCE(t.google_place_name, '') AS google_place_name,
			COALESCE(t.meta_title, '') AS meta_title,
			COALESCE(t.meta_description, '') AS meta_description,
			COALESCE(t.landing_page_config, '{}'::jsonb) AS landing_page_config,
			COALESCE(t.landing_theme_config, '{}'::jsonb) AS landing_theme_config,
			COALESCE(t.booking_form_config, '{}'::jsonb) AS booking_form_config,
			COALESCE(t.open_time, '09:00') AS open_time,
			COALESCE(t.close_time, '22:00') AS close_time,
			COALESCE(t.is_24h, FALSE) AS is_24h,
			COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta') AS timezone
		FROM tenants t
		LEFT JOIN LATERAL (
			SELECT u.email
			FROM users u
			WHERE u.tenant_id = t.id
			  AND u.role = 'owner'
			  AND u.deleted_at IS NULL
			ORDER BY u.created_at ASC
			LIMIT 1
		) owner ON TRUE
		WHERE LOWER(TRIM(t.slug)) = $1
		LIMIT 1`,
		slug,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	if r.rdb != nil {
		if jsonData, err := json.Marshal(profile); err == nil {
			_ = r.rdb.Set(ctx, cacheKey, jsonData, 24*time.Hour).Err()
		}
	}

	return &profile, nil
}

func (r *Repository) GetPublicLandingData(ctx context.Context, slug string) (map[string]interface{}, error) {
	slug = strings.ToLower(strings.TrimSpace(slug))
	cacheKey := r.getLandingCacheKey(slug)

	// 1. Try Redis
	val, err := r.rdb.Get(ctx, cacheKey).Result()
	if err == nil {
		var cachedData map[string]interface{}
		if err := json.Unmarshal([]byte(val), &cachedData); err == nil {
			return cachedData, nil
		}
	}

	// 2. DB Miss: Build Data
	tenant, err := r.GetBySlug(ctx, slug)
	if err != nil || tenant == nil {
		return nil, fmt.Errorf("business not found")
	}

	resources, err := r.ListResourceSummaries(ctx, tenant.ID)
	if err != nil {
		return nil, err
	}

	result := map[string]interface{}{
		"profile":   tenant,
		"resources": resources,
	}
	// Bundel preview menu + ringkasan ulasan agar app tak perlu 2 request
	// tambahan saat buka profil. Menu: cache landing sudah dibust fnb saat menu
	// diedit (InvalidateTenantCache), jadi tetap fresh. Ulasan: churn rendah,
	// staleness ≤ TTL dapat diterima untuk teaser.
	if menu, total, err := r.landingMenuPreview(ctx, tenant.ID, 10); err == nil {
		result["menu_preview"] = menu
		result["menu_total"] = total
	}
	if rev, err := r.landingReviewSummary(ctx, tenant.ID, 3); err == nil {
		result["reviews"] = rev
	}

	// 3. Cache it (TTL 1 Jam - Karena resources sering berubah)
	jsonData, _ := json.Marshal(result)
	r.rdb.Set(ctx, cacheKey, jsonData, time.Hour)

	return result, nil
}

// landingMenuPreview mengembalikan preview item menu F&B tersedia (untuk teaser
// di profil) + total item tersedia (untuk "Lihat semua (N)" & chip "N menu").
func (r *Repository) landingMenuPreview(ctx context.Context, tenantID uuid.UUID, limit int) ([]map[string]interface{}, int, error) {
	var total int
	if err := r.db.GetContext(ctx, &total,
		`SELECT COUNT(*) FROM fnb_items WHERE tenant_id = $1 AND is_available = true AND is_sellable = true AND COALESCE(kind,'') <> 'archived' AND id NOT IN (SELECT variant_item_id FROM fnb_item_variants WHERE tenant_id = $1 AND variant_item_id <> parent_item_id)`, tenantID); err != nil {
		return nil, 0, err
	}
	if total == 0 {
		return []map[string]interface{}{}, 0, nil
	}
	rows, err := r.db.QueryxContext(ctx, `
		SELECT id::text AS id, name, COALESCE(description,'') AS description,
		       price, COALESCE(category,'') AS category, COALESCE(image_url,'') AS image_url,
		       is_available
		FROM fnb_items
		WHERE tenant_id = $1 AND is_available = true AND is_sellable = true AND COALESCE(kind,'') <> 'archived' AND id NOT IN (SELECT variant_item_id FROM fnb_item_variants WHERE tenant_id = $1 AND variant_item_id <> parent_item_id)
		ORDER BY category ASC, name ASC
		LIMIT $2`, tenantID, limit)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	items := []map[string]interface{}{}
	for rows.Next() {
		m := make(map[string]interface{})
		if err := rows.MapScan(m); err != nil {
			return nil, 0, err
		}
		items = append(items, m)
	}
	return items, total, nil
}

// landingReviewSummary: rata-rata + jumlah + beberapa ulasan terbaru.
func (r *Repository) landingReviewSummary(ctx context.Context, tenantID uuid.UUID, limit int) (map[string]interface{}, error) {
	var agg struct {
		Average float64 `db:"average"`
		Count   int     `db:"count"`
	}
	if err := r.db.GetContext(ctx, &agg,
		`SELECT COALESCE(ROUND(AVG(rating)::numeric,2),0)::float8 AS average, COUNT(*) AS count
		 FROM tenant_reviews WHERE tenant_id = $1`, tenantID); err != nil {
		return nil, err
	}
	rows, err := r.db.QueryxContext(ctx, `
		SELECT rv.rating, COALESCE(rv.comment,'') AS comment,
		       COALESCE(c.name,'Pelanggan') AS customer_name, rv.created_at
		FROM tenant_reviews rv
		LEFT JOIN customers c ON c.id = rv.customer_id
		WHERE rv.tenant_id = $1
		ORDER BY rv.created_at DESC LIMIT $2`, tenantID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []map[string]interface{}{}
	for rows.Next() {
		m := make(map[string]interface{})
		if err := rows.MapScan(m); err != nil {
			return nil, err
		}
		list = append(list, m)
	}
	return map[string]interface{}{"average": agg.Average, "count": agg.Count, "items": list}, nil
}

func (r *Repository) GetDepositSettings(ctx context.Context, tenantID uuid.UUID) (*TenantDepositSetting, error) {
	var setting TenantDepositSetting
	err := r.db.GetContext(ctx, &setting, `
		SELECT tenant_id, payment_mode, dp_enabled, dp_percentage, dp_nominal, payment_hold_minutes, created_at, updated_at
		FROM tenant_deposit_settings
		WHERE tenant_id = $1
		LIMIT 1`, tenantID)
	if err == sql.ErrNoRows {
		now := time.Now().UTC()
		// Default: tanpa DP (bayar di tempat / cash). DP baru diaktifkan tenant
		// setelah menyiapkan metode pembayaran online. 40% dipakai sebagai
		// nilai awal kalau nanti DP dinyalakan.
		setting = TenantDepositSetting{
			TenantID:           tenantID,
			PaymentMode:        PaymentModeNone,
			DPEnabled:          false,
			DPPercentage:       40,
			PaymentHoldMinutes: 15,
			CreatedAt:          now,
			UpdatedAt:          now,
		}
		if _, insertErr := r.db.ExecContext(ctx, `
			INSERT INTO tenant_deposit_settings (tenant_id, payment_mode, dp_enabled, dp_percentage, created_at, updated_at)
			VALUES ($1, 'none', $2, $3, NOW(), NOW())
			ON CONFLICT (tenant_id) DO NOTHING`, tenantID, false, 40); insertErr != nil {
			return nil, insertErr
		}
	} else if err != nil {
		return nil, err
	}

	var overrides []ResourceDepositOverride
	if err := r.db.SelectContext(ctx, &overrides, `
		SELECT o.id, o.tenant_id, o.resource_id, COALESCE(r.name, '') AS resource_name,
			o.override_dp, o.payment_mode, o.dp_enabled, o.dp_percentage, o.created_at, o.updated_at
		FROM tenant_resource_deposit_overrides o
		LEFT JOIN resources r ON r.id = o.resource_id AND r.tenant_id = o.tenant_id
		WHERE o.tenant_id = $1
		ORDER BY COALESCE(r.name, '') ASC`, tenantID); err != nil {
		return nil, err
	}
	setting.ResourceConfigs = overrides
	return &setting, nil
}

func (r *Repository) UpsertDepositSettings(ctx context.Context, tenantID uuid.UUID, req TenantDepositSettingUpdateReq) (*TenantDepositSetting, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO tenant_deposit_settings (tenant_id, payment_mode, dp_enabled, dp_percentage, dp_nominal, payment_hold_minutes, created_at, updated_at)
		VALUES ($1, $2, $3, $4, COALESCE($5::numeric, 0), COALESCE($6::int, 15), NOW(), NOW())
		ON CONFLICT (tenant_id) DO UPDATE
		SET payment_mode = EXCLUDED.payment_mode,
			dp_enabled = EXCLUDED.dp_enabled,
			dp_percentage = EXCLUDED.dp_percentage,
			dp_nominal = COALESCE($5::numeric, tenant_deposit_settings.dp_nominal),
			payment_hold_minutes = COALESCE($6::int, tenant_deposit_settings.payment_hold_minutes),
			updated_at = NOW()`,
		tenantID, req.PaymentMode, req.DPEnabled, req.DPPercentage, req.DPNominal, req.PaymentHoldMinutes,
	); err != nil {
		return nil, err
	}

	if _, err := tx.ExecContext(ctx, `DELETE FROM tenant_resource_deposit_overrides WHERE tenant_id = $1`, tenantID); err != nil {
		return nil, err
	}
	for _, item := range req.ResourceConfigs {
		resourceID, parseErr := uuid.Parse(strings.TrimSpace(item.ResourceID))
		if parseErr != nil {
			return nil, parseErr
		}
		var resourceOwned bool
		if err := tx.GetContext(ctx, &resourceOwned, `
			SELECT EXISTS(
				SELECT 1
				FROM resources
				WHERE id = $1 AND tenant_id = $2
			)`,
			resourceID, tenantID,
		); err != nil {
			return nil, err
		}
		if !resourceOwned {
			return nil, fmt.Errorf("resource override deposit tidak valid untuk tenant ini")
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO tenant_resource_deposit_overrides (
				id, tenant_id, resource_id, override_dp, payment_mode, dp_enabled, dp_percentage, created_at, updated_at
			) VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW())`,
			uuid.New(), tenantID, resourceID, item.OverrideDP, item.PaymentMode, item.DPEnabled, item.DPPercentage,
		); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return r.GetDepositSettings(ctx, tenantID)
}

func (r *Repository) GetCancellationSettings(ctx context.Context, tenantID uuid.UUID) (*TenantCancellationSetting, error) {
	var s TenantCancellationSetting
	err := r.db.GetContext(ctx, &s, `
		SELECT tenant_id, customer_cancel_enabled, cutoff_hours, refund_mode, require_reason, allowed_statuses, created_at, updated_at
		FROM tenant_cancellation_settings
		WHERE tenant_id = $1
		LIMIT 1`, tenantID)
	if err == sql.ErrNoRows {
		if _, insertErr := r.db.ExecContext(ctx, `
			INSERT INTO tenant_cancellation_settings (tenant_id)
			VALUES ($1)
			ON CONFLICT (tenant_id) DO NOTHING`, tenantID); insertErr != nil {
			return nil, insertErr
		}
		return r.GetCancellationSettings(ctx, tenantID)
	} else if err != nil {
		return nil, err
	}
	return &s, nil
}

func (r *Repository) UpsertCancellationSettings(ctx context.Context, tenantID uuid.UUID, req TenantCancellationSettingUpdateReq) (*TenantCancellationSetting, error) {
	allowed := strings.TrimSpace(req.AllowedStatuses)
	if allowed == "" {
		allowed = "pending,confirmed"
	}
	if _, err := r.db.ExecContext(ctx, `
		INSERT INTO tenant_cancellation_settings (tenant_id, customer_cancel_enabled, cutoff_hours, refund_mode, require_reason, allowed_statuses, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
		ON CONFLICT (tenant_id) DO UPDATE
		SET customer_cancel_enabled = EXCLUDED.customer_cancel_enabled,
			cutoff_hours = EXCLUDED.cutoff_hours,
			refund_mode = EXCLUDED.refund_mode,
			require_reason = EXCLUDED.require_reason,
			allowed_statuses = EXCLUDED.allowed_statuses,
			updated_at = NOW()`,
		tenantID, req.CustomerCancelEnabled, req.CutoffHours, req.RefundMode, req.RequireReason, allowed,
	); err != nil {
		return nil, err
	}
	return r.GetCancellationSettings(ctx, tenantID)
}

// DemoTenant - tenant demo (login tanpa password) untuk tombol "Coba demo" di app.
type DemoTenant struct {
	Slug             string `db:"slug" json:"slug"`
	Name             string `db:"name" json:"name"`
	BusinessCategory string `db:"business_category" json:"business_category"`
	LogoURL          string `db:"logo_url" json:"logo_url"`
	Tagline          string `db:"tagline" json:"tagline"`
	BannerURL        string `db:"banner_url" json:"banner_url"`
	AppMode          string `db:"app_mode" json:"app_mode"`
}

// ListDemoTenants mengembalikan semua tenant demo, urut nama.
func (r *Repository) ListDemoTenants(ctx context.Context) ([]DemoTenant, error) {
	items := []DemoTenant{}
	err := r.db.SelectContext(ctx, &items, `
		SELECT slug, name, COALESCE(business_category, '') AS business_category,
		       COALESCE(logo_url, '') AS logo_url, COALESCE(tagline, '') AS tagline,
		       COALESCE(banner_url, '') AS banner_url,
		       COALESCE(NULLIF(booking_form_config->>'app_mode', ''), 'booking_pos') AS app_mode
		FROM tenants WHERE is_demo = TRUE ORDER BY name`)
	return items, err
}

func (r *Repository) ListPublicTenants(ctx context.Context) ([]TenantDirectoryItem, error) {
	var items []TenantDirectoryItem
	cacheKey := r.getPublicTenantsCacheKey()
	if val, err := r.rdb.Get(ctx, cacheKey).Result(); err == nil {
		if err := json.Unmarshal([]byte(val), &items); err == nil {
			if len(items) > 0 {
				return items, nil
			}
		}
	}
	err := r.db.SelectContext(ctx, &items, `
		SELECT
			tenants.id,
			tenants.name,
			tenants.slug,
			tenants.business_category,
			tenants.business_type,
			tenants.latitude,
			tenants.longitude,
			COALESCE(tenants.district, '') AS district,
			COALESCE(tenants.city, '') AS city,
			COALESCE(tenants.province, '') AS province,
			COALESCE(tenants.tagline, '') AS tagline,
			COALESCE(tenants.slogan, '') AS slogan,
			COALESCE(tenants.about_us, '') AS about_us,
			COALESCE(tenants.primary_color, '#3b82f6') AS primary_color,
			COALESCE(tenants.logo_url, '') AS logo_url,
			COALESCE(tenants.banner_url, '') AS banner_url,
			COALESCE(tenants.open_time, '09:00') AS open_time,
			COALESCE(tenants.close_time, '22:00') AS close_time,
			COALESCE(tenants.is_24h, FALSE) AS is_24h,
			COALESCE(tenants.discovery_headline, '') AS discovery_headline,
			COALESCE(tenants.discovery_subheadline, '') AS discovery_subheadline,
			COALESCE(tenants.discovery_tags, ARRAY[]::text[]) AS discovery_tags,
			COALESCE(tenants.discovery_badges, ARRAY[]::text[]) AS discovery_badges,
			COALESCE(tenants.promo_label, '') AS promo_label,
			COALESCE(tenants.featured_image_url, '') AS featured_image_url,
			COALESCE(tenants.highlight_copy, '') AS highlight_copy,
			COALESCE(tenants.discovery_featured, false) AS discovery_featured,
			COALESCE(tenants.discovery_promoted, false) AS discovery_promoted,
			COALESCE(tenants.discovery_priority, 0) AS discovery_priority,
			tenants.promo_starts_at,
			tenants.promo_ends_at,
			COALESCE(discovery_stats.impressions_30d, 0) AS discovery_impressions_30d,
			COALESCE(discovery_stats.clicks_30d, 0) AS discovery_clicks_30d,
			COALESCE(discovery_stats.ctr_30d, 0) AS discovery_ctr_30d,
			COALESCE(resource_stats.resource_count, 0) AS resource_count,
			COALESCE(NULLIF(tenants.booking_form_config->>'app_mode', ''), 'booking_pos') AS app_mode,
			COALESCE(tenants.fnb_published, false) AS fnb_published,
			(
				COALESCE(tenants.is_published, false) = true
				AND COALESCE(tenants.booking_form_config->>'app_mode', '') <> 'pos_only'
				AND COALESCE(TRIM(tenants.whatsapp_number), '') <> ''
				AND EXISTS (
					SELECT 1 FROM resources r3
					JOIN resource_items ri3 ON ri3.resource_id = r3.id
					WHERE r3.tenant_id = tenants.id AND r3.status <> 'deleted'
				)
			) AS offers_booking,
			(
				COALESCE(tenants.fnb_published, false) = true
				AND COALESCE(tenants.booking_form_config->>'app_mode', '') <> 'booking_only'
			) AS offers_dinein,
			(
				COALESCE(tenants.is_published, false) = true
				AND COALESCE(tenants.fnb_published, false) = false
				AND COALESCE(tenants.booking_form_config->>'app_mode', '') <> 'booking_only'
				AND EXISTS (
					SELECT 1 FROM fnb_items fi3
					WHERE fi3.tenant_id = tenants.id AND fi3.is_available = true AND fi3.is_sellable = true
				)
			) AS offers_catalog,
			COALESCE(price_stats.starting_price, 0) AS starting_price,
			COALESCE(top_resource.name, '') AS top_resource_name,
			COALESCE(top_resource.category, '') AS top_resource_type,
			tenants.created_at
		FROM tenants
		LEFT JOIN (
			SELECT tenant_id, COUNT(*) AS resource_count
			FROM resources
			WHERE status != 'deleted'
			GROUP BY tenant_id
		) resource_stats ON resource_stats.tenant_id = tenants.id
		LEFT JOIN (
			SELECT
				tenant_id,
				COUNT(*) FILTER (WHERE event_type = 'impression' AND created_at >= NOW() - INTERVAL '30 days') AS impressions_30d,
				COUNT(*) FILTER (WHERE event_type = 'click' AND created_at >= NOW() - INTERVAL '30 days') AS clicks_30d,
				CASE
					WHEN COUNT(*) FILTER (WHERE event_type = 'impression' AND created_at >= NOW() - INTERVAL '30 days') = 0 THEN 0
					ELSE ROUND(
						(
							COUNT(*) FILTER (WHERE event_type = 'click' AND created_at >= NOW() - INTERVAL '30 days')::numeric
							/ COUNT(*) FILTER (WHERE event_type = 'impression' AND created_at >= NOW() - INTERVAL '30 days')::numeric
						) * 100,
						2
					)
				END AS ctr_30d
			FROM discovery_feed_events
			GROUP BY tenant_id
		) discovery_stats ON discovery_stats.tenant_id = tenants.id
		LEFT JOIN (
			SELECT r.tenant_id, MIN(ri.price) AS starting_price
			FROM resources r
			JOIN resource_items ri ON ri.resource_id = r.id
			WHERE r.status != 'deleted'
			GROUP BY r.tenant_id
		) price_stats ON price_stats.tenant_id = tenants.id
		LEFT JOIN (
			SELECT DISTINCT ON (tenant_id)
				tenant_id, name, category
			FROM resources
			WHERE status != 'deleted'
			ORDER BY tenant_id, created_at DESC, name ASC
		) top_resource ON top_resource.tenant_id = tenants.id
		-- Feed gabungan: tampilkan tenant yang memenuhi syarat BOOKING atau MAKAN.
		WHERE (
			-- (A) Bisnis booking: tayang, punya resource+paket, ada kontak, bukan pos_only.
			(
				COALESCE(tenants.is_published, false) = true
				AND EXISTS (
					SELECT 1 FROM resources r2
					JOIN resource_items ri2 ON ri2.resource_id = r2.id
					WHERE r2.tenant_id = tenants.id AND r2.status <> 'deleted'
				)
				AND COALESCE(TRIM(tenants.whatsapp_number), '') <> ''
				AND COALESCE(tenants.booking_form_config->>'app_mode', '') <> 'pos_only'
			)
			-- (B) Bisnis Makan: opt-in self-order (fnb_published) & bukan booking_only.
			OR (
				COALESCE(tenants.fnb_published, false) = true
				AND COALESCE(tenants.booking_form_config->>'app_mode', '') <> 'booking_only'
			)
			-- (C) Etalase katalog makan: halaman katalog tayang (is_published) &
			-- punya menu, walau self-order belum aktif → tampil "Lihat menu".
			OR (
				COALESCE(tenants.is_published, false) = true
				AND COALESCE(tenants.booking_form_config->>'app_mode', '') <> 'booking_only'
				AND EXISTS (
					SELECT 1 FROM fnb_items fic
					WHERE fic.tenant_id = tenants.id AND fic.is_available = true AND fic.is_sellable = true
				)
			)
		)
		AND COALESCE(tenants.discover_listed, true) = true
		AND TRIM(COALESCE(tenants.name, '')) <> ''
		ORDER BY tenants.discovery_priority DESC, tenants.created_at DESC, tenants.name ASC`)
	if err != nil {
		if isDiscoverySchemaError(err) {
			items, err = r.listPublicTenantsLegacy(ctx)
		}
		if err != nil {
			return nil, err
		}
	}
	if len(items) > 0 {
		if raw, marshalErr := json.Marshal(items); marshalErr == nil {
			_ = r.rdb.Set(ctx, cacheKey, raw, 30*time.Minute).Err()
		}
	}
	return items, nil
}

func (r *Repository) listPublicTenantsLegacy(ctx context.Context) ([]TenantDirectoryItem, error) {
	var items []TenantDirectoryItem
	err := r.db.SelectContext(ctx, &items, `
		SELECT
			tenants.id,
			tenants.name,
			tenants.slug,
			tenants.business_category,
			tenants.business_type,
			tenants.latitude,
			tenants.longitude,
			COALESCE(tenants.district, '') AS district,
			COALESCE(tenants.city, '') AS city,
			COALESCE(tenants.province, '') AS province,
			COALESCE(tenants.tagline, '') AS tagline,
			COALESCE(tenants.slogan, '') AS slogan,
			COALESCE(tenants.about_us, '') AS about_us,
			COALESCE(tenants.primary_color, '#3b82f6') AS primary_color,
			COALESCE(tenants.logo_url, '') AS logo_url,
			COALESCE(tenants.banner_url, '') AS banner_url,
			COALESCE(tenants.open_time, '09:00') AS open_time,
			COALESCE(tenants.close_time, '22:00') AS close_time,
			COALESCE(tenants.is_24h, FALSE) AS is_24h,
			'' AS discovery_headline,
			'' AS discovery_subheadline,
			ARRAY[]::text[] AS discovery_tags,
			ARRAY[]::text[] AS discovery_badges,
			'' AS promo_label,
			'' AS featured_image_url,
			'' AS highlight_copy,
			false AS discovery_featured,
			false AS discovery_promoted,
			0 AS discovery_priority,
			NULL::timestamptz AS promo_starts_at,
			NULL::timestamptz AS promo_ends_at,
			0::bigint AS discovery_impressions_30d,
			0::bigint AS discovery_clicks_30d,
			0::numeric AS discovery_ctr_30d,
			COALESCE(resource_stats.resource_count, 0) AS resource_count,
			COALESCE(NULLIF(tenants.booking_form_config->>'app_mode', ''), 'booking_pos') AS app_mode,
			COALESCE(tenants.fnb_published, false) AS fnb_published,
			(
				COALESCE(tenants.is_published, false) = true
				AND COALESCE(tenants.booking_form_config->>'app_mode', '') <> 'pos_only'
				AND COALESCE(TRIM(tenants.whatsapp_number), '') <> ''
				AND EXISTS (
					SELECT 1 FROM resources r3
					JOIN resource_items ri3 ON ri3.resource_id = r3.id
					WHERE r3.tenant_id = tenants.id AND r3.status <> 'deleted'
				)
			) AS offers_booking,
			(
				COALESCE(tenants.fnb_published, false) = true
				AND COALESCE(tenants.booking_form_config->>'app_mode', '') <> 'booking_only'
			) AS offers_dinein,
			(
				COALESCE(tenants.is_published, false) = true
				AND COALESCE(tenants.fnb_published, false) = false
				AND COALESCE(tenants.booking_form_config->>'app_mode', '') <> 'booking_only'
				AND EXISTS (
					SELECT 1 FROM fnb_items fi3
					WHERE fi3.tenant_id = tenants.id AND fi3.is_available = true AND fi3.is_sellable = true
				)
			) AS offers_catalog,
			COALESCE(price_stats.starting_price, 0) AS starting_price,
			COALESCE(top_resource.name, '') AS top_resource_name,
			COALESCE(top_resource.category, '') AS top_resource_type,
			tenants.created_at
		FROM tenants
		LEFT JOIN (
			SELECT tenant_id, COUNT(*) AS resource_count
			FROM resources
			WHERE status != 'deleted'
			GROUP BY tenant_id
		) resource_stats ON resource_stats.tenant_id = tenants.id
		LEFT JOIN (
			SELECT r.tenant_id, MIN(ri.price) AS starting_price
			FROM resources r
			JOIN resource_items ri ON ri.resource_id = r.id
			WHERE r.status != 'deleted'
			GROUP BY r.tenant_id
		) price_stats ON price_stats.tenant_id = tenants.id
		LEFT JOIN (
			SELECT DISTINCT ON (tenant_id)
				tenant_id, name, category
			FROM resources
			WHERE status != 'deleted'
			ORDER BY tenant_id, created_at DESC, name ASC
		) top_resource ON top_resource.tenant_id = tenants.id
		-- Feed gabungan (lihat query utama): booking ATAU makan.
		WHERE (
			(
				COALESCE(tenants.is_published, false) = true
				AND EXISTS (
					SELECT 1 FROM resources r2
					JOIN resource_items ri2 ON ri2.resource_id = r2.id
					WHERE r2.tenant_id = tenants.id AND r2.status <> 'deleted'
				)
				AND COALESCE(TRIM(tenants.whatsapp_number), '') <> ''
				AND COALESCE(tenants.booking_form_config->>'app_mode', '') <> 'pos_only'
			)
			OR (
				COALESCE(tenants.fnb_published, false) = true
				AND COALESCE(tenants.booking_form_config->>'app_mode', '') <> 'booking_only'
			)
			OR (
				COALESCE(tenants.is_published, false) = true
				AND COALESCE(tenants.booking_form_config->>'app_mode', '') <> 'booking_only'
				AND EXISTS (
					SELECT 1 FROM fnb_items fic
					WHERE fic.tenant_id = tenants.id AND fic.is_available = true AND fic.is_sellable = true
				)
			)
		)
		AND COALESCE(tenants.discover_listed, true) = true
		AND TRIM(COALESCE(tenants.name, '')) <> ''
		ORDER BY tenants.created_at DESC, tenants.name ASC`)
	return items, err
}

func (r *Repository) GetCustomerDiscoverySignals(ctx context.Context, customerID uuid.UUID) (*CustomerDiscoverySignals, error) {
	signals := &CustomerDiscoverySignals{
		FavoriteCategories: map[string]int{},
		FavoriteTypes:      map[string]int{},
		VisitedTenants:     map[uuid.UUID]int{},
	}

	type categoryRow struct {
		Category string `db:"category"`
		Total    int    `db:"total"`
	}
	var categoryRows []categoryRow
	if err := r.db.SelectContext(ctx, &categoryRows, `
		SELECT
			LOWER(COALESCE(NULLIF(TRIM(t.business_category), ''), 'lainnya')) AS category,
			COUNT(*) AS total
		FROM bookings b
		JOIN tenants t ON t.id = b.tenant_id
		WHERE b.customer_id = $1
		GROUP BY 1
		ORDER BY total DESC`, customerID); err != nil {
		return nil, err
	}
	for _, row := range categoryRows {
		signals.FavoriteCategories[row.Category] = row.Total
		signals.TotalBookings += row.Total
	}

	type typeRow struct {
		BusinessType string `db:"business_type"`
		Total        int    `db:"total"`
	}
	var typeRows []typeRow
	if err := r.db.SelectContext(ctx, &typeRows, `
		SELECT
			LOWER(COALESCE(NULLIF(TRIM(t.business_type), ''), '')) AS business_type,
			COUNT(*) AS total
		FROM bookings b
		JOIN tenants t ON t.id = b.tenant_id
		WHERE b.customer_id = $1
		GROUP BY 1
		ORDER BY total DESC`, customerID); err != nil {
		return nil, err
	}
	for _, row := range typeRows {
		if strings.TrimSpace(row.BusinessType) == "" {
			continue
		}
		signals.FavoriteTypes[row.BusinessType] = row.Total
	}

	type tenantRow struct {
		TenantID uuid.UUID `db:"tenant_id"`
		Total    int       `db:"total"`
	}
	var tenantRows []tenantRow
	if err := r.db.SelectContext(ctx, &tenantRows, `
		SELECT tenant_id, COUNT(*) AS total
		FROM bookings
		WHERE customer_id = $1
		GROUP BY tenant_id
		ORDER BY total DESC`, customerID); err != nil {
		return nil, err
	}
	for _, row := range tenantRows {
		signals.VisitedTenants[row.TenantID] = row.Total
	}

	if err := r.db.GetContext(ctx, &signals.AverageSpend, `
		SELECT COALESCE(AVG(NULLIF(grand_total, 0)), 0)
		FROM bookings
		WHERE customer_id = $1
		  AND COALESCE(grand_total, 0) > 0`, customerID); err != nil {
		return nil, err
	}

	if err := r.db.GetContext(ctx, &signals.EveningBookings, `
		SELECT COUNT(*)
		FROM bookings
		WHERE customer_id = $1
		  AND EXTRACT(HOUR FROM start_time) >= 18`, customerID); err != nil {
		return nil, err
	}

	return signals, nil
}

func isDiscoverySchemaError(err error) bool {
	if err == nil {
		return false
	}
	message := strings.ToLower(err.Error())
	return strings.Contains(message, "column") ||
		strings.Contains(message, "discovery_") ||
		strings.Contains(message, "featured_image_url") ||
		strings.Contains(message, "promo_starts_at") ||
		strings.Contains(message, "promo_ends_at")
}

func (r *Repository) CreateWithAdmin(ctx context.Context, t Tenant, u User) error {
	// Default nota baru: rincian add-on ditampilkan (samakan dgn DEFAULT kolom;
	// tanpa ini zero-value bool `false` akan menimpa default TRUE saat INSERT).
	t.ReceiptShowAddons = true

	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	_, err = tx.NamedExecContext(ctx, `
		INSERT INTO tenants (
			id, name, slug, business_category, business_type, 
			plan, subscription_status, subscription_current_period_start, subscription_current_period_end,
			slogan, tagline, about_us, features, primary_color,
			whatsapp_number, timezone,
			landing_page_config, landing_theme_config, booking_form_config,
			discovery_headline, discovery_subheadline, discovery_tags, discovery_badges, promo_label, featured_image_url, highlight_copy,
			discovery_featured, discovery_promoted, discovery_priority, promo_starts_at, promo_ends_at,
			receipt_title, receipt_subtitle, receipt_footer, receipt_whatsapp_text, receipt_template, receipt_show_addons,
			receipt_channel, printer_enabled, printer_name, printer_mode, printer_endpoint, printer_auto_print, printer_status,
			referral_code, referred_by_tenant_id,
			created_at
		) VALUES (
			:id, :name, :slug, :business_category, :business_type, 
			:plan, :subscription_status, :subscription_current_period_start, :subscription_current_period_end,
			:slogan, :tagline, :about_us, :features, :primary_color,
			:whatsapp_number, :timezone,
			:landing_page_config, :landing_theme_config, :booking_form_config,
			:discovery_headline, :discovery_subheadline, :discovery_tags, :discovery_badges, :promo_label, :featured_image_url, :highlight_copy,
			:discovery_featured, :discovery_promoted, :discovery_priority, :promo_starts_at, :promo_ends_at,
			:receipt_title, :receipt_subtitle, :receipt_footer, :receipt_whatsapp_text, :receipt_template, :receipt_show_addons,
			:receipt_channel, :printer_enabled, :printer_name, :printer_mode, :printer_endpoint, :printer_auto_print, :printer_status,
			:referral_code, :referred_by_tenant_id,
			:created_at
		)`, t)
	if err != nil {
		return err
	}

	_, err = tx.NamedExecContext(ctx, `
		INSERT INTO users (
			id, tenant_id, name, email, password, google_subject, email_verified_at,
			password_setup_required, role, created_at
		) 
		VALUES (
			:id, :tenant_id, :name, :email, :password, :google_subject, :email_verified_at,
			:password_setup_required, :role, :created_at
		)`, u)
	if err != nil {
		return err
	}

	if err := r.seedDefaultStaffRolesTx(ctx, tx, t.ID); err != nil {
		return err
	}

	if err := tx.Commit(); err != nil {
		return err
	}

	// Clear potential negative cache or pre-warm if necessary
	r.rdb.Del(ctx,
		r.getProfileCacheKey(t.Slug),
		r.getPublicProfileCacheKey(t.Slug),
		r.getPublicTenantsCacheKey(),
		r.getPublicDiscoverFeedCacheKey(),
		fmt.Sprintf("tenant_id_by_slug:%s", strings.ToLower(strings.TrimSpace(t.Slug))),
	)
	return nil
}

// UpdateLegal menyimpan Syarat & Kebijakan Privasi tenant lewat UPDATE terfokus
// (bukan shared Update) agar PUT dari editor profil/nota tak bisa menol-kan
// field lain, dan sebaliknya. Invalidasi cache profil publik agar langsung tayang.
func (r *Repository) UpdateLegal(ctx context.Context, tenantID uuid.UUID, terms, privacy string) error {
	var slug string
	if err := r.db.QueryRowContext(ctx, `
		UPDATE tenants SET terms_content = $2, privacy_content = $3
		WHERE id = $1
		RETURNING slug`, tenantID, terms, privacy).Scan(&slug); err != nil {
		return err
	}
	if r.rdb != nil {
		slug = strings.ToLower(strings.TrimSpace(slug))
		// Admin membaca profil lewat cache per-ID (GetByID) - wajib ikut
		// dibuang, kalau tidak isian lama yang tampil lagi seolah tak tersimpan.
		_ = r.rdb.Del(ctx,
			r.getProfileByIDCacheKey(tenantID.String()),
			r.getProfileCacheKey(slug),
			r.getPublicProfileCacheKey(slug),
			r.getLandingCacheKey(slug),
		).Err()
	}
	return nil
}

// UpdateGooglePlace menyimpan/memutus sambungan profil Google Bisnis
// (endpoint khusus - jangan lewat Update profil yg menimpa kolom lain).
// loc != nil → pin (lat,lng) ikut dipindah ke lokasi Google; alamat tenant
// hanya diisi bila masih kosong (tak menimpa alamat yang ditulis tenant).
func (r *Repository) UpdateGooglePlace(ctx context.Context, tenantID uuid.UUID, placeID, name, address string, loc *[2]float64) error {
	var slug string
	var lat, lng *float64
	if loc != nil {
		lat, lng = &loc[0], &loc[1]
	}
	if err := r.db.QueryRowContext(ctx, `
		UPDATE tenants SET google_place_id = $2, google_place_name = $3, google_place_address = $4,
			latitude  = COALESCE($5, latitude),
			longitude = COALESCE($6, longitude),
			address   = CASE WHEN $5::float8 IS NOT NULL AND BTRIM(COALESCE(address, '')) = '' THEN $4 ELSE address END
		WHERE id = $1
		RETURNING slug`, tenantID, placeID, name, address, lat, lng).Scan(&slug); err != nil {
		return err
	}
	if r.rdb != nil {
		slug = strings.ToLower(strings.TrimSpace(slug))
		_ = r.rdb.Del(ctx,
			r.getLandingCacheKey(slug),
			r.getProfileCacheKey(slug),
			r.getPublicProfileCacheKey(slug),
			r.getProfileByIDCacheKey(tenantID.String()),
			r.getPublicTenantsCacheKey(),
			r.getPublicDiscoverFeedCacheKey(),
		).Err()
	}
	return nil
}

// GetWeeklyHours mengembalikan 7 baris jadwal mingguan (0=Minggu..6=Sabtu).
// Bila tenant belum punya baris (data lama), diturunkan dari kolom tenants.
func (r *Repository) GetWeeklyHours(ctx context.Context, tenantID uuid.UUID) ([]WeeklyHour, error) {
	var rows []WeeklyHour
	if err := r.db.SelectContext(ctx, &rows, `
		SELECT weekday, is_closed, is_24h,
			COALESCE(to_char(open_time, 'HH24:MI'), '') AS open_time,
			COALESCE(to_char(close_time, 'HH24:MI'), '') AS close_time
		FROM tenant_weekly_hours
		WHERE tenant_id = $1
		ORDER BY weekday`, tenantID); err != nil {
		return nil, err
	}
	if len(rows) == 7 {
		return rows, nil
	}
	// Fallback: isi dari kolom lama tenants untuk hari yang belum ada.
	var base struct {
		OpenTime  string `db:"open_time"`
		CloseTime string `db:"close_time"`
		Is24h     bool   `db:"is_24h"`
	}
	_ = r.db.GetContext(ctx, &base, `
		SELECT COALESCE(NULLIF(BTRIM(open_time), ''), '09:00') AS open_time,
			COALESCE(NULLIF(BTRIM(close_time), ''), '22:00') AS close_time,
			COALESCE(is_24h, FALSE) AS is_24h
		FROM tenants WHERE id = $1 LIMIT 1`, tenantID)
	byDay := make(map[int]WeeklyHour, len(rows))
	for _, w := range rows {
		byDay[w.Weekday] = w
	}
	out := make([]WeeklyHour, 0, 7)
	for d := 0; d < 7; d++ {
		if w, ok := byDay[d]; ok {
			out = append(out, w)
			continue
		}
		out = append(out, WeeklyHour{
			Weekday: d, IsClosed: false, Is24h: base.Is24h,
			OpenTime: base.OpenTime, CloseTime: base.CloseTime,
		})
	}
	return out, nil
}

// ReplaceWeeklyHours meng-upsert jadwal mingguan dalam satu transaksi.
func (r *Repository) ReplaceWeeklyHours(ctx context.Context, tenantID uuid.UUID, hours []WeeklyHour) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	for _, h := range hours {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO tenant_weekly_hours (tenant_id, weekday, is_closed, is_24h, open_time, close_time, updated_at)
			VALUES ($1, $2, $3, $4, NULLIF($5, '')::time, NULLIF($6, '')::time, NOW())
			ON CONFLICT (tenant_id, weekday) DO UPDATE SET
				is_closed = EXCLUDED.is_closed,
				is_24h = EXCLUDED.is_24h,
				open_time = EXCLUDED.open_time,
				close_time = EXCLUDED.close_time,
				updated_at = NOW()`,
			tenantID, h.Weekday, h.IsClosed, h.Is24h, h.OpenTime, h.CloseTime); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// WeeklyHoursEnabled = true bila tenant punya baris jadwal per-hari (mode
// per-hari aktif). Tanpa baris → tenant memakai jam tetap global.
func (r *Repository) WeeklyHoursEnabled(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	var exists bool
	err := r.db.GetContext(ctx, &exists,
		`SELECT EXISTS(SELECT 1 FROM tenant_weekly_hours WHERE tenant_id = $1)`, tenantID)
	return exists, err
}

// DeleteWeeklyHours menghapus seluruh jadwal per-hari → kembali ke jam global.
func (r *Repository) DeleteWeeklyHours(ctx context.Context, tenantID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx,
		`DELETE FROM tenant_weekly_hours WHERE tenant_id = $1`, tenantID)
	return err
}

// ListDateOverrides mengembalikan pengecualian tanggal mulai hari ini (lokal server DB).
func (r *Repository) ListDateOverrides(ctx context.Context, tenantID uuid.UUID) ([]DateOverride, error) {
	var rows []DateOverride
	err := r.db.SelectContext(ctx, &rows, `
		SELECT to_char(on_date, 'YYYY-MM-DD') AS on_date, is_closed, is_24h,
			COALESCE(to_char(open_time, 'HH24:MI'), '') AS open_time,
			COALESCE(to_char(close_time, 'HH24:MI'), '') AS close_time,
			COALESCE(note, '') AS note
		FROM tenant_date_overrides
		WHERE tenant_id = $1 AND on_date >= CURRENT_DATE
		ORDER BY on_date`, tenantID)
	return rows, err
}

// UpsertDateOverride menyimpan/menimpa satu pengecualian tanggal.
func (r *Repository) UpsertDateOverride(ctx context.Context, tenantID uuid.UUID, o DateOverride) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO tenant_date_overrides (tenant_id, on_date, is_closed, is_24h, open_time, close_time, note, updated_at)
		VALUES ($1, $2::date, $3, $4, NULLIF($5, '')::time, NULLIF($6, '')::time, $7, NOW())
		ON CONFLICT (tenant_id, on_date) DO UPDATE SET
			is_closed = EXCLUDED.is_closed,
			is_24h = EXCLUDED.is_24h,
			open_time = EXCLUDED.open_time,
			close_time = EXCLUDED.close_time,
			note = EXCLUDED.note,
			updated_at = NOW()`,
		tenantID, o.OnDate, o.IsClosed, o.Is24h, o.OpenTime, o.CloseTime, o.Note)
	return err
}

// DeleteDateOverride menghapus satu pengecualian tanggal.
func (r *Repository) DeleteDateOverride(ctx context.Context, tenantID uuid.UUID, onDate string) error {
	_, err := r.db.ExecContext(ctx, `
		DELETE FROM tenant_date_overrides WHERE tenant_id = $1 AND on_date = $2::date`,
		tenantID, onDate)
	return err
}

func (r *Repository) seedDefaultStaffRolesTx(ctx context.Context, tx *sqlx.Tx, tenantID uuid.UUID) error {
	defaults := defaultStaffRoles()
	for _, role := range defaults {
		role.TenantID = tenantID
		role.ID = uuid.New()
		_, err := tx.NamedExecContext(ctx, `
			INSERT INTO staff_roles (id, tenant_id, name, description, permission_keys, is_default, created_at, updated_at)
			VALUES (:id, :tenant_id, :name, :description, :permission_keys, :is_default, NOW(), NOW())`, role)
		if err != nil {
			return err
		}
	}
	return nil
}

func (r *Repository) Update(ctx context.Context, t Tenant) error {
	// 1. Database Update
	query := `
        UPDATE tenants SET 
            -- Nama & kategori tak boleh tertimpa kosong, klien yg mengirim
            -- profil parsial / state basi (mis. token masih ter-scope ke
            -- workspace lama) pernah mengosongkan nama tenant aktif.
            name=COALESCE(NULLIF(BTRIM(:name), ''), name), slogan=:slogan, tagline=:tagline, about_us=:about_us, 
            features=:features, address=:address, open_time=:open_time,
            close_time=:close_time, is_24h=:is_24h, timezone=:timezone,
            province=:province, city=:city, district=:district, business_age=:business_age, logo_url=:logo_url, banner_url=:banner_url,
            gallery=:gallery, business_category=COALESCE(NULLIF(BTRIM(:business_category), ''), business_category), primary_color=:primary_color, 
            landing_page_config=:landing_page_config, landing_theme_config=:landing_theme_config, booking_form_config=:booking_form_config,
            whatsapp_number=:whatsapp_number, phone=:phone, business_email=:business_email,
            location_note=:location_note, instagram_url=:instagram_url,
            tiktok_url=:tiktok_url,
            -- socials harus array. Klien lama tak mengirimnya (jadi objek kosong),
            -- maka isi lama dipertahankan, jangan terhapus atau berubah jadi objek.
            socials=CASE
                WHEN jsonb_typeof(CAST(:socials AS jsonb)) = 'array' THEN CAST(:socials AS jsonb)
                WHEN jsonb_typeof(socials) = 'array' THEN socials
                ELSE '[]'
            END,
            map_iframe_url=:map_iframe_url,
            latitude=:latitude, longitude=:longitude,
            meta_title=:meta_title, meta_description=:meta_description,
            discovery_headline=:discovery_headline, discovery_subheadline=:discovery_subheadline,
            discovery_tags=:discovery_tags, discovery_badges=:discovery_badges,
            promo_label=:promo_label, featured_image_url=:featured_image_url, highlight_copy=:highlight_copy,
            discovery_featured=:discovery_featured, discovery_promoted=:discovery_promoted,
            discovery_priority=:discovery_priority,
            promo_starts_at=:promo_starts_at, promo_ends_at=:promo_ends_at,
            receipt_title=:receipt_title, receipt_subtitle=:receipt_subtitle, receipt_footer=:receipt_footer,
            receipt_whatsapp_text=:receipt_whatsapp_text, receipt_template=:receipt_template,
            receipt_show_addons=:receipt_show_addons,
            self_order_enabled=:self_order_enabled,
            receipt_show_title=:receipt_show_title, receipt_show_subtitle=:receipt_show_subtitle,
            receipt_show_address=:receipt_show_address, receipt_show_footer=:receipt_show_footer,
            receipt_show_tenant_name=:receipt_show_tenant_name,
            receipt_hide_wordmark=:receipt_hide_wordmark,
            receipt_channel=:receipt_channel,
            receipt_logo_url=:receipt_logo_url, receipt_address=:receipt_address,
            receipt_paper_size=:receipt_paper_size, receipt_header_align=:receipt_header_align,
            receipt_footer_align=:receipt_footer_align,
            printer_enabled=:printer_enabled, printer_name=:printer_name, printer_mode=:printer_mode,
			printer_endpoint=:printer_endpoint, printer_auto_print=:printer_auto_print, printer_status=:printer_status,
            referral_code=:referral_code, referred_by_tenant_id=:referred_by_tenant_id,
            payout_bank_name=:payout_bank_name, payout_account_name=:payout_account_name,
            payout_account_number=:payout_account_number, payout_whatsapp=:payout_whatsapp
        WHERE id=:id`

	_, err := r.db.NamedExecContext(ctx, query, t)
	if err != nil {
		return err
	}

	// 2. SMART INVALIDATION (Total Purge)
	// Kita kumpulin semua key yang mungkin mengandung data tenant ini
	keysToDel := []string{
		r.getLandingCacheKey(t.Slug),            // Cache Landing Page
		r.getProfileCacheKey(t.Slug),            // Cache Profile by Slug
		r.getPublicProfileCacheKey(t.Slug),      // Cache Public Profile by Slug
		r.getProfileByIDCacheKey(t.ID.String()), // Cache Profile by ID
		r.getPublicTenantsCacheKey(),
		r.getPublicDiscoverFeedCacheKey(),
		fmt.Sprintf("tenant_id_by_slug:%s", strings.ToLower(strings.TrimSpace(t.Slug))),
	}

	// 3. CRITICAL: Kita juga harus hapus cache USER!
	// Karena di GetUserByID kita simpan LogoURL, kalau logo diupdate,
	// cache user harus dibuang biar sidebar admin berubah.
	// Kita cari semua admin/owner dari tenant ini.
	var userIDs []string
	err = r.db.SelectContext(ctx, &userIDs, `SELECT id::text FROM users WHERE tenant_id = $1`, t.ID)
	if err == nil {
		for _, uID := range userIDs {
			keysToDel = append(keysToDel, r.getUserCacheKey(uID))
		}
	}

	// 4. Eksekusi Delete di Redis
	if len(keysToDel) > 0 {
		errDel := r.rdb.Del(ctx, keysToDel...).Err()
		if errDel != nil {
			fmt.Printf("⚠️  [REDIS] CACHE PURGE FAILED: %v\n", errDel)
		} else {
			fmt.Printf("🧹 [REDIS] CACHE PURGED for Tenant: %s (Slug: %s)\n", t.ID.String(), t.Slug)
			for _, k := range keysToDel {
				fmt.Printf("   -> Deleted: %s\n", k)
			}
		}
	}

	r.invalidateReservationCacheForTenant(ctx, t.ID)

	return nil
}

func (r *Repository) ListPaymentMethods(ctx context.Context, tenantID uuid.UUID) ([]TenantPaymentMethod, error) {
	var items []TenantPaymentMethod
	err := r.db.SelectContext(ctx, &items, `
		SELECT id, tenant_id, code, display_name, category, verification_type, channel, provider, instructions, is_active, sort_order, metadata, created_at, updated_at
		FROM tenant_payment_methods
		WHERE tenant_id = $1
		ORDER BY sort_order ASC, created_at ASC`,
		tenantID,
	)
	return items, err
}

// PaymentSetupSignals mengumpulkan sinyal untuk nudge setup pembayaran online:
// apakah tenant sudah punya gateway BYO yang siap pakai, apakah tenant memang
// berniat menagih di muka (payment_mode partial/full - default atau override),
// dan kapan terakhir owner menunda pengingatnya.
type PaymentSetupSignals struct {
	GatewayUsable  bool       `db:"gateway_usable"`
	IntendsUpfront bool       `db:"intends_upfront"`
	SnoozedAt      *time.Time `db:"snoozed_at"`
}

func (r *Repository) PaymentSetupSignals(ctx context.Context, tenantID uuid.UUID) (PaymentSetupSignals, error) {
	var out PaymentSetupSignals
	err := r.db.GetContext(ctx, &out, `
		SELECT
			EXISTS(
				SELECT 1 FROM tenant_payment_gateways g
				WHERE g.tenant_id = $1
				  AND g.status = 'verified'
				  AND g.server_key_enc IS NOT NULL
			) AS gateway_usable,
			(
				COALESCE(
					(SELECT ds.payment_mode FROM tenant_deposit_settings ds WHERE ds.tenant_id = $1),
					'none'
				) IN ('partial', 'full')
				OR EXISTS(
					SELECT 1 FROM tenant_resource_deposit_overrides o
					WHERE o.tenant_id = $1
					  AND o.override_dp
					  AND o.payment_mode IN ('partial', 'full')
				)
			) AS intends_upfront,
			t.payment_setup_snoozed_at AS snoozed_at
		FROM tenants t
		WHERE t.id = $1`,
		tenantID,
	)
	return out, err
}

// SnoozePaymentSetup mencatat waktu owner menunda nudge setup pembayaran.
func (r *Repository) SnoozePaymentSetup(ctx context.Context, tenantID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE tenants SET payment_setup_snoozed_at = NOW() WHERE id = $1`, tenantID)
	return err
}

func (r *Repository) ReplacePaymentMethods(ctx context.Context, tenantID uuid.UUID, items []TenantPaymentMethod) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx, `DELETE FROM tenant_payment_methods WHERE tenant_id = $1`, tenantID); err != nil {
		return err
	}

	for _, item := range items {
		if _, err := tx.NamedExecContext(ctx, `
			INSERT INTO tenant_payment_methods (
				id, tenant_id, code, display_name, category, verification_type, channel, provider, instructions, is_active, sort_order, metadata, created_at, updated_at
			) VALUES (
				:id, :tenant_id, :code, :display_name, :category, :verification_type, :channel, :provider, :instructions, :is_active, :sort_order, :metadata, :created_at, :updated_at
			)`, item); err != nil {
			return err
		}
	}

	if err := tx.Commit(); err != nil {
		return err
	}

	// Bust cache metode pembayaran (reservation:payment-methods:<tenant>, TTL 5m)
	// agar perubahan/penghapusan metode langsung terlihat customer - tanpa ini
	// metode yang sudah dihapus (mis. QRIS EDC) masih muncul di sheet bayar.
	r.invalidateReservationCacheForTenant(ctx, tenantID)
	return nil
}

func (r *Repository) GetByReferralCode(ctx context.Context, code string) (*Tenant, error) {
	var t Tenant
	err := r.db.GetContext(ctx, &t, `SELECT * FROM tenants WHERE LOWER(TRIM(referral_code)) = $1 LIMIT 1`, strings.ToLower(strings.TrimSpace(code)))
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &t, nil
}

func (r *Repository) GetReferralChildren(ctx context.Context, tenantID uuid.UUID) ([]ReferralListItem, error) {
	var items []ReferralListItem
	err := r.db.SelectContext(ctx, &items, `
		SELECT
			t.id AS tenant_id,
			t.name AS tenant_name,
			t.slug AS tenant_slug,
			t.subscription_status AS status,
			CASE
				WHEN t.subscription_status = 'trial' THEN t.subscription_current_period_end
				ELSE NULL
			END AS trial_ends_at,
			CASE
				WHEN t.subscription_status = 'active' THEN t.subscription_current_period_start
				ELSE NULL
			END AS subscribed_at,
			CASE
				WHEN rr.status = 'pending' AND EXISTS (
					SELECT 1
					FROM referral_withdrawal_requests rwr
					WHERE rwr.tenant_id = $1
						AND rwr.status IN ('approved', 'paid')
				) THEN 'withdrawn'
				ELSE COALESCE(rr.status, '')
			END AS reward_status,
			COALESCE(rr.reward_amount, 0) AS reward_amount
		FROM tenants t
		LEFT JOIN referral_rewards rr ON rr.referred_tenant_id = t.id
		WHERE t.referred_by_tenant_id = $1
		ORDER BY t.created_at DESC`, tenantID)
	return items, err
}

func (r *Repository) ReferralSummary(ctx context.Context, tenantID uuid.UUID) (map[string]any, error) {
	var out map[string]any = map[string]any{}
	var referrals int
	var active int
	var pending int
	var available int64
	var pendingWithdrawal int64
	err := r.db.GetContext(ctx, &referrals, `SELECT COUNT(*) FROM tenants WHERE referred_by_tenant_id = $1`, tenantID)
	if err != nil {
		return nil, err
	}
	_ = r.db.GetContext(ctx, &active, `SELECT COUNT(*) FROM tenants t WHERE t.referred_by_tenant_id = $1 AND t.subscription_status = 'active'`, tenantID)
	_ = r.db.GetContext(ctx, &pending, `SELECT COUNT(*) FROM tenants t WHERE t.referred_by_tenant_id = $1 AND t.subscription_status = 'trial'`, tenantID)
	_ = r.db.GetContext(ctx, &available, `SELECT COALESCE(SUM(reward_amount),0) FROM referral_rewards WHERE referrer_tenant_id = $1 AND status = 'available'`, tenantID)
	_ = r.db.GetContext(ctx, &pendingWithdrawal, `SELECT COALESCE(SUM(amount),0) FROM referral_withdrawal_requests WHERE tenant_id = $1 AND status = 'pending'`, tenantID)
	out["total_referred"] = referrals
	out["active_referred"] = active
	out["trial_referred"] = pending
	out["available_balance"] = available
	out["pending_withdrawal"] = pendingWithdrawal
	return out, nil
}

func (r *Repository) UpdateReferralCode(ctx context.Context, tenantID uuid.UUID, code string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE tenants
		SET referral_code = $2, updated_at = NOW()
		WHERE id = $1
	`, tenantID, code)
	if err == nil && r.rdb != nil {
		_ = r.rdb.Del(ctx, r.getProfileByIDCacheKey(tenantID.String())).Err()
	}
	return err
}

func (r *Repository) CreateReferralReward(ctx context.Context, reward ReferralReward) error {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO referral_rewards (
			id, referrer_tenant_id, referred_tenant_id, source_order_id, reward_amount, status, available_at, metadata, created_at, updated_at
		) VALUES (
			:id, :referrer_tenant_id, :referred_tenant_id, :source_order_id, :reward_amount, :status, :available_at, :metadata, :created_at, :updated_at
	)`, reward)
	return err
}

func (r *Repository) RequestReferralWithdrawal(ctx context.Context, req ReferralWithdrawalRequest) error {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO referral_withdrawal_requests (
			id, tenant_id, amount, status, requested_by_user_id, note, metadata, created_at, updated_at
		) VALUES (
			:id, :tenant_id, :amount, :status, :requested_by_user_id, :note, :metadata, :created_at, :updated_at
		)`, req)
	if err != nil {
		return err
	}
	_, err = r.db.ExecContext(ctx, `
		UPDATE referral_rewards
		SET status = 'pending', updated_at = NOW()
		WHERE referrer_tenant_id = $1 AND status = 'available'`,
		req.TenantID,
	)
	return err
}

func (r *Repository) ListReferralWithdrawals(ctx context.Context, tenantID uuid.UUID) ([]ReferralWithdrawalRequest, error) {
	var items []ReferralWithdrawalRequest
	err := r.db.SelectContext(ctx, &items, `
		SELECT *
		FROM referral_withdrawal_requests
		WHERE tenant_id = $1
		ORDER BY created_at DESC`,
		tenantID,
	)
	return items, err
}

func (r *Repository) GetByID(ctx context.Context, id uuid.UUID) (*Tenant, error) {
	cacheKey := r.getProfileByIDCacheKey(id.String())

	// 1. Try Redis
	val, err := r.rdb.Get(ctx, cacheKey).Result()
	if err == nil {
		var t Tenant
		if err := json.Unmarshal([]byte(val), &t); err == nil {
			return &t, nil
		}
	}

	// 2. DB
	var t Tenant
	err = r.db.GetContext(ctx, &t, `SELECT * FROM tenants WHERE id = $1`, id)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	// 3. Update Cache
	jsonData, _ := json.Marshal(t)
	r.rdb.Set(ctx, cacheKey, jsonData, 24*time.Hour)

	return &t, nil
}

// GetTenantFnbMode mengambil mode F&B (integrated/standalone/off) dari
// booking_form_config JSONB tenant. Kosong berarti belum di-set.
func (r *Repository) GetTenantFnbMode(ctx context.Context, tenantID uuid.UUID) (string, error) {
	var mode string
	err := r.db.GetContext(ctx, &mode,
		`SELECT COALESCE(booking_form_config->>'fnb_mode', '') FROM tenants WHERE id = $1`,
		tenantID)
	return mode, err
}

// TenantAppMode adalah konfigurasi "Mode Aplikasi" mentah dari
// booking_form_config JSONB tenant. FnbMode disertakan untuk fallback klien lama.
type TenantAppMode struct {
	AppMode           string `db:"app_mode"`
	PosStandalone     bool   `db:"pos_standalone"`
	PosOnSession      bool   `db:"pos_on_session"`
	PosAddonOnSession bool   `db:"pos_addon_on_session"`
	FnbMode           string `db:"fnb_mode"`
}

// GetTenantAppMode membaca app_mode + pos_standalone/pos_on_session (+ fnb_mode
// legacy) dari booking_form_config. Boolean default true bila field belum ada.
func (r *Repository) GetTenantAppMode(ctx context.Context, tenantID uuid.UUID) (TenantAppMode, error) {
	var cfg TenantAppMode
	err := r.db.GetContext(ctx, &cfg,
		`SELECT
		    COALESCE(booking_form_config->>'app_mode', '')                          AS app_mode,
		    COALESCE((booking_form_config->>'pos_standalone')::boolean, true)       AS pos_standalone,
		    COALESCE((booking_form_config->>'pos_on_session')::boolean, true)       AS pos_on_session,
		    COALESCE((booking_form_config->>'pos_addon_on_session')::boolean, true) AS pos_addon_on_session,
		    COALESCE(booking_form_config->>'fnb_mode', '')                          AS fnb_mode
		 FROM tenants WHERE id = $1`,
		tenantID)
	return cfg, err
}

func (r *Repository) GetAdminBootstrap(ctx context.Context, userID, tenantID uuid.UUID) (*AdminBootstrapResponse, error) {
	type row struct {
		UserID               uuid.UUID      `db:"user_id"`
		UserName             string         `db:"user_name"`
		UserEmail            string         `db:"user_email"`
		UserRole             string         `db:"user_role"`
		UserGoogleSubject    *string        `db:"user_google_subject"`
		UserEmailVerifiedAt  *time.Time     `db:"user_email_verified_at"`
		UserPasswordSetupReq bool           `db:"user_password_setup_required"`
		PermissionKeys       pq.StringArray `db:"permission_keys"`
		TenantID             uuid.UUID      `db:"tenant_id"`
		TenantName           string         `db:"tenant_name"`
		TenantSlug           string         `db:"tenant_slug"`
		TenantLogoURL        string         `db:"tenant_logo_url"`
		BusinessCategory     string         `db:"business_category"`
		SelfOrderEnabled     *bool          `db:"self_order_enabled"`
		TenantPlan           string         `db:"tenant_plan"`
		TenantStatus         string         `db:"tenant_status"`
		TenantPeriodEnd      *time.Time     `db:"tenant_period_end"`
		TenantLifetimeDeal   bool           `db:"tenant_lifetime_deal"`
		TenantTimezone       string         `db:"tenant_timezone"`
	}

	var item row
	err := r.db.GetContext(ctx, &item, `
		SELECT
			u.id AS user_id,
			u.name AS user_name,
			u.email AS user_email,
			u.role AS user_role,
			u.google_subject AS user_google_subject,
			u.email_verified_at AS user_email_verified_at,
			COALESCE(u.password_setup_required, FALSE) AS user_password_setup_required,
			COALESCE(sr.permission_keys, ARRAY[]::varchar[]) AS permission_keys,
			t.id AS tenant_id,
			t.name AS tenant_name,
			t.slug AS tenant_slug,
			COALESCE(t.logo_url, '') AS tenant_logo_url,
			t.business_category,
			t.self_order_enabled,
			t.plan AS tenant_plan,
			t.subscription_status AS tenant_status,
			t.subscription_current_period_end AS tenant_period_end,
			COALESCE(t.lifetime_deal, false) AS tenant_lifetime_deal,
			COALESCE(NULLIF(t.timezone, ''), 'Asia/Jakarta') AS tenant_timezone
		FROM users u
		JOIN tenants t ON t.id = u.tenant_id
		LEFT JOIN staff_roles sr ON sr.id = u.role_id
		WHERE u.id = $1 AND u.tenant_id = $2 AND u.deleted_at IS NULL
		LIMIT 1
	`, userID, tenantID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	enableDiscoveryPosts := false
	tableExists, err := r.tableExists(ctx, "platform_settings")
	if err != nil {
		return nil, err
	}
	if tableExists {
		_ = r.db.GetContext(ctx, &enableDiscoveryPosts, `
			SELECT COALESCE((
				SELECT ps.boolean_value
				FROM platform_settings ps
				WHERE ps.namespace = 'discovery_feed'
				  AND ps.key = 'enable_discovery_posts'
				LIMIT 1
			), FALSE)
		`)
	}

	return &AdminBootstrapResponse{
		User: AdminBootstrapUser{
			ID:    item.UserID,
			Name:  item.UserName,
			Email: item.UserEmail,
			Role:  item.UserRole,
			// Expand implikasi (mis. receipts.print → bookings.read/pos.read) supaya
			// gating klien cocok persis dgn enforcement middleware.
			PermissionKeys:        ExpandPermissionKeys([]string(item.PermissionKeys)),
			EmailVerifiedAt:       item.UserEmailVerifiedAt,
			PasswordSetupRequired: item.UserPasswordSetupReq,
			GoogleLinked:          item.UserGoogleSubject != nil && strings.TrimSpace(*item.UserGoogleSubject) != "",
		},
		Tenant: AdminBootstrapTenant{
			ID:               item.TenantID,
			Name:             item.TenantName,
			Slug:             item.TenantSlug,
			LogoURL:          item.TenantLogoURL,
			BusinessCategory: item.BusinessCategory,
			SelfOrderEnabled: item.SelfOrderEnabled,
			OffersSelfOrder:  EffectiveSelfOrder(item.BusinessCategory, item.SelfOrderEnabled),
			Plan:             item.TenantPlan,
			Status:           item.TenantStatus,
			PeriodEnd:        item.TenantPeriodEnd,
			LifetimeDeal:     item.TenantLifetimeDeal,
			Timezone:         item.TenantTimezone,
		},
		Features: AdminBootstrapFeatures{
			EnableDiscoveryPosts: enableDiscoveryPosts,
		},
	}, nil
}

func (r *Repository) GetOwnerAccountSettings(ctx context.Context, userID, tenantID uuid.UUID) (*OwnerAccountSettingsResponse, error) {
	type row struct {
		UserID               uuid.UUID  `db:"user_id"`
		UserName             string     `db:"user_name"`
		UserEmail            string     `db:"user_email"`
		UserRole             string     `db:"user_role"`
		UserPassword         string     `db:"user_password"`
		UserGoogleSubject    *string    `db:"user_google_subject"`
		AccountGoogleSubject *string    `db:"account_google_subject"`
		AccountSetupReq      *bool      `db:"account_password_setup_required"`
		UserEmailVerifiedAt  *time.Time `db:"user_email_verified_at"`
		UserPasswordSetupReq bool       `db:"user_password_setup_required"`
		TenantID             uuid.UUID  `db:"tenant_id"`
		TenantName           string     `db:"tenant_name"`
		TenantSlug           string     `db:"tenant_slug"`
	}

	var item row
	err := r.db.GetContext(ctx, &item, `
		SELECT
			u.id AS user_id,
			u.name AS user_name,
			u.email AS user_email,
			u.role AS user_role,
			u.password AS user_password,
			u.google_subject AS user_google_subject,
			linked_account.google_subject AS account_google_subject,
			linked_account.password_setup_required AS account_password_setup_required,
			u.email_verified_at AS user_email_verified_at,
			COALESCE(u.password_setup_required, FALSE) AS user_password_setup_required,
			t.id AS tenant_id,
			t.name AS tenant_name,
			t.slug AS tenant_slug
		FROM users u
		JOIN tenants t ON t.id = u.tenant_id
		LEFT JOIN LATERAL (
			SELECT a.google_subject, a.password_setup_required
			FROM workspace_memberships wm
			JOIN workspaces w ON w.id = wm.workspace_id
			JOIN accounts a ON a.id = wm.account_id
			WHERE wm.admin_user_id = u.id
			  AND w.tenant_id = u.tenant_id
			  AND wm.status = 'active'
			LIMIT 1
		) linked_account ON TRUE
		WHERE u.id = $1
		  AND u.tenant_id = $2
		  AND u.role = 'owner'
		  AND u.deleted_at IS NULL
		LIMIT 1
	`, userID, tenantID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	userGoogleSubject := ""
	if item.UserGoogleSubject != nil {
		userGoogleSubject = strings.TrimSpace(*item.UserGoogleSubject)
	}
	accountGoogleSubject := ""
	if item.AccountGoogleSubject != nil {
		accountGoogleSubject = strings.TrimSpace(*item.AccountGoogleSubject)
	}
	hasGoogle := userGoogleSubject != "" || accountGoogleSubject != ""

	// Sumber kebenaran "perlu buat password" = akun tertaut (accounts), karena
	// itulah yang dipakai login app. Baris users bisa menyesatkan: owner hasil
	// signup Google punya users.password berisi hash acak & password_setup_required
	// FALSE, sehingga tampak "punya password" padahal ownernya tak pernah tahu
	// password apa pun. Fallback ke flag users bila account belum tertaut.
	setupRequired := item.UserPasswordSetupReq
	if item.AccountSetupReq != nil {
		setupRequired = *item.AccountSetupReq
	}
	hasPassword := !setupRequired && strings.TrimSpace(item.UserPassword) != ""

	return &OwnerAccountSettingsResponse{
		User: OwnerAccountUser{
			ID:              item.UserID,
			Name:            item.UserName,
			Email:           item.UserEmail,
			Role:            item.UserRole,
			EmailVerifiedAt: item.UserEmailVerifiedAt,
		},
		Tenant: OwnerAccountTenant{
			ID:   item.TenantID,
			Name: item.TenantName,
			Slug: item.TenantSlug,
		},
		Auth: OwnerAccountAuthState{
			GoogleLinked:          hasGoogle,
			HasPassword:           hasPassword,
			PasswordSetupRequired: setupRequired,
			EmailVerified:         item.UserEmailVerifiedAt != nil,
			EmailVerifiedAt:       item.UserEmailVerifiedAt,
		},
	}, nil
}

func (r *Repository) UpdateOwnerIdentity(ctx context.Context, userID, tenantID uuid.UUID, name, email string) (*OwnerAccountSettingsResponse, error) {
	name = strings.TrimSpace(name)
	email = strings.TrimSpace(strings.ToLower(email))

	_, err := r.db.ExecContext(ctx, `
		UPDATE users
		SET
			name = $3,
			email = $4::text,
			email_verified_at = CASE
				WHEN LOWER(TRIM(email)) = LOWER(TRIM($4::text)) THEN email_verified_at
				ELSE NULL
			END
		WHERE id = $1 AND tenant_id = $2 AND role = 'owner' AND deleted_at IS NULL
	`, userID, tenantID, name, email)
	if err != nil {
		return nil, err
	}
	r.invalidateUserCache(ctx, userID)
	return r.GetOwnerAccountSettings(ctx, userID, tenantID)
}

func (r *Repository) SyncLinkedAccountIdentity(ctx context.Context, userID, tenantID uuid.UUID, name, email string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE accounts a
		SET
			name = CASE WHEN NULLIF(BTRIM($3), '') IS NOT NULL THEN BTRIM($3) ELSE a.name END,
			email = CASE WHEN NULLIF(BTRIM($4), '') IS NOT NULL THEN LOWER(BTRIM($4)) ELSE a.email END,
			email_verified_at = CASE
				WHEN LOWER(TRIM(a.email)) = LOWER(TRIM($4::text)) THEN a.email_verified_at
				ELSE NULL
			END,
			updated_at = NOW()
		FROM workspace_memberships wm
		JOIN workspaces w ON w.id = wm.workspace_id
		WHERE wm.account_id = a.id
		  AND wm.admin_user_id = $1
		  AND w.tenant_id = $2
		  AND wm.status = 'active'
	`, userID, tenantID, name, email)
	return err
}

func (r *Repository) SetOwnerPassword(ctx context.Context, userID, tenantID uuid.UUID, passwordHash string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users
		SET password = $3,
		    password_setup_required = FALSE
		WHERE id = $1 AND tenant_id = $2 AND role = 'owner' AND deleted_at IS NULL
	`, userID, tenantID, passwordHash)
	if err != nil {
		return err
	}
	r.invalidateUserCache(ctx, userID)
	return nil
}

func (r *Repository) SyncLinkedAccountPassword(ctx context.Context, userID, tenantID uuid.UUID, passwordHash string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE accounts a
		SET
			password_hash = $3,
			password_setup_required = FALSE,
			updated_at = NOW()
		FROM workspace_memberships wm
		JOIN workspaces w ON w.id = wm.workspace_id
		WHERE wm.account_id = a.id
		  AND wm.admin_user_id = $1
		  AND w.tenant_id = $2
		  AND wm.status = 'active'
	`, userID, tenantID, passwordHash)
	return err
}

func (r *Repository) LinkOwnerGoogle(ctx context.Context, userID, tenantID uuid.UUID, subject, email string, emailVerified bool) (*OwnerAccountSettingsResponse, error) {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users
		SET
			google_subject = $3,
			email = CASE WHEN NULLIF(BTRIM($4), '') IS NOT NULL THEN LOWER(TRIM($4)) ELSE email END,
			email_verified_at = CASE
				WHEN $5::boolean = TRUE AND NULLIF(BTRIM($4), '') IS NOT NULL THEN COALESCE(email_verified_at, NOW())
				ELSE email_verified_at
			END
		WHERE id = $1 AND tenant_id = $2 AND role = 'owner' AND deleted_at IS NULL
	`, userID, tenantID, strings.TrimSpace(subject), strings.TrimSpace(email), emailVerified)
	if err != nil {
		return nil, err
	}
	r.invalidateUserCache(ctx, userID)
	return r.GetOwnerAccountSettings(ctx, userID, tenantID)
}

func (r *Repository) SyncLinkedAccountGoogle(ctx context.Context, userID, tenantID uuid.UUID, subject, email string, emailVerified bool) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE accounts a
		SET
			google_subject = $3,
			email = CASE WHEN NULLIF(BTRIM($4), '') IS NOT NULL THEN LOWER(TRIM($4)) ELSE a.email END,
			email_verified_at = CASE
				WHEN $5::boolean = TRUE AND NULLIF(BTRIM($4), '') IS NOT NULL THEN COALESCE(a.email_verified_at, NOW())
				ELSE a.email_verified_at
			END,
			updated_at = NOW()
		FROM workspace_memberships wm
		JOIN workspaces w ON w.id = wm.workspace_id
		WHERE wm.account_id = a.id
		  AND wm.admin_user_id = $1
		  AND w.tenant_id = $2
		  AND wm.status = 'active'
	`, userID, tenantID, strings.TrimSpace(subject), strings.TrimSpace(email), emailVerified)
	return err
}

func (r *Repository) MarkOwnerEmailVerified(ctx context.Context, userID, tenantID uuid.UUID, email string) (*OwnerAccountSettingsResponse, error) {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users
		SET email_verified_at = NOW()
		WHERE id = $1
		  AND tenant_id = $2
		  AND role = 'owner'
		  AND deleted_at IS NULL
		  AND LOWER(TRIM(email)) = LOWER(TRIM($3))
	`, userID, tenantID, strings.TrimSpace(email))
	if err != nil {
		return nil, err
	}
	r.invalidateUserCache(ctx, userID)
	return r.GetOwnerAccountSettings(ctx, userID, tenantID)
}

func (r *Repository) CountStaffByTenant(ctx context.Context, tenantID uuid.UUID) (int, error) {
	var total int
	err := r.db.GetContext(ctx, &total, `
		SELECT COUNT(*)
		FROM users
		WHERE tenant_id = $1 AND role = 'staff' AND deleted_at IS NULL
	`, tenantID)
	return total, err
}

func (r *Repository) SoftDeleteOwner(ctx context.Context, userID, tenantID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users
		SET deleted_at = NOW()
		WHERE id = $1 AND tenant_id = $2 AND role = 'owner' AND deleted_at IS NULL
	`, userID, tenantID)
	if err != nil {
		return err
	}
	r.invalidateUserCache(ctx, userID)
	return nil
}

func (r *Repository) tableExists(ctx context.Context, tableName string) (bool, error) {
	var exists bool
	err := r.db.GetContext(ctx, &exists, `
		SELECT EXISTS (
			SELECT 1
			FROM information_schema.tables
			WHERE table_schema = 'public' AND table_name = $1
		)
	`, tableName)
	return exists, err
}

func (r *Repository) GetTenantIdentity(ctx context.Context, tenantID uuid.UUID) (*TenantIdentity, error) {
	var item TenantIdentity
	err := r.db.GetContext(ctx, &item, `
		SELECT
			id, name, slug, business_category, business_type,
			tagline, slogan, about_us, logo_url, banner_url,
			whatsapp_number, address, instagram_url, tiktok_url,
			open_time, close_time, is_24h, timezone
		FROM tenants
		WHERE id = $1
		LIMIT 1
	`, tenantID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func (r *Repository) GetTenantDiscoveryProfile(ctx context.Context, tenantID uuid.UUID) (*TenantDiscoveryProfileSettings, error) {
	var item TenantDiscoveryProfileSettings
	err := r.db.GetContext(ctx, &item, `
		SELECT
			discovery_headline,
			discovery_subheadline,
			discovery_tags,
			discovery_badges,
			promo_label,
			featured_image_url,
			highlight_copy,
			discovery_featured,
			discovery_promoted,
			discovery_priority,
			promo_starts_at,
			promo_ends_at
		FROM tenants
		WHERE id = $1
		LIMIT 1
	`, tenantID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func (r *Repository) GetReferralPayoutSettings(ctx context.Context, tenantID uuid.UUID) (*TenantReferralPayoutSettings, error) {
	var item TenantReferralPayoutSettings
	err := r.db.GetContext(ctx, &item, `
		SELECT
			referral_code,
			payout_bank_name,
			payout_account_name,
			payout_account_number,
			payout_whatsapp
		FROM tenants
		WHERE id = $1
		LIMIT 1
	`, tenantID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &item, nil
}

type tenantOnboardingSnapshot struct {
	HasBusinessIdentity bool `db:"has_business_identity"`
	HasBusinessContact  bool `db:"has_business_contact"`
	HasVisualIdentity   bool `db:"has_visual_identity"`
	// HasLocation: alamat terisi + koordinat peta (latitude & longitude) sudah
	// dipilih via map picker. Jam operasional tak dihitung di sini karena selalu
	// punya default (09:00/22:00), jadi tak pernah kosong.
	HasLocation bool `db:"has_location"`
	// HasCategory: kategori bisnis sudah dipilih (bukan kosong). Sejak default
	// 'gaming_hub' saat create dihentikan, kosong = owner belum memilih.
	HasCategory        bool `db:"has_category"`
	ResourcesCount     int  `db:"resources_count"`
	PricePackagesCount int  `db:"price_packages_count"`
	FnbItemsCount      int  `db:"fnb_items_count"`
	PaymentReady       bool `db:"payment_ready"`
	IsPublished        bool `db:"is_published"`
	// GuidedSetupDone: owner sudah menyelesaikan/menutup Guided Setup Flow
	// (walkthrough terpandu). Server-side agar konsisten lintas device.
	GuidedSetupDone bool `db:"guided_setup_done"`
	// TourDone: owner sudah menyelesaikan/menutup First-run Product Tour (Lapis B).
	TourDone bool `db:"tour_done"`
}

// SetGuidedSetupDone menandai (atau membatalkan) penyelesaian Guided Setup Flow.
// done=true → set timestamp sekarang; done=false → NULL (bisa dipakai untuk
// menampilkan ulang alur terpandu). Tidak menyentuh cache publik.
func (r *Repository) SetGuidedSetupDone(ctx context.Context, tenantID uuid.UUID, done bool) error {
	var q string
	if done {
		q = `UPDATE tenants SET onboarding_guided_completed_at = NOW(), updated_at = NOW() WHERE id = $1`
	} else {
		q = `UPDATE tenants SET onboarding_guided_completed_at = NULL, updated_at = NOW() WHERE id = $1`
	}
	_, err := r.db.ExecContext(ctx, q, tenantID)
	return err
}

// SetTourDone menandai (done=true) / membatalkan (done=false) First-run Product
// Tour. Tidak menyentuh cache publik.
func (r *Repository) SetTourDone(ctx context.Context, tenantID uuid.UUID, done bool) error {
	var q string
	if done {
		q = `UPDATE tenants SET onboarding_tour_completed_at = NOW(), updated_at = NOW() WHERE id = $1`
	} else {
		q = `UPDATE tenants SET onboarding_tour_completed_at = NULL, updated_at = NOW() WHERE id = $1`
	}
	_, err := r.db.ExecContext(ctx, q, tenantID)
	return err
}

// SetTenantPublished mengubah status terbit tenant lalu membust cache publik
// (direktori, discover feed, profil/landing per-slug) agar perubahan
// visibilitas langsung terasa - bukan tertunda cache 30 menit.
func (r *Repository) SetTenantPublished(ctx context.Context, tenantID uuid.UUID, published bool) error {
	var slug string
	if err := r.db.GetContext(ctx, &slug,
		`UPDATE tenants SET is_published = $2, updated_at = NOW() WHERE id = $1 RETURNING slug`,
		tenantID, published,
	); err != nil {
		return err
	}
	slugKey := strings.ToLower(strings.TrimSpace(slug))
	r.rdb.Del(ctx,
		r.getPublicTenantsCacheKey(),
		r.getPublicDiscoverFeedCacheKey(),
		r.getProfileCacheKey(slugKey),
		r.getPublicProfileCacheKey(slugKey),
		// Landing (/public/landing) dipakai app customer; wajib ikut dibust agar
		// gate CTA (fnb/is_published) tak basi sampai TTL 1 jam.
		r.getLandingCacheKey(slugKey),
		fmt.Sprintf("tenant_id_by_slug:%s", slugKey),
	)
	return nil
}

// HasAvailableFnbItems true bila tenant punya ≥1 menu F&B tersedia - prasyarat
// tayang "Makan di tempat" (tanpa menu, tak ada yang bisa dipesan).
func (r *Repository) HasAvailableFnbItems(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	var ok bool
	err := r.db.GetContext(ctx, &ok, `
		SELECT EXISTS (
			SELECT 1 FROM fnb_items
			WHERE tenant_id = $1 AND COALESCE(is_available, true) = true AND is_sellable = true
		)`, tenantID)
	return ok, err
}

// HasActiveTables true bila tenant punya ≥1 meja aktif (untuk alur "di tempat").
func (r *Repository) HasActiveTables(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	var ok bool
	err := r.db.GetContext(ctx, &ok, `
		SELECT EXISTS (
			SELECT 1 FROM tenant_tables
			WHERE tenant_id = $1 AND is_active = true
		)`, tenantID)
	return ok, err
}

// HasActivePaymentMethod: tenant punya minimal satu metode bayar aktif - syarat
// menerima pesanan customer (biar order self-order bisa diselesaikan).
func (r *Repository) HasActivePaymentMethod(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	var ok bool
	err := r.db.GetContext(ctx, &ok, `
		SELECT EXISTS (
			SELECT 1 FROM tenant_payment_methods
			WHERE tenant_id = $1 AND is_active = true
		)`, tenantID)
	return ok, err
}

// SetFnbPublished mengubah opt-in discoverability "Makan di tempat" (dine-in),
// SetSelfOrderEnabled menyetel override kapabilitas self-order (nil = ikut
// default kategori). Bust cache profil tenant (dibaca bootstrap & gate UI).
func (r *Repository) SetSelfOrderEnabled(ctx context.Context, tenantID uuid.UUID, enabled *bool) error {
	if _, err := r.db.ExecContext(ctx,
		`UPDATE tenants SET self_order_enabled = $2, updated_at = NOW() WHERE id = $1`,
		tenantID, enabled,
	); err != nil {
		return err
	}
	if r.rdb != nil {
		r.rdb.Del(ctx, r.getProfileByIDCacheKey(tenantID.String()))
	}
	return nil
}

// terpisah dari is_published (booking). Bust cache feed publik.
func (r *Repository) SetFnbPublished(ctx context.Context, tenantID uuid.UUID, published bool) error {
	if _, err := r.db.ExecContext(ctx,
		`UPDATE tenants SET fnb_published = $2, updated_at = NOW() WHERE id = $1`,
		tenantID, published,
	); err != nil {
		return err
	}
	if r.rdb != nil {
		r.rdb.Del(ctx, "discover:dinein:feed:v1")
		// Cache admin-profile (GetByID, TTL 24 jam) WAJIB dibuang juga - dibaca
		// GET /admin/profile untuk banner "Terima pesanan customer" di layar
		// Meja & QR. Tanpa ini, banner tetap "belum menerima pesanan" walau sudah
		// dinyalakan (readiness baca fresh dari DB, jadi kelihatan tak konsisten).
		r.rdb.Del(ctx, r.getProfileByIDCacheKey(tenantID.String()))
		// fnb_published kini ikut di PublicTenantProfile (gate landing pos_only),
		// jadi cache /public/site (profile) DAN /public/landing wajib dibuang agar
		// gate ikut berubah. /public/landing dipakai app customer; tanpa ini CTA
		// "Pesan sekarang" tetap muncul di app sampai TTL 1 jam walau sudah OFF.
		var slug string
		if err := r.db.GetContext(ctx, &slug, `SELECT slug FROM tenants WHERE id = $1`, tenantID); err == nil && slug != "" {
			slugKey := strings.ToLower(strings.TrimSpace(slug))
			r.rdb.Del(ctx,
				// WAJIB: /public/landing dibangun ulang dari GetBySlug yang punya
				// cache sendiri (tenant:profile:slug). Tanpa bust ini, landing
				// fresh tetap memuat tenant STALE (fnb_published lama) → app
				// customer tak melihat perubahan "Terima pesanan" walau refresh.
				r.getProfileCacheKey(slugKey),
				r.getPublicProfileCacheKey(slugKey),
				r.getLandingCacheKey(slugKey),
				r.getPublicDiscoverFeedCacheKey(),
				// Directory /public/tenants dipakai discover app customer (filter
				// offers_dinein). Tanpa bust ini, tenant tak muncul di Jelajah
				// setelah "Terima pesanan" dinyalakan sampai TTL cache habis.
				r.getPublicTenantsCacheKey(),
			)
		}
	}
	return nil
}

// SetMenuPublic mengubah visibilitas section menu/produk di halaman publik.
// Bust cache profil admin + publik + landing agar gate ikut berubah (mirror
// SetFnbPublished).
func (r *Repository) SetMenuPublic(ctx context.Context, tenantID uuid.UUID, public bool) error {
	if _, err := r.db.ExecContext(ctx,
		`UPDATE tenants SET menu_public = $2, updated_at = NOW() WHERE id = $1`,
		tenantID, public,
	); err != nil {
		return err
	}
	if r.rdb != nil {
		r.rdb.Del(ctx, r.getProfileByIDCacheKey(tenantID.String()))
		var slug string
		if err := r.db.GetContext(ctx, &slug, `SELECT slug FROM tenants WHERE id = $1`, tenantID); err == nil && slug != "" {
			slugKey := strings.ToLower(strings.TrimSpace(slug))
			r.rdb.Del(ctx,
				r.getProfileCacheKey(slugKey),
				r.getPublicProfileCacheKey(slugKey),
				r.getLandingCacheKey(slugKey),
			)
		}
	}
	return nil
}

// SetDiscoverListed mengatur tampil/tidaknya tenant di Jelajah Bookinaja
// (direktori, discover feed, sitemap). Halaman via link tetap jalan. Bust cache
// direktori + feed + profil agar langsung terasa.
func (r *Repository) SetDiscoverListed(ctx context.Context, tenantID uuid.UUID, listed bool) error {
	var slug string
	if err := r.db.GetContext(ctx, &slug,
		`UPDATE tenants SET discover_listed = $2, updated_at = NOW() WHERE id = $1 RETURNING slug`,
		tenantID, listed,
	); err != nil {
		return err
	}
	if r.rdb != nil {
		slugKey := strings.ToLower(strings.TrimSpace(slug))
		r.rdb.Del(ctx,
			r.getPublicTenantsCacheKey(),
			r.getPublicDiscoverFeedCacheKey(),
			r.getProfileByIDCacheKey(tenantID.String()),
			r.getProfileCacheKey(slugKey),
			r.getPublicProfileCacheKey(slugKey),
			r.getLandingCacheKey(slugKey),
		)
	}
	return nil
}

// IsFnbPublished melaporkan status tayang "Makan di tempat" tenant saat ini.
func (r *Repository) IsFnbPublished(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	var published bool
	err := r.db.GetContext(ctx, &published,
		`SELECT COALESCE(fnb_published, false) FROM tenants WHERE id = $1`, tenantID)
	if err == sql.ErrNoRows {
		return false, nil
	}
	return published, err
}

func (r *Repository) TakeawayEnabled(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	var enabled bool
	err := r.db.GetContext(ctx, &enabled, `SELECT takeaway_enabled FROM tenants WHERE id = $1`, tenantID)
	return enabled, err
}

func (r *Repository) SetTakeawayEnabled(ctx context.Context, tenantID uuid.UUID, enabled bool) error {
	var slug string
	if err := r.db.GetContext(ctx, &slug, `
		UPDATE tenants SET takeaway_enabled = $2, updated_at = NOW()
		WHERE id = $1 RETURNING slug`, tenantID, enabled); err != nil {
		return err
	}
	if r.rdb != nil {
		r.rdb.Del(ctx, r.getPublicProfileCacheKey(slug))
	}
	return nil
}

// GetSelfOrderPaymentTiming mengembalikan konfig alur bayar self-order tenant
// ('pay_first' default | 'pay_later').
func (r *Repository) GetSelfOrderPaymentTiming(ctx context.Context, tenantID uuid.UUID) (string, error) {
	var timing string
	err := r.db.GetContext(ctx, &timing,
		`SELECT COALESCE(NULLIF(BTRIM(self_order_payment_timing), ''), 'pay_first') FROM tenants WHERE id = $1`, tenantID)
	if err == sql.ErrNoRows {
		return "pay_first", nil
	}
	return timing, err
}

// SetSelfOrderPaymentTiming menyetel konfig alur bayar self-order tenant.
func (r *Repository) SetSelfOrderPaymentTiming(ctx context.Context, tenantID uuid.UUID, timing string) error {
	var slug string
	if err := r.db.GetContext(ctx, &slug,
		`UPDATE tenants SET self_order_payment_timing = $2, updated_at = NOW() WHERE id = $1 RETURNING slug`,
		tenantID, timing); err != nil {
		return err
	}
	if r.rdb != nil {
		r.rdb.Del(ctx, r.getPublicProfileCacheKey(strings.ToLower(strings.TrimSpace(slug))))
	}
	return nil
}

// DineInDiscoverFeed mengembalikan tenant yang opt-in dine-in (fnb_published) &
// bisa jual (app_mode ≠ booking_only). Bila lat/lng dikirim, urut berdasarkan
// jarak (haversine, km) dan isi distance_km; jika tidak, urut nama & distance -1.
func (r *Repository) DineInDiscoverFeed(ctx context.Context, lat, lng *float64, limit int) ([]DineInFeedItem, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	items := []DineInFeedItem{}
	const cols = `
			t.id, t.name, t.slug,
			COALESCE(t.logo_url, '')          AS logo_url,
			COALESCE(t.banner_url, '')        AS banner_url,
			COALESCE(t.address, '')           AS address,
			COALESCE(t.business_category, '') AS business_category,
			t.latitude, t.longitude`
	const whereClause = `
		WHERE COALESCE(t.fnb_published, false) = true
		  AND COALESCE(t.discover_listed, true) = true
		  AND TRIM(COALESCE(t.name, '')) <> ''
		  AND COALESCE(t.booking_form_config->>'app_mode', '') <> 'booking_only'`

	if lat != nil && lng != nil {
		// Haversine (km), radius bumi 6371. Tenant tanpa koordinat → distance -1
		// untuk struct, tapi diurut paling akhir (NULLS LAST pada ekspresi mentah).
		const dist = `6371 * 2 * ASIN(SQRT(
			POWER(SIN(RADIANS(t.latitude - $1) / 2), 2) +
			COS(RADIANS($1)) * COS(RADIANS(t.latitude)) *
			POWER(SIN(RADIANS(t.longitude - $2) / 2), 2)
		))`
		query := `SELECT ` + cols + `,
			COALESCE(` + dist + `, -1) AS distance_km
			FROM tenants t` + whereClause + `
			ORDER BY (` + dist + `) ASC NULLS LAST, t.name ASC
			LIMIT $3`
		if err := r.db.SelectContext(ctx, &items, query, *lat, *lng, limit); err != nil {
			return nil, err
		}
		return items, nil
	}

	query := `SELECT ` + cols + `,
		-1::float8 AS distance_km
		FROM tenants t` + whereClause + `
		ORDER BY t.name ASC
		LIMIT $1`
	if err := r.db.SelectContext(ctx, &items, query, limit); err != nil {
		return nil, err
	}
	return items, nil
}

// OwnerEmailVerified: apakah email OWNER tenant sudah terverifikasi. Sumber
// kebenaran = tabel accounts (verifikasi hanya menyentuh accounts, tak sync ke
// users), di-join lewat email owner. Akun Google tersimpan verified sejak
// dibuat; jalur email/password ditunda → false sampai owner verifikasi
// (dipakai sbg gerbang Terbitkan, bukan gerbang login).
func (r *Repository) OwnerEmailVerified(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	var verified bool
	err := r.db.GetContext(ctx, &verified, `
		SELECT EXISTS(
			SELECT 1
			FROM users u
			JOIN accounts a ON LOWER(BTRIM(a.email)) = LOWER(BTRIM(u.email))
			WHERE u.tenant_id = $1 AND u.role = 'owner' AND u.deleted_at IS NULL
			  AND a.email_verified_at IS NOT NULL
		) OR EXISTS(SELECT 1 FROM tenants WHERE id = $1 AND is_demo)`, tenantID)
	// Tenant demo tak punya akun Bookinaja (login demo tanpa password), jadi
	// langkah verifikasi email dianggap selesai - kartu setup tak muncul di demo.
	return verified, err
}

func (r *Repository) GetTenantOnboardingSnapshot(ctx context.Context, tenantID uuid.UUID) (*tenantOnboardingSnapshot, error) {
	var snapshot tenantOnboardingSnapshot
	err := r.db.GetContext(ctx, &snapshot, `
		SELECT
			EXISTS (
				SELECT 1
				FROM tenants
				WHERE id = $1
				  AND NULLIF(BTRIM(tagline), '') IS NOT NULL
				  AND NULLIF(BTRIM(slogan), '') IS NOT NULL
				  AND NULLIF(BTRIM(about_us), '') IS NOT NULL
			) AS has_business_identity,
			EXISTS (
				SELECT 1
				FROM tenants
				WHERE id = $1
				  AND NULLIF(BTRIM(whatsapp_number), '') IS NOT NULL
				  AND NULLIF(BTRIM(timezone), '') IS NOT NULL
			) AS has_business_contact,
			EXISTS (
				SELECT 1
				FROM tenants
				WHERE id = $1
				  AND (
					NULLIF(BTRIM(logo_url), '') IS NOT NULL
					OR NULLIF(BTRIM(banner_url), '') IS NOT NULL
				  )
			) AS has_visual_identity,
			EXISTS (
				SELECT 1
				FROM tenants
				WHERE id = $1
				  AND NULLIF(BTRIM(address), '') IS NOT NULL
				  AND latitude IS NOT NULL
				  AND longitude IS NOT NULL
			) AS has_location,
			EXISTS (
				SELECT 1
				FROM tenants
				WHERE id = $1
				  AND NULLIF(BTRIM(business_category), '') IS NOT NULL
			) AS has_category,
			(
				SELECT COUNT(*)
				FROM resources
				WHERE tenant_id = $1 AND status != 'deleted'
			) AS resources_count,
			(
				SELECT COUNT(*)
				FROM resources r
				JOIN resource_items ri ON ri.resource_id = r.id
				WHERE r.tenant_id = $1
				  AND r.status != 'deleted'
				  AND LOWER(COALESCE(ri.item_type, '')) IN ('main_option', 'main', 'console_option')
			) AS price_packages_count,
			(
				SELECT COUNT(*)
				FROM fnb_items
				WHERE tenant_id = $1 AND is_sellable = true AND COALESCE(kind,'') <> 'archived' AND id NOT IN (SELECT variant_item_id FROM fnb_item_variants WHERE tenant_id = $1 AND variant_item_id <> parent_item_id)
			) AS fnb_items_count,
			EXISTS (
				SELECT 1
				FROM tenant_payment_methods tpm
				WHERE tpm.tenant_id = $1
				  AND tpm.is_active = TRUE
				  AND (
					(
						tpm.code = 'bank_transfer'
						AND NULLIF(BTRIM(COALESCE(tpm.metadata->>'account_number', '')), '') IS NOT NULL
					)
					OR (
						tpm.code = 'qris_static'
						AND NULLIF(BTRIM(COALESCE(tpm.metadata->>'qr_image_url', '')), '') IS NOT NULL
					)
					OR tpm.code NOT IN ('bank_transfer', 'qris_static')
				  )
			) AS payment_ready,
			(
				SELECT COALESCE(is_published, false)
				FROM tenants
				WHERE id = $1
			) AS is_published,
			(
				SELECT onboarding_guided_completed_at IS NOT NULL
				FROM tenants
				WHERE id = $1
			) AS guided_setup_done,
			(
				SELECT onboarding_tour_completed_at IS NOT NULL
				FROM tenants
				WHERE id = $1
			) AS tour_done
	`, tenantID)
	if err != nil {
		return nil, err
	}
	return &snapshot, nil
}

func (r *Repository) CreateDiscoveryFeedEvent(ctx context.Context, event DiscoveryFeedEvent) error {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO discovery_feed_events (
			id, tenant_id, event_type, surface, section_id, card_variant,
			position_index, session_id, promo_label, metadata, created_at
		) VALUES (
			:id, :tenant_id, :event_type, :surface, :section_id, :card_variant,
			:position_index, :session_id, :promo_label, :metadata, :created_at
		)`,
		event,
	)
	return err
}

func (r *Repository) ListTenantPosts(ctx context.Context, tenantID uuid.UUID) ([]TenantPost, error) {
	var posts []TenantPost
	err := r.db.SelectContext(ctx, &posts, `
		SELECT
			id, tenant_id, author_user_id, type, title, caption, cover_media_url,
			thumbnail_url, cta, status, visibility, starts_at, ends_at,
			published_at, metadata, created_at, updated_at
		FROM tenant_posts
		WHERE tenant_id = $1
		ORDER BY
			CASE status
				WHEN 'published' THEN 1
				WHEN 'scheduled' THEN 2
				ELSE 3
			END,
			COALESCE(published_at, created_at) DESC,
			updated_at DESC`,
		tenantID,
	)
	return posts, err
}

func (r *Repository) ListActiveDiscoveryPosts(ctx context.Context) ([]TenantPost, error) {
	var posts []TenantPost
	err := r.db.SelectContext(ctx, &posts, `
		SELECT
			id, tenant_id, author_user_id, type, title, caption, cover_media_url,
			thumbnail_url, cta, status, visibility, starts_at, ends_at,
			published_at, metadata, created_at, updated_at
		FROM tenant_posts
		WHERE status = 'published'
		  AND visibility IN ('feed', 'highlight')
		  AND tenant_id IN (SELECT id FROM tenants WHERE COALESCE(discover_listed, true) = true)
		  AND (starts_at IS NULL OR starts_at <= NOW())
		  AND (ends_at IS NULL OR ends_at >= NOW())
		ORDER BY COALESCE(published_at, updated_at, created_at) DESC,
		         updated_at DESC`)
	return posts, err
}

func (r *Repository) GetActiveDiscoveryPostByID(ctx context.Context, postID uuid.UUID) (*TenantPost, error) {
	var post TenantPost
	err := r.db.GetContext(ctx, &post, `
		SELECT
			id, tenant_id, author_user_id, type, title, caption, cover_media_url,
			thumbnail_url, cta, status, visibility, starts_at, ends_at,
			published_at, metadata, created_at, updated_at
		FROM tenant_posts
		WHERE id = $1
		  AND status = 'published'
		  AND visibility IN ('feed', 'highlight')
		  AND (starts_at IS NULL OR starts_at <= NOW())
		  AND (ends_at IS NULL OR ends_at >= NOW())
		LIMIT 1`,
		postID,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &post, nil
}

func (r *Repository) GetDiscoveryPostMetrics(ctx context.Context, postIDs []uuid.UUID) (map[uuid.UUID]TenantPostMetric, error) {
	metrics := make(map[uuid.UUID]TenantPostMetric, len(postIDs))
	if len(postIDs) == 0 {
		return metrics, nil
	}
	postIDStrings := make([]string, 0, len(postIDs))
	for _, postID := range postIDs {
		postIDStrings = append(postIDStrings, postID.String())
	}

	var rows []TenantPostMetric
	err := r.db.SelectContext(ctx, &rows, `
		WITH target_posts AS (
			SELECT UNNEST($1::uuid[]) AS post_id
		)
		SELECT
			target_posts.post_id,
			COUNT(*) FILTER (
				WHERE dfe.event_type = 'impression'
				  AND dfe.created_at >= NOW() - INTERVAL '7 days'
			) AS impressions_7d,
			COUNT(*) FILTER (
				WHERE dfe.event_type = 'click'
				  AND dfe.created_at >= NOW() - INTERVAL '7 days'
			) AS clicks_7d,
			CASE
				WHEN COUNT(*) FILTER (
					WHERE dfe.event_type = 'impression'
					  AND dfe.created_at >= NOW() - INTERVAL '7 days'
				) = 0 THEN 0
				ELSE ROUND(
					(
						COUNT(*) FILTER (
							WHERE dfe.event_type = 'click'
							  AND dfe.created_at >= NOW() - INTERVAL '7 days'
						)::numeric
						/ COUNT(*) FILTER (
							WHERE dfe.event_type = 'impression'
							  AND dfe.created_at >= NOW() - INTERVAL '7 days'
						)::numeric
					) * 100,
					2
				)
				END AS ctr_7d,
			COUNT(*) FILTER (
				WHERE dfe.event_type = 'detail_view'
				  AND dfe.created_at >= NOW() - INTERVAL '7 days'
			) AS detail_views_7d,
			COUNT(*) FILTER (
				WHERE dfe.event_type = 'tenant_open'
				  AND dfe.created_at >= NOW() - INTERVAL '7 days'
			) AS tenant_opens_7d,
			COUNT(*) FILTER (
				WHERE dfe.event_type = 'related_click'
				  AND dfe.created_at >= NOW() - INTERVAL '7 days'
			) AS related_clicks_7d,
			COUNT(*) FILTER (
				WHERE dfe.event_type = 'tenant_profile_open_from_related'
				  AND dfe.created_at >= NOW() - INTERVAL '7 days'
			) AS related_tenant_opens_7d,
			COUNT(*) FILTER (
				WHERE dfe.event_type = 'booking_start'
				  AND dfe.created_at >= NOW() - INTERVAL '7 days'
			) AS booking_starts_7d,
			MAX(dfe.created_at) AS last_interaction_at
		FROM target_posts
		LEFT JOIN discovery_feed_events dfe
			ON CASE
				WHEN COALESCE(dfe.metadata->>'post_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
				THEN (dfe.metadata->>'post_id')::uuid
				ELSE NULL
			END = target_posts.post_id
		GROUP BY target_posts.post_id`,
		pq.Array(postIDStrings),
	)
	if err != nil {
		return nil, err
	}

	for _, row := range rows {
		metrics[row.PostID] = row
	}
	return metrics, nil
}

func (r *Repository) GetTenantPostByID(ctx context.Context, tenantID, postID uuid.UUID) (*TenantPost, error) {
	var post TenantPost
	err := r.db.GetContext(ctx, &post, `
		SELECT
			id, tenant_id, author_user_id, type, title, caption, cover_media_url,
			thumbnail_url, cta, status, visibility, starts_at, ends_at,
			published_at, metadata, created_at, updated_at
		FROM tenant_posts
		WHERE tenant_id = $1 AND id = $2
		LIMIT 1`,
		tenantID, postID,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &post, err
}

func (r *Repository) CreateTenantPost(ctx context.Context, post TenantPost) (*TenantPost, error) {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO tenant_posts (
			id, tenant_id, author_user_id, type, title, caption, cover_media_url,
			thumbnail_url, cta, status, visibility, starts_at, ends_at,
			published_at, metadata, created_at, updated_at
		) VALUES (
			:id, :tenant_id, :author_user_id, :type, :title, :caption, :cover_media_url,
			:thumbnail_url, :cta, :status, :visibility, :starts_at, :ends_at,
			:published_at, :metadata, :created_at, :updated_at
		)`,
		post,
	)
	if err != nil {
		return nil, err
	}
	return &post, nil
}

func (r *Repository) UpdateTenantPost(ctx context.Context, post TenantPost) (*TenantPost, error) {
	_, err := r.db.NamedExecContext(ctx, `
		UPDATE tenant_posts
		SET
			type = :type,
			title = :title,
			caption = :caption,
			cover_media_url = :cover_media_url,
			thumbnail_url = :thumbnail_url,
			cta = :cta,
			status = :status,
			visibility = :visibility,
			starts_at = :starts_at,
			ends_at = :ends_at,
			published_at = :published_at,
			metadata = :metadata,
			updated_at = :updated_at
		WHERE tenant_id = :tenant_id AND id = :id`,
		post,
	)
	if err != nil {
		return nil, err
	}
	return &post, nil
}

func (r *Repository) DeleteTenantPost(ctx context.Context, tenantID, postID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM tenant_posts WHERE tenant_id = $1 AND id = $2`, tenantID, postID)
	return err
}

func (r *Repository) GetUserByID(ctx context.Context, id uuid.UUID) (*User, string, error) {
	cacheKey := r.getUserCacheKey(id.String())

	// 1. Try Cache
	val, err := r.rdb.Get(ctx, cacheKey).Result()
	if err == nil {
		var cached struct {
			User User   `json:"user"`
			Logo string `json:"logo"`
		}
		if err := json.Unmarshal([]byte(val), &cached); err == nil {
			// LOG HIT: Data ada di Redis
			fmt.Printf("⚡ [REDIS] CACHE HIT: user_profile:%s\n", id.String())
			return &cached.User, cached.Logo, nil
		}
	}

	// 2. DB Lookup
	// LOG MISS: Redis zonk, terpaksa ngetok pintu Postgres
	fmt.Printf("🗄️  [DB] CACHE MISS: user_profile:%s (Querying Postgres...)\n", id.String())

	var u struct {
		User
		TenantLogo string `db:"logo_url"`
	}

	query := `
		SELECT 
			u.id, u.tenant_id, u.role_id, u.name, u.email, u.password, u.role, u.created_at,
			u.google_subject, u.email_verified_at, u.password_setup_required, u.deleted_at,
			COALESCE(t.logo_url, '') as logo_url
		FROM users u
		JOIN tenants t ON t.id = u.tenant_id
		LEFT JOIN staff_roles sr ON sr.id = u.role_id
		WHERE u.id = $1 AND u.deleted_at IS NULL
		GROUP BY u.id, t.logo_url
		LIMIT 1`

	err = r.db.GetContext(ctx, &u, query, id)
	if err == sql.ErrNoRows {
		return nil, "", nil
	}
	if err != nil {
		return nil, "", err
	}

	// 3. Set Cache (TTL 6 Jam)
	cachedData := struct {
		User User   `json:"user"`
		Logo string `json:"logo"`
	}{User: u.User, Logo: u.TenantLogo}

	jsonData, _ := json.Marshal(cachedData)
	if err := r.rdb.Set(ctx, cacheKey, jsonData, 6*time.Hour).Err(); err != nil {
		fmt.Printf("⚠️  [REDIS] FAILED TO SET CACHE: %v\n", err)
	} else {
		fmt.Printf("💾 [REDIS] CACHE STORED: user_profile:%s (TTL: 6h)\n", id.String())
	}

	return &u.User, u.TenantLogo, nil
}

// --- REMAINING GETTERS (Always Fresh / Low Frequency) ---

func (r *Repository) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	var u User
	err := r.db.GetContext(ctx, &u, `SELECT * FROM users WHERE email = $1 AND deleted_at IS NULL LIMIT 1`, email)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &u, err
}

func (r *Repository) GetUserByEmailAndSlug(ctx context.Context, email, slug string) (*User, error) {
	var u User
	query := `
		SELECT u.*
		FROM users u
		JOIN tenants t ON t.id = u.tenant_id
		WHERE u.email = $1 AND LOWER(TRIM(t.slug)) = LOWER(TRIM($2)) AND u.deleted_at IS NULL
		LIMIT 1`
	err := r.db.GetContext(ctx, &u, query, email, slug)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &u, err
}

func (r *Repository) GetUserByGoogleSubject(ctx context.Context, subject string) (*User, error) {
	var u User
	err := r.db.GetContext(ctx, &u, `SELECT * FROM users WHERE google_subject = $1 AND deleted_at IS NULL LIMIT 1`, subject)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &u, err
}

func (r *Repository) GetUserByGoogleSubjectAndSlug(ctx context.Context, subject, slug string) (*User, error) {
	var u User
	query := `
		SELECT u.*
		FROM users u
		JOIN tenants t ON t.id = u.tenant_id
		WHERE u.google_subject = $1 AND LOWER(TRIM(t.slug)) = LOWER(TRIM($2)) AND u.deleted_at IS NULL
		LIMIT 1`
	err := r.db.GetContext(ctx, &u, query, subject, slug)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &u, err
}

func (r *Repository) LinkUserGoogleSubject(ctx context.Context, userID uuid.UUID, subject string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users
		SET google_subject = $2,
		    email_verified_at = COALESCE(email_verified_at, NOW())
		WHERE id = $1 AND deleted_at IS NULL`,
		userID, subject,
	)
	if err != nil {
		return err
	}
	r.invalidateUserCache(ctx, userID)
	return nil
}

func (r *Repository) ListUsersByTenant(ctx context.Context, tenantID uuid.UUID) ([]User, error) {
	var users []User
	err := r.db.SelectContext(ctx, &users, `
		SELECT 
			u.id, u.tenant_id, u.role_id, u.name, u.email, u.role, u.created_at
		FROM users u
		WHERE u.tenant_id = $1 AND u.role = 'staff' AND u.deleted_at IS NULL
		GROUP BY u.id
		ORDER BY u.role ASC, u.created_at ASC`, tenantID)
	return users, err
}

// CreateStaff membuat staff yang BISA login lewat app (auth berbasis account).
// Dalam satu transaksi: (1) akun login (accounts) - dibuat bila email belum
// terdaftar, email auto-verified sesuai kebijakan "owner set password";
// (2) baris users role='staff' (admin_user); (3) workspace_memberships yang
// menjembatani account ↔ workspace ↔ admin_user + izin peran. Tanpa ini staff
// tak punya account/membership sehingga /auth/login menolaknya.
func (r *Repository) CreateStaff(ctx context.Context, tenantID uuid.UUID, name, email, password string, roleID uuid.UUID, permissionKeys pq.StringArray) (*User, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// 1. Workspace milik tenant - target membership.
	var workspaceID uuid.UUID
	if err := tx.GetContext(ctx, &workspaceID,
		`SELECT id FROM workspaces WHERE tenant_id = $1 LIMIT 1`, tenantID); err != nil {
		if err == sql.ErrNoRows {
			return nil, fmt.Errorf("workspace untuk tenant ini tidak ditemukan")
		}
		return nil, err
	}

	// 2. Akun login (buat bila belum ada; email auto-verified).
	var accountID uuid.UUID
	accErr := tx.GetContext(ctx, &accountID, `SELECT id FROM accounts WHERE email = $1`, email)
	if accErr == sql.ErrNoRows {
		accountID = uuid.New()
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO accounts (id, name, email, password_hash, email_verified_at)
			VALUES ($1, $2, $3, $4, NOW())`,
			accountID, name, email, password); err != nil {
			return nil, err
		}
	} else if accErr != nil {
		return nil, accErr
	} else {
		// Email sudah punya akun - pastikan belum jadi anggota workspace ini.
		var exists bool
		if err := tx.GetContext(ctx, &exists,
			`SELECT EXISTS(SELECT 1 FROM workspace_memberships WHERE account_id = $1 AND workspace_id = $2)`,
			accountID, workspaceID); err != nil {
			return nil, err
		}
		if exists {
			return nil, fmt.Errorf("email sudah menjadi anggota workspace ini")
		}
	}

	// 3. Baris users staff (admin_user).
	var u User
	if err := tx.GetContext(ctx, &u, `
		INSERT INTO users (id, tenant_id, role_id, name, email, password, role, email_verified_at, password_setup_required, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, 'staff', NOW(), FALSE, NOW())
		RETURNING id, tenant_id, role_id, name, email, role, created_at`,
		uuid.New(), tenantID, roleID, name, email, password); err != nil {
		return nil, err
	}

	// 4. Membership penghubung. permission_keys disimpan sebagai snapshot; sumber
	// kebenaran runtime tetap peran (lihat GetWorkspaceAdminContext yang resolve
	// izin dari role_id), jadi edit peran langsung berlaku.
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO workspace_memberships (id, account_id, workspace_id, admin_user_id, role, permission_keys, status)
		VALUES ($1, $2, $3, $4, 'staff', $5, 'active')`,
		uuid.New(), accountID, workspaceID, u.ID, permissionKeys); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &u, nil
}

func (r *Repository) UpdateStaff(ctx context.Context, tenantID, staffID, roleID uuid.UUID, name, email string) (*User, error) {
	query := `
		UPDATE users
		SET name = COALESCE(NULLIF($4, ''), name),
		    email = COALESCE(NULLIF($5, ''), email),
		    role_id = $3
		WHERE id = $1 AND tenant_id = $2 AND role = 'staff' AND deleted_at IS NULL
		RETURNING id, tenant_id, role_id, name, email, role, created_at`
	var u User
	if err := r.db.GetContext(ctx, &u, query, staffID, tenantID, roleID, name, email); err != nil {
		return nil, err
	}
	r.invalidateUserCache(ctx, staffID)
	return &u, nil
}

func (r *Repository) ListStaffRoles(ctx context.Context, tenantID uuid.UUID) ([]StaffRole, error) {
	var roles []StaffRole
	err := r.db.SelectContext(ctx, &roles, `
		SELECT id, tenant_id, name, description, permission_keys, is_default, created_at, updated_at
		FROM staff_roles
		WHERE tenant_id = $1
		ORDER BY is_default DESC, name ASC`, tenantID)
	return roles, err
}

func (r *Repository) GetStaffRoleByID(ctx context.Context, tenantID, roleID uuid.UUID) (*StaffRole, error) {
	var role StaffRole
	err := r.db.GetContext(ctx, &role, `
		SELECT id, tenant_id, name, description, permission_keys, is_default, created_at, updated_at
		FROM staff_roles
		WHERE tenant_id = $1 AND id = $2
		LIMIT 1`, tenantID, roleID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &role, err
}

func (r *Repository) CreateStaffRole(ctx context.Context, role StaffRole) (*StaffRole, error) {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO staff_roles (id, tenant_id, name, description, permission_keys, is_default, created_at, updated_at)
		VALUES (:id, :tenant_id, :name, :description, :permission_keys, :is_default, NOW(), NOW())`, role)
	if err != nil {
		return nil, err
	}
	return &role, nil
}

func (r *Repository) UpdateStaffRole(ctx context.Context, role StaffRole) (*StaffRole, error) {
	_, err := r.db.NamedExecContext(ctx, `
		UPDATE staff_roles
		SET name=:name, description=:description, permission_keys=:permission_keys, is_default=:is_default, updated_at=NOW()
		WHERE tenant_id=:tenant_id AND id=:id`, role)
	if err != nil {
		return nil, err
	}
	r.invalidateStaffCacheByRole(ctx, role.TenantID, role.ID)
	return &role, nil
}

// CountStaffByRole menghitung staff aktif yang masih memakai peran ini - dipakai
// untuk memblokir penghapusan peran yang akan meng-orphan izin staff.
func (r *Repository) CountStaffByRole(ctx context.Context, tenantID, roleID uuid.UUID) (int, error) {
	var n int
	err := r.db.GetContext(ctx, &n,
		`SELECT COUNT(*) FROM users WHERE tenant_id = $1 AND role_id = $2 AND role = 'staff'`,
		tenantID, roleID)
	return n, err
}

func (r *Repository) DeleteStaffRole(ctx context.Context, tenantID, roleID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM staff_roles WHERE tenant_id = $1 AND id = $2 AND is_default = false`, tenantID, roleID)
	if err == nil {
		r.invalidateStaffCacheByRole(ctx, tenantID, roleID)
	}
	return err
}

func (r *Repository) ClearDefaultRoles(ctx context.Context, tenantID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `UPDATE staff_roles SET is_default = false WHERE tenant_id = $1`, tenantID)
	if err == nil && r.rdb != nil {
		var userIDs []uuid.UUID
		if selectErr := r.db.SelectContext(ctx, &userIDs, `
			SELECT id
			FROM users
			WHERE tenant_id = $1 AND role = 'staff'`, tenantID); selectErr == nil {
			r.invalidateUserCache(ctx, userIDs...)
		}
	}
	return err
}

func (r *Repository) DeleteStaff(ctx context.Context, tenantID, staffID uuid.UUID) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// Lepaskan membership dulu (mencabut akses login ke workspace) lalu hapus
	// baris users. Akun login sengaja dibiarkan - tak berbahaya tanpa membership
	// dan bisa dipakai ulang bila staff ditambahkan lagi.
	if _, err := tx.ExecContext(ctx,
		`DELETE FROM workspace_memberships WHERE admin_user_id = $1`, staffID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		DELETE FROM users
		WHERE id = $1 AND tenant_id = $2 AND role = 'staff' AND deleted_at IS NULL`,
		staffID, tenantID); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}

	r.invalidateUserCache(ctx, staffID)
	return nil
}

func (r *Repository) CreateAuditLog(ctx context.Context, logEntry AuditLog) error {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO tenant_audit_logs (
			id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata, created_at
		) VALUES (
			:id, :tenant_id, :actor_user_id, :action, :resource_type, :resource_id, :metadata, :created_at
	)`, logEntry)
	return err
}

func (r *Repository) ListAuditLogsByTenant(ctx context.Context, tenantID uuid.UUID, limit int) ([]AuditLogEntry, error) {
	if limit <= 0 {
		limit = 25
	}

	var logs []AuditLogEntry
	err := r.db.SelectContext(ctx, &logs, `
		SELECT
			l.id,
			l.tenant_id,
			l.actor_user_id,
			COALESCE(u.name, 'System') AS actor_name,
			COALESCE(u.email, '') AS actor_email,
			l.action,
			l.resource_type,
			l.resource_id,
			l.metadata,
			l.created_at
		FROM tenant_audit_logs l
		LEFT JOIN users u ON u.id = l.actor_user_id
		WHERE l.tenant_id = $1
		ORDER BY l.created_at DESC
		LIMIT $2`,
		tenantID, limit,
	)
	return logs, err
}

func (r *Repository) Exists(ctx context.Context, slug, email string) (bool, bool, error) {
	var slugExists, emailExists bool
	r.db.GetContext(ctx, &slugExists, "SELECT EXISTS(SELECT 1 FROM tenants WHERE LOWER(slug) = LOWER($1))", slug)
	r.db.GetContext(ctx, &emailExists, "SELECT EXISTS(SELECT 1 FROM users WHERE email = $1)", email)
	return slugExists, emailExists, nil
}

// ListResourceSummaries mengembalikan RINGKASAN resource untuk landing/profil
// app (tanpa array item besar). Cukup untuk kartu resource di profil: nama,
// kategori, gambar, galeri + harga mulai & jumlah paket (bookable / total)
// yang dihitung di SQL. Detail paket lengkap diambil terpisah saat resource
// dibuka (/public/resources/:id). Hanya dipakai GetPublicLandingData.
//
// Filter "bookingType"/"bookableUnit" mencerminkan logika mobile (TenantResource):
// tipe paket utama & satuan jam/sesi/hari/minggu/bulan/tahun (atau kosong)
// yang didukung alur booking.
func (r *Repository) ListResourceSummaries(ctx context.Context, tenantID uuid.UUID) ([]map[string]interface{}, error) {
	const bookingType = `(i.item_type IS NULL OR i.item_type = '' OR LOWER(i.item_type) IN ('main_option','main','console_option','package','service'))`
	const bookableUnit = `(i.price_unit IS NULL OR i.price_unit = '' OR LOWER(i.price_unit) IN ('hour','session','sesi','day','week','month','year'))`
	query := `
		SELECT
			r.id::text as id, r.name, r.category, r.status, r.description, r.image_url,
			COALESCE(array_to_json(r.gallery), '[]'::json) as gallery,
			COUNT(i.id) FILTER (WHERE ` + bookingType + `) AS package_count,
			COUNT(i.id) FILTER (WHERE ` + bookingType + ` AND ` + bookableUnit + `) AS bookable_count,
			MIN(i.price) FILTER (WHERE ` + bookingType + ` AND i.price > 0) AS starting_price
		FROM resources r
		LEFT JOIN resource_items i ON r.id = i.resource_id
		WHERE r.tenant_id = $1 AND r.status NOT IN ('deleted', 'maintenance')
		GROUP BY r.id
		ORDER BY r.sort_order ASC, r.category ASC, r.name ASC`

	rows, err := r.db.QueryxContext(ctx, query, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []map[string]interface{}
	for rows.Next() {
		res := make(map[string]interface{})
		if err := rows.MapScan(res); err != nil {
			return nil, err
		}
		if galleryBytes, ok := res["gallery"].([]byte); ok {
			var galleryArray []string
			if err := json.Unmarshal(galleryBytes, &galleryArray); err == nil {
				res["gallery"] = galleryArray
			}
		}
		results = append(results, res)
	}
	return results, nil
}

// --- SEEDING LOGIC ---
func (r *Repository) SeedTenantData(ctx context.Context, tenantID uuid.UUID, resources []resource.Resource) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	for _, res := range resources {
		res.ID = uuid.New()
		res.TenantID = tenantID
		res.Status = "available"
		_, err = tx.NamedExecContext(ctx, `INSERT INTO resources (id, tenant_id, name, category, description, image_url, gallery, status, metadata) VALUES (:id, :tenant_id, :name, :category, :description, :image_url, :gallery, :status, :metadata)`, res)
		if err != nil {
			return err
		}

		for _, item := range res.Items {
			item.ID = uuid.New()
			item.ResourceID = res.ID
			_, err = tx.NamedExecContext(ctx, `INSERT INTO resource_items (id, resource_id, name, price, price_unit, unit_duration, item_type, is_default, metadata) VALUES (:id, :resource_id, :name, :price, :price_unit, :unit_duration, :item_type, :is_default, :metadata)`, item)
			if err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}

func (r *Repository) SeedFnbData(ctx context.Context, tenantID uuid.UUID, items []fnb.Item) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	for _, item := range items {
		item.ID = uuid.New()
		item.TenantID = tenantID
		_, err = tx.NamedExecContext(ctx, `INSERT INTO fnb_items (id, tenant_id, name, price, category, image_url, is_available) VALUES (:id, :tenant_id, :name, :price, :category, :image_url, :is_available)`, item)
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}

// --- Pertanyaan booking kustom (migration 000175) ---

func (r *Repository) GetBookingQuestions(ctx context.Context, tenantID uuid.UUID) ([]byte, error) {
	var raw []byte
	err := r.db.GetContext(ctx, &raw, `SELECT COALESCE(booking_questions, '[]'::jsonb) FROM tenants WHERE id = $1`, tenantID)
	return raw, err
}

func (r *Repository) SetBookingQuestions(ctx context.Context, tenantID uuid.UUID, raw []byte) error {
	_, err := r.db.ExecContext(ctx, `UPDATE tenants SET booking_questions = $2, updated_at = NOW() WHERE id = $1`, tenantID, raw)
	return err
}

func (r *Repository) GetBookingQuestionsByResource(ctx context.Context, resourceID uuid.UUID) ([]byte, error) {
	var raw []byte
	err := r.db.GetContext(ctx, &raw, `
		SELECT COALESCE(t.booking_questions, '[]'::jsonb)
		FROM resources r JOIN tenants t ON t.id = r.tenant_id
		WHERE r.id = $1`, resourceID)
	return raw, err
}

// --- Pengingat sesi staff (migration 000176) ---

func (r *Repository) GetStaffReminderSettings(ctx context.Context, tenantID uuid.UUID) ([]byte, error) {
	var raw []byte
	err := r.db.GetContext(ctx, &raw, `SELECT staff_reminder_settings FROM tenants WHERE id = $1`, tenantID)
	return raw, err
}

func (r *Repository) SetStaffReminderSettings(ctx context.Context, tenantID uuid.UUID, raw []byte) error {
	_, err := r.db.ExecContext(ctx, `UPDATE tenants SET staff_reminder_settings = $2, updated_at = NOW() WHERE id = $1`, tenantID, raw)
	return err
}

// GetDemoOwnerBySlug: user owner tenant demo (is_demo) - untuk login demo
// publik. nil bila slug bukan tenant demo.
func (r *Repository) GetDemoOwnerBySlug(ctx context.Context, slug string) (*User, error) {
	var u User
	err := r.db.GetContext(ctx, &u, `
		SELECT u.*
		FROM users u
		JOIN tenants t ON t.id = u.tenant_id
		WHERE LOWER(TRIM(t.slug)) = LOWER(TRIM($1)) AND t.is_demo
		  AND u.role = 'owner' AND u.deleted_at IS NULL
		ORDER BY u.created_at
		LIMIT 1`, slug)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &u, err
}

// OnlinePayReady true bila pelanggan bisa membayar pesanan dari HP: QRIS
// otomatis (Bookinaja Pay) siap untuk channel online, atau tenant punya metode
// pembayaran online aktif lain (transfer/QRIS static/gateway).
func (r *Repository) OnlinePayReady(ctx context.Context, tenantID uuid.UUID) bool {
	if bpay.ReadyFor(ctx, r.db, tenantID, bpay.ChannelOnline) {
		return true
	}
	var ok bool
	_ = r.db.GetContext(ctx, &ok, `
		SELECT EXISTS (
			SELECT 1 FROM tenant_payment_methods
			WHERE tenant_id = $1 AND is_active = true
			  AND LOWER(COALESCE(channel, '')) <> 'offline'
		)`, tenantID)
	return ok
}

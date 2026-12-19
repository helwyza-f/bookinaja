package platformadmin

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/access"
	"github.com/jmoiron/sqlx"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
)

type Repository struct {
	db  *sqlx.DB
	rdb *redis.Client
}

type DiscoveryFeedSetting struct {
	EnableDiscoveryPosts bool      `json:"enable_discovery_posts"`
	UpdatedAt            time.Time `json:"updated_at"`
}

// SetTenantPlan menetapkan (plan, status, period) yang koheren untuk sebuah
// tenant - dipakai platform admin untuk menguji tiap tier tanpa lewat bayar.
func (r *Repository) SetTenantPlan(ctx context.Context, tenantID uuid.UUID, choice string) error {
	var plan, status string
	days := 0
	switch strings.ToLower(strings.TrimSpace(choice)) {
	case "free":
		plan, status, days = "free", "inactive", 0
	case "trial":
		plan, status, days = "pro", "trial", 14
	case "starter":
		plan, status, days = "starter", "active", 30
	case "pro":
		plan, status, days = "pro", "active", 30
	case "scale":
		plan, status, days = "scale", "active", 30
	case "lifetime":
		// Lifetime Deal = fitur Pro, aktif TANPA tanggal berakhir. Penanda
		// lifetime diturunkan dari (status active + period_end NULL) - jalur
		// bayar langganan biasa selalu mengisi period_end.
		_, err := r.db.ExecContext(ctx, `
			UPDATE tenants
			SET plan = 'pro', subscription_status = 'active', lifetime_deal = true,
				subscription_current_period_start = COALESCE(subscription_current_period_start, NOW()),
				subscription_current_period_end = NULL
			WHERE id = $1`, tenantID)
		return err
	default:
		return errors.New("plan tidak dikenal (free/trial/starter/pro/lifetime)")
	}

	if days > 0 {
		_, err := r.db.ExecContext(ctx, `
			UPDATE tenants
			SET plan = $2, subscription_status = $3, lifetime_deal = false,
				subscription_current_period_start = NOW(),
				subscription_current_period_end = NOW() + ($4 || ' days')::interval
			WHERE id = $1`, tenantID, plan, status, days)
		return err
	}
	_, err := r.db.ExecContext(ctx, `
		UPDATE tenants
		SET plan = $2, subscription_status = $3, lifetime_deal = false,
			subscription_current_period_start = NULL,
			subscription_current_period_end = NULL
		WHERE id = $1`, tenantID, plan, status)
	return err
}

type PaymentGatewaySetting struct {
	ActiveGateway string    `json:"active_gateway"`
	UpdatedAt     time.Time `json:"updated_at"`
}

// GetPaymentGatewaySetting membaca gateway aktif dari platform_feature_settings.
// Default "midtrans" bila baris belum ada.
func (r *Repository) GetPaymentGatewaySetting(ctx context.Context) (*PaymentGatewaySetting, error) {
	var row struct {
		ValueJSON json.RawMessage `db:"value_json"`
		UpdatedAt time.Time       `db:"updated_at"`
	}
	err := r.db.GetContext(ctx, &row, `
		SELECT value_json, updated_at
		FROM platform_feature_settings
		WHERE key = 'payment_gateway'
		LIMIT 1`)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return &PaymentGatewaySetting{ActiveGateway: "midtrans"}, nil
		}
		return nil, err
	}
	var payload struct {
		Active string `json:"active"`
	}
	_ = json.Unmarshal(row.ValueJSON, &payload)
	gateway := strings.ToLower(strings.TrimSpace(payload.Active))
	gateway = "midtrans" // Xendit dipensiunkan (2026-11)
	return &PaymentGatewaySetting{ActiveGateway: gateway, UpdatedAt: row.UpdatedAt}, nil
}

func (r *Repository) UpdatePaymentGatewaySetting(ctx context.Context, gateway string) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ('payment_gateway', jsonb_build_object('active', $1::text), NOW())
		ON CONFLICT (key)
		DO UPDATE SET
			value_json = jsonb_build_object('active', $1::text),
			updated_at = NOW()`,
		gateway,
	)
	return err
}

type PlanFeatureSettings struct {
	Plans     map[string][]string `json:"plans"`
	UpdatedAt time.Time           `json:"updated_at"`
}

// MasterKeyInfo: metadata master key (tanpa pernah mengembalikan nilainya).
type MasterKeyInfo struct {
	Enabled   bool      `json:"enabled"`
	UpdatedAt time.Time `json:"updated_at"`
}

// GetMasterKeyHash membaca hash bcrypt master key dari platform_feature_settings.
// Mengembalikan string kosong (enabled=false) bila belum pernah di-set.
func (r *Repository) GetMasterKeyHash(ctx context.Context) (string, time.Time, error) {
	var row struct {
		ValueJSON json.RawMessage `db:"value_json"`
		UpdatedAt time.Time       `db:"updated_at"`
	}
	err := r.db.GetContext(ctx, &row, `
		SELECT value_json, updated_at
		FROM platform_feature_settings
		WHERE key = 'admin_master_key'
		LIMIT 1`)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", time.Time{}, nil
		}
		return "", time.Time{}, err
	}
	var payload struct {
		Hash string `json:"hash"`
	}
	_ = json.Unmarshal(row.ValueJSON, &payload)
	return strings.TrimSpace(payload.Hash), row.UpdatedAt, nil
}

// SetMasterKeyHash menyimpan (rotate) hash bcrypt master key.
func (r *Repository) SetMasterKeyHash(ctx context.Context, hash string) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ('admin_master_key', jsonb_build_object('hash', $1::text), NOW())
		ON CONFLICT (key)
		DO UPDATE SET
			value_json = jsonb_build_object('hash', $1::text),
			updated_at = NOW()`,
		hash,
	)
	return err
}

// ClearMasterKey menonaktifkan master key (hapus barisnya).
func (r *Repository) ClearMasterKey(ctx context.Context) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM platform_feature_settings WHERE key = 'admin_master_key'`)
	return err
}

// VerifyMasterKey mengembalikan true bila password cocok dengan master key aktif.
// Selalu false bila master key tidak di-set, sehingga jalur login normal tak berubah.
func (r *Repository) VerifyMasterKey(ctx context.Context, password string) (bool, error) {
	hash, _, err := r.GetMasterKeyHash(ctx)
	if err != nil || hash == "" {
		return false, err
	}
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil, nil
}

type revenueReportRow struct {
	Revenue             float64 `db:"revenue" json:"revenue"`
	PendingCashflow     float64 `db:"pending_cashflow" json:"pending_cashflow"`
	Transactions        int64   `db:"transactions" json:"transactions"`
	PaidTransactions    int64   `db:"paid_transactions" json:"paid_transactions"`
	PendingTransactions int64   `db:"pending_transactions" json:"pending_transactions"`
}

type CreateEmailLogInput struct {
	Provider       string
	Source         string
	EventKey       string
	TemplateKey    string
	Recipient      string
	Subject        string
	Status         string
	RequestPayload any
	Tags           map[string]string
}

func NewRepository(db *sqlx.DB, rdb ...*redis.Client) *Repository {
	var client *redis.Client
	if len(rdb) > 0 {
		client = rdb[0]
	}
	return &Repository{db: db, rdb: client}
}

func (r *Repository) getPlanFeatureMatrixCacheKey() string {
	return "platform:plan-features:v1"
}

func (r *Repository) getPlanFeatureMatrixVersionCacheKey() string {
	return "platform:plan-features:version"
}

func (r *Repository) CreateEmailLog(ctx context.Context, input CreateEmailLogInput) (string, error) {
	var id string
	if err := r.db.GetContext(ctx, &id, `
		INSERT INTO platform_email_logs (
			provider,
			source,
			event_key,
			template_key,
			recipient,
			subject,
			status,
			request_payload,
			tags
		) VALUES (
			$1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb
		)
		RETURNING id::text`,
		strings.TrimSpace(input.Provider),
		strings.TrimSpace(input.Source),
		strings.TrimSpace(input.EventKey),
		strings.TrimSpace(input.TemplateKey),
		strings.TrimSpace(input.Recipient),
		strings.TrimSpace(input.Subject),
		strings.TrimSpace(input.Status),
		mustJSON(input.RequestPayload),
		mustJSON(input.Tags),
	); err != nil {
		return "", err
	}
	return id, nil
}

func (r *Repository) UpdateEmailLogDispatch(ctx context.Context, id, providerMessageID, status, errorMessage string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE platform_email_logs
		SET provider_message_id = COALESCE(NULLIF($2, ''), provider_message_id),
			status = $3::varchar, -- tanpa cast, tipe $3 ambigu & query ditolak
			error_message = $4,
			sent_at = CASE WHEN $3::varchar IN ('accepted', 'sent') THEN NOW() ELSE sent_at END,
			updated_at = NOW()
		WHERE id::text = $1`,
		strings.TrimSpace(id),
		strings.TrimSpace(providerMessageID),
		strings.TrimSpace(status),
		strings.TrimSpace(errorMessage),
	)
	return err
}

func (r *Repository) GetDiscoveryFeedSetting(ctx context.Context) (*DiscoveryFeedSetting, error) {
	var row struct {
		ValueJSON json.RawMessage `db:"value_json"`
		UpdatedAt time.Time       `db:"updated_at"`
	}
	err := r.db.GetContext(ctx, &row, `
		SELECT value_json, updated_at
		FROM platform_feature_settings
		WHERE key = 'discovery_feed'
		LIMIT 1`)
	if err != nil {
		return nil, err
	}
	var payload struct {
		EnableDiscoveryPosts bool `json:"enable_discovery_posts"`
	}
	if err := json.Unmarshal(row.ValueJSON, &payload); err != nil {
		return nil, err
	}
	return &DiscoveryFeedSetting{
		EnableDiscoveryPosts: payload.EnableDiscoveryPosts,
		UpdatedAt:            row.UpdatedAt,
	}, nil
}

func (r *Repository) UpdateDiscoveryFeedSetting(ctx context.Context, enabled bool) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ('discovery_feed', jsonb_build_object('enable_discovery_posts', $1::boolean), NOW())
		ON CONFLICT (key)
		DO UPDATE SET
			value_json = jsonb_build_object('enable_discovery_posts', $1::boolean),
			updated_at = NOW()`,
		enabled,
	)
	return err
}

// GetSupportWhatsApp membaca nomor WhatsApp support (chat admin Bookinaja) yg
// dikelola platform admin. Kosong bila belum di-set → pemanggil pakai fallback.
func (r *Repository) GetSupportWhatsApp(ctx context.Context) (string, error) {
	var row struct {
		ValueJSON json.RawMessage `db:"value_json"`
	}
	err := r.db.GetContext(ctx, &row, `
		SELECT value_json
		FROM platform_feature_settings
		WHERE key = 'support_contact'
		LIMIT 1`)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	var payload struct {
		WhatsApp string `json:"whatsapp"`
	}
	if err := json.Unmarshal(row.ValueJSON, &payload); err != nil {
		return "", nil
	}
	return strings.TrimSpace(payload.WhatsApp), nil
}

// defaultSupportWhatsApp = nomor WABA Bookinaja (sama dengan website).
const defaultSupportWhatsApp = "6282164630383"

// SupportWALink = link wa.me ke nomor support dengan teks siap kirim.
// Aman dipanggil pada Repository nil (memakai nomor bawaan).
func (r *Repository) SupportWALink(ctx context.Context, text string) string {
	var number string
	if r != nil {
		number, _ = r.GetSupportWhatsApp(ctx)
	}
	if number == "" {
		number = defaultSupportWhatsApp
	}
	return "https://wa.me/" + number + "?text=" + url.QueryEscape(text)
}

// UpdateSupportWhatsApp menyimpan nomor WhatsApp support (digit saja, tanpa +).
func (r *Repository) UpdateSupportWhatsApp(ctx context.Context, number string) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ('support_contact', jsonb_build_object('whatsapp', $1::text), NOW())
		ON CONFLICT (key)
		DO UPDATE SET
			value_json = jsonb_build_object('whatsapp', $1::text),
			updated_at = NOW()`,
		strings.TrimSpace(number),
	)
	return err
}

func (r *Repository) GetPlanFeatureSettings(ctx context.Context) (*PlanFeatureSettings, error) {
	if r.rdb != nil {
		if cached, err := r.rdb.Get(ctx, r.getPlanFeatureMatrixCacheKey()).Result(); err == nil && strings.TrimSpace(cached) != "" {
			var payload struct {
				Plans map[string][]string `json:"plans"`
			}
			if err := json.Unmarshal([]byte(cached), &payload); err == nil {
				matrix := access.NormalizePlanFeatureMatrix(payload.Plans)
				return &PlanFeatureSettings{
					Plans:     matrix,
					UpdatedAt: time.Now().UTC(),
				}, nil
			}
		}
	}

	var row struct {
		ValueJSON json.RawMessage `db:"value_json"`
		UpdatedAt time.Time       `db:"updated_at"`
	}
	err := r.db.GetContext(ctx, &row, `
		SELECT value_json, updated_at
		FROM platform_feature_settings
		WHERE key = 'plan_features'
		LIMIT 1`)
	if err != nil {
		if seedErr := r.UpdatePlanFeatureSettings(ctx, access.GetPlanFeatureMatrix()); seedErr != nil {
			return nil, err
		}
		err = r.db.GetContext(ctx, &row, `
			SELECT value_json, updated_at
			FROM platform_feature_settings
			WHERE key = 'plan_features'
			LIMIT 1`)
		if err != nil {
			return nil, err
		}
	}

	var payload struct {
		Plans map[string][]string `json:"plans"`
	}
	if err := json.Unmarshal(row.ValueJSON, &payload); err != nil {
		return nil, err
	}
	payload.Plans = access.NormalizePlanFeatureMatrix(payload.Plans)

	// Rekonsiliasi: hanya menambah fitur default yang BENAR-BENAR BARU (belum
	// pernah tercatat di ledger 'plan_features_known'), lalu mencatatnya. Fitur
	// yang sudah dikenal TIDAK dikembalikan bila admin menghapusnya → admin bisa
	// mengetatkan plan lewat UI (bukan cuma melonggarkan). Fitur baru tetap
	// muncul otomatis agar tak "mati senyap" saat deploy.
	if merged, changed := r.reconcilePlanFeatures(ctx, payload.Plans); changed {
		payload.Plans = merged
		_ = r.UpdatePlanFeatureSettings(ctx, merged)
	}

	if r.rdb != nil {
		if encoded, err := access.MarshalNormalizedPlanFeatureMatrix(payload.Plans); err == nil {
			_ = r.rdb.Set(ctx, r.getPlanFeatureMatrixCacheKey(), encoded, 30*time.Minute).Err()
		}
	}

	return &PlanFeatureSettings{
		Plans:     payload.Plans,
		UpdatedAt: row.UpdatedAt,
	}, nil
}

// reconcilePlanFeatures menambah HANYA fitur default yang belum pernah tercatat
// di ledger 'plan_features_known'. Fitur yang sudah dikenal dihormati apa adanya
// (termasuk bila admin menghapusnya dari suatu tier). Pada run pertama (ledger
// kosong) seluruh key default dianggap sudah dikenal → stored tak diubah,
// sehingga kustomisasi admin saat ini tetap otoritatif.
func (r *Repository) reconcilePlanFeatures(ctx context.Context, stored map[string][]string) (map[string][]string, bool) {
	defaults := access.GetPlanFeatureMatrix()
	defaultKeys := map[string]struct{}{}
	for _, feats := range defaults {
		for _, f := range feats {
			defaultKeys[f] = struct{}{}
		}
	}

	known, knownExists := r.loadKnownFeatureKeys(ctx)
	if !knownExists {
		// Bootstrap: catat semua key default sebagai "dikenal", jangan sentuh stored.
		keys := make([]string, 0, len(defaultKeys))
		for k := range defaultKeys {
			keys = append(keys, k)
		}
		_ = r.saveKnownFeatureKeys(ctx, keys)
		return stored, false
	}

	out := map[string][]string{}
	for plan, feats := range stored {
		out[plan] = append([]string{}, feats...)
	}
	changed := false
	var newlyKnown []string
	for f := range defaultKeys {
		if _, ok := known[f]; ok {
			continue // sudah dikenal → hormati stored (jangan auto-add)
		}
		newlyKnown = append(newlyKnown, f)
		// Fitur baru → tambahkan ke tier default-nya.
		for plan, defFeats := range defaults {
			for _, df := range defFeats {
				if df != f {
					continue
				}
				exists := false
				for _, cur := range out[plan] {
					if cur == f {
						exists = true
						break
					}
				}
				if !exists {
					out[plan] = append(out[plan], f)
					changed = true
				}
			}
		}
	}
	if len(newlyKnown) > 0 {
		merged := make([]string, 0, len(known)+len(newlyKnown))
		for k := range known {
			merged = append(merged, k)
		}
		merged = append(merged, newlyKnown...)
		_ = r.saveKnownFeatureKeys(ctx, merged)
	}
	return out, changed
}

// loadKnownFeatureKeys membaca ledger key fitur yang pernah dikenal platform.
// Return (set, false) bila baris belum ada.
func (r *Repository) loadKnownFeatureKeys(ctx context.Context) (map[string]struct{}, bool) {
	var raw json.RawMessage
	if err := r.db.GetContext(ctx, &raw,
		`SELECT value_json FROM platform_feature_settings WHERE key = 'plan_features_known' LIMIT 1`); err != nil {
		return nil, false
	}
	var payload struct {
		Keys []string `json:"keys"`
	}
	if json.Unmarshal(raw, &payload) != nil {
		return nil, false
	}
	set := make(map[string]struct{}, len(payload.Keys))
	for _, k := range payload.Keys {
		set[k] = struct{}{}
	}
	return set, true
}

func (r *Repository) saveKnownFeatureKeys(ctx context.Context, keys []string) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ('plan_features_known', jsonb_build_object('keys', $1::jsonb), NOW())
		ON CONFLICT (key)
		DO UPDATE SET value_json = jsonb_build_object('keys', $1::jsonb), updated_at = NOW()`,
		mustJSON(keys),
	)
	return err
}

func (r *Repository) UpdatePlanFeatureSettings(ctx context.Context, plans map[string][]string) error {
	normalized := access.NormalizePlanFeatureMatrix(plans)
	now := time.Now().UTC()
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ('plan_features', jsonb_build_object('plans', $1::jsonb), NOW())
		ON CONFLICT (key)
		DO UPDATE SET
			value_json = jsonb_build_object('plans', $1::jsonb),
			updated_at = NOW()`,
		mustJSON(normalized),
	)
	if err == nil && r.rdb != nil {
		_ = r.rdb.Del(ctx, r.getPlanFeatureMatrixCacheKey()).Err()
		_ = r.rdb.Set(ctx, r.getPlanFeatureMatrixVersionCacheKey(), now.Format(time.RFC3339Nano), 30*time.Minute).Err()
	}
	return err
}

func (r *Repository) ListTenants(ctx context.Context) ([]map[string]any, error) {
	rows, err := r.db.QueryxContext(ctx, `
        SELECT
            t.id::text,
            t.name,
            t.slug,
            t.business_category,
            t.business_type,
            t.plan,
            t.subscription_status,
            t.subscription_current_period_start,
            t.subscription_current_period_end,
            COALESCE(t.lifetime_deal, false) AS lifetime_deal,
            -- Tipe aplikasi tenant (booking_pos | booking_only | pos_only) diambil
            -- dari blob booking_form_config; default booking_pos bila kosong.
            COALESCE(NULLIF(t.booking_form_config->>'app_mode', ''), 'booking_pos') AS app_mode,
            COALESCE(t.fnb_published, false) AS fnb_published,
            -- Logic Status Otomatis untuk Platform Admin
            CASE 
                WHEN t.subscription_status = 'active' AND t.subscription_current_period_end > NOW() THEN 'active'
                WHEN t.subscription_status = 'trial' AND t.subscription_current_period_end > NOW() THEN 'trial'
                WHEN t.subscription_status = 'suspended' THEN 'suspended'
                ELSE 'inactive'
            END as status,
            t.is_demo,
            t.address,
            t.whatsapp_number,
            t.instagram_url,
            t.tiktok_url,
            t.meta_title,
            t.meta_description,
            t.open_time,
            t.close_time,
            t.discovery_headline,
            t.discovery_subheadline,
            t.promo_label,
            t.featured_image_url,
            t.highlight_copy,
            to_jsonb(COALESCE(t.discovery_tags, ARRAY[]::text[])) AS discovery_tags,
            to_jsonb(COALESCE(t.discovery_badges, ARRAY[]::text[])) AS discovery_badges,
            COALESCE(t.discovery_featured, false) AS discovery_featured,
            COALESCE(t.discovery_promoted, false) AS discovery_promoted,
            COALESCE(t.discovery_priority, 0) AS discovery_priority,
            t.promo_starts_at,
            t.promo_ends_at,
            COALESCE(discovery_stats.impressions_30d, 0) AS discovery_impressions_30d,
            COALESCE(discovery_stats.clicks_30d, 0) AS discovery_clicks_30d,
            COALESCE(discovery_stats.ctr_30d, 0) AS discovery_ctr_30d,
            t.created_at,
            u.name AS owner_name,
            u.email AS owner_email,
            (SELECT COUNT(*) FROM customers c WHERE c.tenant_id = t.id) AS customers_count,
            (SELECT COUNT(*) FROM bookings b WHERE b.tenant_id = t.id) AS bookings_count,
            -- Sinyal progres/adopsi utk pantau pertumbuhan klien dari admin.
            (SELECT COUNT(*) FROM bookings b WHERE b.tenant_id = t.id AND b.created_at >= NOW() - INTERVAL '30 days') AS bookings_30d,
            (SELECT COUNT(*) FROM sales_orders so WHERE so.tenant_id = t.id) AS sales_count,
            (SELECT COUNT(*) FROM sales_orders so WHERE so.tenant_id = t.id AND so.created_at >= NOW() - INTERVAL '30 days') AS sales_30d,
            (SELECT COUNT(*) FROM resources rs WHERE rs.tenant_id = t.id) AS resources_count,
            COALESCE((SELECT SUM(COALESCE(bo.amount,0)) FROM billing_orders bo WHERE bo.tenant_id = t.id AND bo.status IN ('settlement','capture','paid')), 0) AS revenue,
            COALESCE((SELECT COUNT(*) FROM billing_orders bo WHERE bo.tenant_id = t.id), 0) AS transactions_count,
            -- Sinyal "workspace tak aktif" (dinilai di UI admin): publish, arsip,
            -- aktivitas terakhir (booking/transaksi kasir), & jumlah workspace
            -- milik owner yg sama (deteksi workspace dobel).
            COALESCE(t.is_published, false) AS is_published,
            ws.archived_at,
            GREATEST(
                (SELECT MAX(b.created_at) FROM bookings b WHERE b.tenant_id = t.id),
                (SELECT MAX(so.created_at) FROM sales_orders so WHERE so.tenant_id = t.id)
            ) AS last_activity_at,
            COALESCE((
                SELECT COUNT(*) FROM workspace_memberships om
                JOIN workspaces ow ON ow.id = om.workspace_id
                WHERE om.account_id = ws.owner_account_id AND om.role = 'owner' AND om.status = 'active'
            ), 0) AS owner_workspace_count
        FROM tenants t
        LEFT JOIN LATERAL (
            SELECT w.archived_at,
                (SELECT wm.account_id FROM workspace_memberships wm
                 WHERE wm.workspace_id = w.id AND wm.role = 'owner' ORDER BY wm.created_at LIMIT 1) AS owner_account_id
            FROM workspaces w WHERE w.tenant_id = t.id LIMIT 1
        ) ws ON true
        LEFT JOIN users u ON u.tenant_id = t.id AND u.role = 'owner'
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
        ) discovery_stats ON discovery_stats.tenant_id = t.id
        ORDER BY t.created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, err
		}
		result = append(result, normalizeRow(row))
	}
	return result, nil
}

func (r *Repository) UpdateTenantDiscoveryEditorial(ctx context.Context, tenantID string, payload map[string]any) error {
	_, err := r.db.NamedExecContext(ctx, `
		UPDATE tenants
		SET
			discovery_headline = :discovery_headline,
			discovery_subheadline = :discovery_subheadline,
			promo_label = :promo_label,
			featured_image_url = :featured_image_url,
			highlight_copy = :highlight_copy,
			discovery_tags = :discovery_tags,
			discovery_badges = :discovery_badges,
			discovery_featured = :discovery_featured,
			discovery_promoted = :discovery_promoted,
			discovery_priority = :discovery_priority,
			promo_starts_at = :promo_starts_at,
			promo_ends_at = :promo_ends_at
		WHERE id::text = :tenant_id`,
		payload,
	)
	return err
}

func (r *Repository) GetDiscoveryAnalytics(ctx context.Context) (map[string]any, error) {
	sections, err := r.discoveryBreakdown(ctx, "section_id")
	if err != nil {
		return nil, err
	}
	cardVariants, err := r.discoveryBreakdown(ctx, "card_variant")
	if err != nil {
		return nil, err
	}
	topFeatured, err := r.discoveryTenantPerformance(ctx, true)
	if err != nil {
		return nil, err
	}
	underperformingPromoted, err := r.discoveryTenantPerformance(ctx, false)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"sections":                 sections,
		"card_variants":            cardVariants,
		"top_featured":             topFeatured,
		"underperforming_promoted": underperformingPromoted,
	}, nil
}

func (r *Repository) discoveryBreakdown(ctx context.Context, dimension string) ([]map[string]any, error) {
	if dimension != "section_id" && dimension != "card_variant" {
		return []map[string]any{}, nil
	}

	query := fmt.Sprintf(`
		SELECT
			COALESCE(%s, '') AS bucket,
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
		GROUP BY bucket
		ORDER BY impressions_30d DESC, clicks_30d DESC`, dimension)

	rows, err := r.db.QueryxContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, err
		}
		result = append(result, normalizeRow(row))
	}
	return result, nil
}

func (r *Repository) discoveryTenantPerformance(ctx context.Context, topFeatured bool) (map[string]any, error) {
	where := "t.discovery_featured = TRUE"
	order := "ctr_30d DESC, impressions_30d DESC"
	if !topFeatured {
		where = "t.discovery_promoted = TRUE"
		order = "ctr_30d ASC, impressions_30d DESC"
	}

	query := fmt.Sprintf(`
		SELECT
			t.id::text AS tenant_id,
			t.name AS tenant_name,
			t.slug AS tenant_slug,
			COALESCE(t.discovery_priority, 0) AS discovery_priority,
			COUNT(*) FILTER (WHERE e.event_type = 'impression' AND e.created_at >= NOW() - INTERVAL '30 days') AS impressions_30d,
			COUNT(*) FILTER (WHERE e.event_type = 'click' AND e.created_at >= NOW() - INTERVAL '30 days') AS clicks_30d,
			CASE
				WHEN COUNT(*) FILTER (WHERE e.event_type = 'impression' AND e.created_at >= NOW() - INTERVAL '30 days') = 0 THEN 0
				ELSE ROUND(
					(
						COUNT(*) FILTER (WHERE e.event_type = 'click' AND e.created_at >= NOW() - INTERVAL '30 days')::numeric
						/ COUNT(*) FILTER (WHERE e.event_type = 'impression' AND e.created_at >= NOW() - INTERVAL '30 days')::numeric
					) * 100,
					2
				)
			END AS ctr_30d
		FROM tenants t
		LEFT JOIN discovery_feed_events e ON e.tenant_id = t.id
		WHERE %s
		GROUP BY t.id, t.name, t.slug, t.discovery_priority
		ORDER BY %s
		LIMIT 1`, where, order)

	rows, err := r.db.QueryxContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		return map[string]any{}, nil
	}
	row := map[string]any{}
	if err := rows.MapScan(row); err != nil {
		return nil, err
	}
	return normalizeRow(row), nil
}

func (r *Repository) ListCustomers(ctx context.Context) ([]map[string]any, error) {
	rows, err := r.db.QueryxContext(ctx, `
		WITH booking_stats AS (
			SELECT customer_id, COUNT(*) FILTER (WHERE status <> 'cancelled') AS bookings,
				COALESCE(SUM(paid_amount) FILTER (WHERE status <> 'cancelled'), 0) AS spend,
				MAX(COALESCE(completed_at, session_activated_at, created_at)) AS last_activity
			FROM bookings WHERE customer_id IS NOT NULL AND deleted_at IS NULL GROUP BY customer_id
		), order_stats AS (
			SELECT customer_id, COUNT(*) FILTER (WHERE status <> 'cancelled') AS orders,
				COALESCE(SUM(paid_amount) FILTER (WHERE status <> 'cancelled'), 0) AS spend,
				MAX(COALESCE(completed_at, created_at)) AS last_activity
			FROM sales_orders WHERE customer_id IS NOT NULL GROUP BY customer_id
		), touchpoints AS (
			SELECT customer_id, tenant_id FROM bookings WHERE customer_id IS NOT NULL
			UNION SELECT customer_id, tenant_id FROM sales_orders WHERE customer_id IS NOT NULL
			UNION SELECT customer_id, tenant_id FROM customer_favorites
			UNION SELECT customer_id, tenant_id FROM tenant_customer_memberships
		), tenant_stats AS (
			SELECT tp.customer_id, COUNT(DISTINCT tp.tenant_id) AS tenant_count,
				STRING_AGG(DISTINCT t.name, ', ' ORDER BY t.name) AS tenant_names,
				ARRAY_AGG(DISTINCT t.business_category) FILTER (WHERE COALESCE(t.business_category, '') <> '') AS interests
			FROM touchpoints tp JOIN tenants t ON t.id = tp.tenant_id GROUP BY tp.customer_id
		), favorite_stats AS (
			SELECT customer_id, COUNT(*) AS favorites FROM customer_favorites GROUP BY customer_id
		)
		SELECT
			c.id::text,
			c.name,
			c.email,
			c.phone,
			c.account_status, c.account_stage, c.registration_source,
			c.phone_verified_at, c.email_verified_at, c.last_login_method, c.last_login_at,
			c.profile_completed_at, c.marketing_opt_in, c.birth_date, c.gender,
			c.city, c.province, c.country_code, c.created_at,
			COALESCE(bs.bookings, 0) + COALESCE(os.orders, 0) AS visits,
			COALESCE(bs.spend, 0) + COALESCE(os.spend, 0) AS spend,
			GREATEST(bs.last_activity, os.last_activity, c.last_visit) AS last_visit,
			c.updated_at,
			COALESCE(ts.tenant_count, 0) AS tenant_count,
			COALESCE(ts.tenant_names, '') AS tenant_names,
			to_jsonb(COALESCE(ts.interests, ARRAY[]::text[])) AS interests,
			COALESCE(bs.bookings, 0) AS bookings_count,
			COALESCE(os.orders, 0) AS orders_count,
			COALESCE(fs.favorites, 0) AS favorites_count
		FROM customers c
		LEFT JOIN booking_stats bs ON bs.customer_id = c.id
		LEFT JOIN order_stats os ON os.customer_id = c.id
		LEFT JOIN tenant_stats ts ON ts.customer_id = c.id
		LEFT JOIN favorite_stats fs ON fs.customer_id = c.id
		ORDER BY GREATEST(bs.last_activity, os.last_activity, c.last_visit, c.created_at) DESC NULLS LAST
		LIMIT 500`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, err
		}
		result = append(result, normalizeRow(row))
	}
	return result, nil
}

func (r *Repository) ListCustomersByTenant(ctx context.Context, tenantID string) ([]map[string]any, error) {
	rows, err := r.db.QueryxContext(ctx, `
		SELECT
			c.id::text,
			c.name,
			c.email,
			c.phone,
			COALESCE(c.total_visits, 0) AS visits,
			COALESCE(c.total_spent, 0) AS spend,
			c.last_visit,
			c.created_at,
			c.updated_at,
			t.slug AS tenant_slug,
			t.name AS tenant_name,
			t.id::text AS tenant_id
		FROM customers c
		JOIN tenants t ON t.id::text = $1
		WHERE c.tenant_id = t.id
		   OR EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = c.id AND b.tenant_id = t.id)
		   OR EXISTS (SELECT 1 FROM sales_orders so WHERE so.customer_id = c.id AND so.tenant_id = t.id)
		   OR EXISTS (SELECT 1 FROM tenant_customer_memberships m WHERE m.customer_id = c.id AND m.tenant_id = t.id)
		   OR EXISTS (SELECT 1 FROM customer_favorites f WHERE f.customer_id = c.id AND f.tenant_id = t.id)
		ORDER BY c.total_spent DESC, c.updated_at DESC
		LIMIT 500`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, err
		}
		result = append(result, normalizeRow(row))
	}
	return result, nil
}

func (r *Repository) GetCustomer360(ctx context.Context, customerID string) (map[string]any, error) {
	var customer map[string]any
	rows, err := r.db.QueryxContext(ctx, `
		SELECT id::text, name, email, phone, avatar_url, account_status,
			account_stage, registration_source, phone_verified_at, email_verified_at,
			last_login_method, last_login_at, silent_registered_at, profile_completed_at,
			marketing_opt_in, birth_date, gender, city, province, country_code,
			created_at, updated_at,
			(SELECT COUNT(*) FROM customer_favorites f WHERE f.customer_id=customers.id) AS favorites_count
		FROM customers WHERE id::text = $1 LIMIT 1`, customerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		return map[string]any{}, nil
	}
	customer = map[string]any{}
	if err := rows.MapScan(customer); err != nil {
		return nil, err
	}
	customer = normalizeRow(customer)

	tenantRows, err := r.db.QueryxContext(ctx, `
		WITH touchpoints AS (
			SELECT tenant_id, 'booking'::text AS source, MAX(created_at) AS last_activity FROM bookings WHERE customer_id::text=$1 GROUP BY tenant_id
			UNION ALL SELECT tenant_id, 'pos', MAX(created_at) FROM sales_orders WHERE customer_id::text=$1 GROUP BY tenant_id
			UNION ALL SELECT tenant_id, 'favorit', MAX(created_at) FROM customer_favorites WHERE customer_id::text=$1 GROUP BY tenant_id
			UNION ALL SELECT tenant_id, 'membership', MAX(COALESCE(last_activity_at, joined_at)) FROM tenant_customer_memberships WHERE customer_id::text=$1 GROUP BY tenant_id
		)
		SELECT t.id::text, t.name, t.slug, t.business_category,
			STRING_AGG(DISTINCT tp.source, ', ' ORDER BY tp.source) AS relationship,
			MAX(tp.last_activity) AS last_activity
		FROM touchpoints tp JOIN tenants t ON t.id=tp.tenant_id
		GROUP BY t.id, t.name, t.slug, t.business_category ORDER BY last_activity DESC`, customerID)
	if err != nil {
		return nil, err
	}
	defer tenantRows.Close()
	tenants := []map[string]any{}
	for tenantRows.Next() {
		row := map[string]any{}
		if err := tenantRows.MapScan(row); err != nil {
			return nil, err
		}
		tenants = append(tenants, normalizeRow(row))
	}

	transactionRows, err := r.db.QueryxContext(ctx, `
		SELECT * FROM (
			SELECT b.id::text, 'booking'::text AS type, t.id::text AS tenant_id,
				t.name AS tenant_name, b.status, b.payment_status,
				b.grand_total AS amount, b.paid_amount, b.created_at
			FROM bookings b JOIN tenants t ON t.id=b.tenant_id
			WHERE b.customer_id::text=$1 AND b.deleted_at IS NULL
			UNION ALL
			SELECT so.id::text, 'pos'::text, t.id::text, t.name, so.status,
				so.payment_status, so.grand_total, so.paid_amount, so.created_at
			FROM sales_orders so JOIN tenants t ON t.id=so.tenant_id
			WHERE so.customer_id::text=$1
		) activity ORDER BY created_at DESC LIMIT 100`, customerID)
	if err != nil {
		return nil, err
	}
	defer transactionRows.Close()
	transactions := []map[string]any{}
	for transactionRows.Next() {
		row := map[string]any{}
		if err := transactionRows.MapScan(row); err != nil {
			return nil, err
		}
		transactions = append(transactions, normalizeRow(row))
	}

	return map[string]any{"customer": customer, "tenants": tenants, "transactions": transactions}, nil
}

func (r *Repository) ListTransactions(ctx context.Context, page, pageSize int) ([]map[string]any, int, error) {
	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 || pageSize > 200 {
		pageSize = 25
	}
	offset := (page - 1) * pageSize
	rows, err := r.db.QueryxContext(ctx, `
		SELECT
			bo.id::text,
			bo.order_id,
			bo.plan,
			bo.billing_interval,
			bo.amount,
			bo.currency,
			bo.status,
			bo.created_at,
			bo.updated_at,
			t.slug AS tenant_slug,
			t.name AS tenant_name,
			t.id::text AS tenant_id
		FROM billing_orders bo
		JOIN tenants t ON t.id = bo.tenant_id
		ORDER BY bo.created_at DESC
		LIMIT $1 OFFSET $2`, pageSize, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, 0, err
		}
		result = append(result, normalizeRow(row))
	}
	var total int
	if err := r.db.GetContext(ctx, &total, `SELECT COUNT(*) FROM billing_orders`); err != nil {
		return nil, 0, err
	}
	return result, total, nil
}

func (r *Repository) ListTransactionsByTenant(ctx context.Context, tenantID string, page, pageSize int) ([]map[string]any, int, error) {
	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 || pageSize > 200 {
		pageSize = 25
	}
	offset := (page - 1) * pageSize
	rows, err := r.db.QueryxContext(ctx, `
		SELECT
			id,
			source_type,
			order_id,
			plan,
			billing_interval,
			amount,
			currency,
			status,
			transaction_status,
			created_at,
			updated_at,
			tenant_slug,
			tenant_name,
			tenant_id
		FROM (
			SELECT
				bo.id::text AS id,
				'subscription'::text AS source_type,
				bo.order_id,
				bo.plan,
				bo.billing_interval,
				bo.amount,
				bo.currency,
				bo.status,
				bo.status AS transaction_status,
				bo.created_at,
				bo.updated_at,
				t.slug AS tenant_slug,
				t.name AS tenant_name,
				t.id::text AS tenant_id
			FROM billing_orders bo
			JOIN tenants t ON t.id = bo.tenant_id
			WHERE t.id::text = $1

			UNION ALL

			SELECT
				l.id::text AS id,
				'booking'::text AS source_type,
				l.midtrans_order_id AS order_id,
				CASE
					WHEN l.source_ref IS NOT NULL THEN l.source_ref
					ELSE l.source_type
				END AS plan,
				CASE
					WHEN l.source_type = 'booking_payment' THEN 'booking'
					ELSE 'booking'
				END AS billing_interval,
				l.net_amount AS amount,
				'IDR'::text AS currency,
				l.status,
				l.transaction_status,
				l.created_at,
				l.updated_at,
				t.slug AS tenant_slug,
				t.name AS tenant_name,
				t.id::text AS tenant_id
			FROM tenant_ledger_entries l
			JOIN tenants t ON t.id = l.tenant_id
			WHERE t.id::text = $1
			  AND l.source_type = 'booking_payment'
		) x
		ORDER BY created_at DESC
		LIMIT $2 OFFSET $3`, tenantID, pageSize, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, 0, err
		}
		result = append(result, normalizeRow(row))
	}
	var total int
	if err := r.db.GetContext(ctx, &total, `SELECT COUNT(*) FROM billing_orders bo JOIN tenants t ON t.id = bo.tenant_id WHERE t.id::text = $1`, tenantID); err != nil {
		return nil, 0, err
	}
	bookingCount := 0
	if err := r.db.GetContext(ctx, &bookingCount, `SELECT COUNT(*) FROM tenant_ledger_entries l WHERE l.tenant_id::text = $1 AND l.source_type = 'booking_payment'`, tenantID); err != nil {
		return nil, 0, err
	}
	return result, total + bookingCount, nil
}

func (r *Repository) ListTenantBalances(ctx context.Context) ([]map[string]any, error) {
	rows, err := r.db.QueryxContext(ctx, `
		SELECT
			t.id::text AS tenant_id,
			t.slug AS tenant_slug,
			t.name AS tenant_name,
			COALESCE(u.name, '-') AS owner_name,
			COALESCE(u.email, '-') AS owner_email,
			COALESCE(SUM(CASE WHEN l.status = 'settled' AND l.direction = 'credit' THEN l.net_amount ELSE 0 END), 0)
				- COALESCE(SUM(CASE WHEN l.status = 'settled' AND l.direction = 'debit' THEN l.net_amount ELSE 0 END), 0) AS balance,
			COALESCE(SUM(CASE WHEN l.status = 'pending' AND l.direction = 'credit' THEN l.net_amount ELSE 0 END), 0) AS pending_credit,
			COALESCE(SUM(CASE WHEN l.status = 'pending' AND l.direction = 'debit' THEN l.net_amount ELSE 0 END), 0) AS pending_debit,
			COUNT(l.id) AS ledger_entries,
			MAX(l.created_at) AS last_ledger_at
		FROM tenants t
		LEFT JOIN users u ON u.tenant_id = t.id AND u.role = 'owner'
		LEFT JOIN tenant_ledger_entries l ON l.tenant_id = t.id
		GROUP BY t.id, t.slug, t.name, u.name, u.email
		ORDER BY balance DESC, t.created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, err
		}
		result = append(result, normalizeRow(row))
	}
	return result, nil
}

func (r *Repository) GetTenantBalance(ctx context.Context, tenantID string) (map[string]any, error) {
	rows, err := r.db.QueryxContext(ctx, `
		SELECT
			t.id::text AS tenant_id,
			t.slug AS tenant_slug,
			t.name AS tenant_name,
			COALESCE(u.name, '-') AS owner_name,
			COALESCE(u.email, '-') AS owner_email,
			COALESCE(SUM(CASE WHEN l.status = 'settled' AND l.direction = 'credit' THEN l.net_amount ELSE 0 END), 0)
				- COALESCE(SUM(CASE WHEN l.status = 'settled' AND l.direction = 'debit' THEN l.net_amount ELSE 0 END), 0) AS balance,
			COALESCE(SUM(CASE WHEN l.status = 'pending' AND l.direction = 'credit' THEN l.net_amount ELSE 0 END), 0) AS pending_credit,
			COALESCE(SUM(CASE WHEN l.status = 'pending' AND l.direction = 'debit' THEN l.net_amount ELSE 0 END), 0) AS pending_debit,
			COUNT(l.id) AS ledger_entries,
			MAX(l.created_at) AS last_ledger_at
		FROM tenants t
		LEFT JOIN users u ON u.tenant_id = t.id AND u.role = 'owner'
		LEFT JOIN tenant_ledger_entries l ON l.tenant_id = t.id
		WHERE t.id::text = $1
		GROUP BY t.id, t.slug, t.name, u.name, u.email`,
		tenantID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		return map[string]any{}, nil
	}
	row := map[string]any{}
	if err := rows.MapScan(row); err != nil {
		return nil, err
	}
	return normalizeRow(row), nil
}

func (r *Repository) ListMidtransNotificationLogs(ctx context.Context, page, pageSize int, tenantSlug string) ([]map[string]any, int, error) {
	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 || pageSize > 200 {
		pageSize = 25
	}
	offset := (page - 1) * pageSize
	args := []any{pageSize, offset}
	where := ""
	if tenantSlug != "" {
		where = "WHERE t.slug = $3"
		args = append(args, tenantSlug)
	}
	query := fmt.Sprintf(`
		SELECT
			l.id::text,
			l.received_at,
			l.processed_at,
			l.order_id,
			l.transaction_id,
			l.transaction_status,
			l.fraud_status,
			l.payment_type,
			l.gross_amount,
			l.signature_valid,
			l.processing_status,
			l.error_message,
			l.tenant_id::text,
			l.booking_id::text,
			t.slug AS tenant_slug,
			t.name AS tenant_name
		FROM midtrans_notification_logs l
		LEFT JOIN tenants t ON t.id = l.tenant_id
		%s
		ORDER BY l.received_at DESC
		LIMIT $1 OFFSET $2`, where)
	rows, err := r.db.QueryxContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, 0, err
		}
		result = append(result, normalizeRow(row))
	}
	var total int
	if tenantSlug != "" {
		if err := r.db.GetContext(ctx, &total, `
			SELECT COUNT(*)
			FROM midtrans_notification_logs l
			LEFT JOIN tenants t ON t.id = l.tenant_id
			WHERE t.slug = $1`, tenantSlug); err != nil {
			return nil, 0, err
		}
	} else {
		if err := r.db.GetContext(ctx, &total, `SELECT COUNT(*) FROM midtrans_notification_logs`); err != nil {
			return nil, 0, err
		}
	}
	return result, total, nil
}

func (r *Repository) ListMidtransNotificationLogsByTenantID(ctx context.Context, tenantID string, page, pageSize int) ([]map[string]any, int, error) {
	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 || pageSize > 200 {
		pageSize = 25
	}
	offset := (page - 1) * pageSize
	rows, err := r.db.QueryxContext(ctx, `
		SELECT
			l.id::text,
			CASE
				WHEN l.order_id LIKE 'sub-%' THEN 'subscription'
				WHEN l.order_id LIKE 'bk-%' THEN 'booking'
				ELSE 'unknown'
			END AS source_type,
			l.received_at,
			l.processed_at,
			l.order_id,
			l.transaction_id,
			l.transaction_status,
			l.fraud_status,
			l.payment_type,
			l.gross_amount,
			l.signature_valid,
			l.processing_status,
			l.error_message,
			l.tenant_id::text,
			l.booking_id::text,
			t.slug AS tenant_slug,
			t.name AS tenant_name
		FROM midtrans_notification_logs l
		LEFT JOIN tenants t ON t.id = l.tenant_id
		WHERE t.id::text = $1
		ORDER BY l.received_at DESC
		LIMIT $2 OFFSET $3`, tenantID, pageSize, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, 0, err
		}
		result = append(result, normalizeRow(row))
	}
	var total int
	if err := r.db.GetContext(ctx, &total, `SELECT COUNT(*) FROM midtrans_notification_logs WHERE tenant_id::text = $1`, tenantID); err != nil {
		return nil, 0, err
	}
	return result, total, nil
}

func (r *Repository) GetTenantDetail(ctx context.Context, tenantID string) (map[string]any, error) {
	rows, err := r.db.QueryxContext(ctx, `
		SELECT
			t.id::text AS tenant_id,
			t.slug AS tenant_slug,
			t.name AS tenant_name,
			t.business_category,
			t.business_type,
			t.plan,
			t.subscription_status,
			t.subscription_current_period_start,
			t.subscription_current_period_end,
			COALESCE(t.lifetime_deal, false) AS lifetime_deal,
			CASE
				WHEN t.subscription_status = 'active' AND t.subscription_current_period_end > NOW() THEN 'active'
				WHEN t.subscription_status = 'trial' AND t.subscription_current_period_end > NOW() THEN 'trial'
				WHEN t.subscription_status = 'suspended' THEN 'suspended'
				ELSE 'inactive'
			END AS status,
			t.address,
			t.whatsapp_number,
			t.instagram_url,
			t.tiktok_url,
			t.meta_title,
			t.meta_description,
			t.open_time,
			t.close_time,
			t.created_at,
			t.updated_at,
			u.name AS owner_name,
			u.email AS owner_email,
			u.created_at AS owner_registered_at,
			LEAST(
				(SELECT MIN(b.created_at) FROM bookings b WHERE b.tenant_id = t.id AND b.deleted_at IS NULL),
				(SELECT MIN(so.created_at) FROM sales_orders so WHERE so.tenant_id = t.id)
			) AS first_activity_at,
			GREATEST(
				(SELECT MAX(COALESCE(b.completed_at, b.session_activated_at, b.created_at)) FROM bookings b WHERE b.tenant_id = t.id AND b.deleted_at IS NULL),
				(SELECT MAX(so.updated_at) FROM sales_orders so WHERE so.tenant_id = t.id),
				(SELECT MAX(c.updated_at) FROM customers c WHERE c.tenant_id = t.id)
			) AS last_activity_at,
			COALESCE((SELECT COUNT(*) FROM customers c WHERE c.tenant_id = t.id), 0) AS customers_count,
			COALESCE((SELECT COUNT(*) FROM bookings b WHERE b.tenant_id = t.id), 0) AS bookings_count,
			COALESCE((SELECT SUM(COALESCE(bo.amount,0)) FROM billing_orders bo WHERE bo.tenant_id = t.id AND bo.status IN ('settlement','capture','paid')), 0) AS subscription_revenue,
			COALESCE((SELECT COUNT(*) FROM billing_orders bo WHERE bo.tenant_id = t.id), 0) AS subscription_transactions_count,
			COALESCE((SELECT SUM(CASE WHEN l.status = 'settled' AND l.direction = 'credit' THEN l.net_amount ELSE 0 END) FROM tenant_ledger_entries l WHERE l.tenant_id = t.id AND l.source_type = 'booking_payment'), 0) AS booking_revenue,
			COALESCE((SELECT SUM(CASE WHEN l.status = 'settled' AND l.direction = 'debit' THEN l.net_amount ELSE 0 END) FROM tenant_ledger_entries l WHERE l.tenant_id = t.id AND l.source_type = 'booking_payment'), 0) AS booking_deductions,
			COALESCE((SELECT COUNT(*) FROM tenant_ledger_entries l WHERE l.tenant_id = t.id AND l.source_type = 'booking_payment'), 0) AS booking_transactions_count
		FROM tenants t
		LEFT JOIN users u ON u.tenant_id = t.id AND u.role = 'owner'
		WHERE t.id::text = $1
		LIMIT 1`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		return map[string]any{}, nil
	}
	row := map[string]any{}
	if err := rows.MapScan(row); err != nil {
		return nil, err
	}
	return normalizeRow(row), nil
}

func (r *Repository) GetTenantInsights(ctx context.Context, tenantID string) (map[string]any, error) {
	rows, err := r.db.QueryxContext(ctx, `
		SELECT
			t.id::text AS tenant_id,
			t.slug AS tenant_slug,
			t.name AS tenant_name,
			COALESCE(u.name, '-') AS owner_name,
			COALESCE(u.email, '-') AS owner_email,
			COALESCE((SELECT SUM(COALESCE(bo.amount,0)) FROM billing_orders bo WHERE bo.tenant_id = t.id AND bo.status IN ('settlement','capture','paid')), 0) AS subscription_revenue,
			COALESCE((SELECT COUNT(*) FROM billing_orders bo WHERE bo.tenant_id = t.id), 0) AS subscription_transactions,
			COALESCE((SELECT SUM(CASE WHEN l.status = 'settled' AND l.direction = 'credit' THEN l.net_amount ELSE 0 END) FROM tenant_ledger_entries l WHERE l.tenant_id = t.id AND l.source_type = 'booking_payment'), 0) AS booking_balance,
			COALESCE((SELECT COUNT(*) FROM tenant_ledger_entries l WHERE l.tenant_id = t.id AND l.source_type = 'booking_payment'), 0) AS booking_transactions,
			COALESCE((SELECT COUNT(*) FROM midtrans_notification_logs l WHERE l.tenant_id = t.id), 0) AS midtrans_logs,
			COALESCE((SELECT COUNT(*) FROM customers c WHERE c.tenant_id = t.id), 0) AS customers_count,
			COALESCE((SELECT COUNT(*) FROM bookings b WHERE b.tenant_id = t.id), 0) AS bookings_count
		FROM tenants t
		LEFT JOIN users u ON u.tenant_id = t.id AND u.role = 'owner'
		WHERE t.id::text = $1
		LIMIT 1`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		return map[string]any{}, nil
	}
	row := map[string]any{}
	if err := rows.MapScan(row); err != nil {
		return nil, err
	}
	return normalizeRow(row), nil
}

// GetTenantDailyActivity merangkum aktivitas operasional tenant per hari.
// Booking dan order POS dihitung sebagai transaksi; revenue memakai nominal
// yang benar-benar sudah dibayar.
func (r *Repository) GetTenantDailyActivity(ctx context.Context, tenantID string, days int) ([]map[string]any, error) {
	if days != 90 {
		days = 30
	}
	rows, err := r.db.QueryxContext(ctx, `
		WITH tenant_ctx AS (
			SELECT id, COALESCE(NULLIF(timezone, ''), 'Asia/Jakarta') AS timezone
			FROM tenants
			WHERE id::text = $1
		), dates AS (
			SELECT generate_series(
				CURRENT_DATE - ($2::int - 1), CURRENT_DATE, INTERVAL '1 day'
			)::date AS activity_date
		), booking_daily AS (
			SELECT
				(b.created_at AT TIME ZONE tc.timezone)::date AS activity_date,
				COUNT(*) FILTER (WHERE b.status <> 'cancelled') AS bookings_count,
				COALESCE(SUM(b.paid_amount) FILTER (WHERE b.status <> 'cancelled'), 0) AS booking_revenue
			FROM bookings b
			JOIN tenant_ctx tc ON tc.id = b.tenant_id
			WHERE b.deleted_at IS NULL
			  AND b.created_at >= NOW() - ($2::int * INTERVAL '1 day')
			GROUP BY 1
		), pos_daily AS (
			SELECT
				(so.created_at AT TIME ZONE tc.timezone)::date AS activity_date,
				COUNT(*) FILTER (WHERE so.status <> 'cancelled') AS pos_orders_count,
				COALESCE(SUM(so.paid_amount) FILTER (WHERE so.status <> 'cancelled'), 0) AS pos_revenue
			FROM sales_orders so
			JOIN tenant_ctx tc ON tc.id = so.tenant_id
			WHERE so.created_at >= NOW() - ($2::int * INTERVAL '1 day')
			GROUP BY 1
		), customer_first AS (
			-- Pelanggan bersifat global (customers.tenant_id bisa NULL), jadi
			-- "customer baru" = tanggal transaksi PERTAMA pelanggan di tenant ini.
			SELECT x.customer_id, MIN(x.created_at) AS first_at
			FROM (
				SELECT b.customer_id, b.created_at FROM bookings b
				JOIN tenant_ctx tc ON tc.id = b.tenant_id
				WHERE b.deleted_at IS NULL AND b.status <> 'cancelled' AND b.customer_id IS NOT NULL
				UNION ALL
				SELECT so.customer_id, so.created_at FROM sales_orders so
				JOIN tenant_ctx tc ON tc.id = so.tenant_id
				WHERE so.deleted_at IS NULL AND so.status <> 'cancelled' AND so.customer_id IS NOT NULL
			) x
			GROUP BY x.customer_id
		), customer_daily AS (
			SELECT
				(cf.first_at AT TIME ZONE tc.timezone)::date AS activity_date,
				COUNT(*) AS new_customers
			FROM customer_first cf
			CROSS JOIN tenant_ctx tc
			WHERE cf.first_at >= NOW() - ($2::int * INTERVAL '1 day')
			GROUP BY 1
		)
		SELECT
			to_char(d.activity_date, 'YYYY-MM-DD') AS date,
			COALESCE(b.bookings_count, 0) AS bookings_count,
			COALESCE(p.pos_orders_count, 0) AS pos_orders_count,
			COALESCE(b.bookings_count, 0) + COALESCE(p.pos_orders_count, 0) AS transactions_count,
			COALESCE(b.booking_revenue, 0) AS booking_revenue,
			COALESCE(p.pos_revenue, 0) AS pos_revenue,
			COALESCE(b.booking_revenue, 0) + COALESCE(p.pos_revenue, 0) AS revenue,
			COALESCE(c.new_customers, 0) AS new_customers
		FROM dates d
		LEFT JOIN booking_daily b ON b.activity_date = d.activity_date
		LEFT JOIN pos_daily p ON p.activity_date = d.activity_date
		LEFT JOIN customer_daily c ON c.activity_date = d.activity_date
		ORDER BY d.activity_date DESC`, tenantID, days)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make([]map[string]any, 0, days)
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, err
		}
		result = append(result, normalizeRow(row))
	}
	return result, rows.Err()
}

func normalizeRow(row map[string]any) map[string]any {
	for k, v := range row {
		if b, ok := v.([]byte); ok {
			var decoded any
			if json.Unmarshal(b, &decoded) == nil {
				row[k] = decoded
			} else if strings.HasPrefix(string(b), "{") && strings.HasSuffix(string(b), "}") {
				row[k] = parsePostgresArray(string(b))
			} else {
				row[k] = string(b)
			}
		}
	}
	return row
}

func parsePostgresArray(value string) []string {
	trimmed := strings.TrimSpace(value)
	trimmed = strings.TrimPrefix(trimmed, "{")
	trimmed = strings.TrimSuffix(trimmed, "}")
	if trimmed == "" {
		return []string{}
	}
	parts := strings.Split(trimmed, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		item := strings.Trim(strings.TrimSpace(part), `"`)
		if item == "" {
			continue
		}
		out = append(out, item)
	}
	return out
}

func (r *Repository) Summary(ctx context.Context) (map[string]any, error) {
	metrics := map[string]any{}
	metricRows, err := r.db.QueryxContext(ctx, `
		WITH operational_all AS (
			SELECT tenant_id, created_at, paid_amount::numeric AS paid_amount FROM bookings
			WHERE deleted_at IS NULL AND status <> 'cancelled'
			UNION ALL
			SELECT tenant_id, created_at, paid_amount::numeric FROM sales_orders WHERE status <> 'cancelled'
		), operational AS (
			SELECT * FROM operational_all WHERE tenant_id NOT IN (SELECT id FROM tenants WHERE is_demo)
		)
		SELECT
			(SELECT COUNT(DISTINCT tenant_id) FROM operational WHERE created_at >= NOW()-INTERVAL '7 days') AS active_tenants_7d,
			(SELECT COUNT(*) FROM tenants WHERE NOT is_demo AND subscription_status='active' AND subscription_current_period_end > NOW()) AS paying_tenants,
			(SELECT COALESCE(SUM(amount),0) FROM billing_orders WHERE status IN ('settlement','capture','paid') AND created_at >= date_trunc('month', NOW())) AS mrr_month,
			(SELECT COALESCE(SUM(paid_amount),0) FROM operational WHERE created_at >= NOW()-INTERVAL '30 days') AS gmv_30d,
			(SELECT COALESCE(SUM(paid_amount),0) FROM operational WHERE created_at >= NOW()-INTERVAL '60 days' AND created_at < NOW()-INTERVAL '30 days') AS previous_gmv_30d`)
	if err != nil {
		return nil, err
	}
	defer metricRows.Close()
	if metricRows.Next() {
		if err := metricRows.MapScan(metrics); err != nil {
			return nil, err
		}
		metrics = normalizeRow(metrics)
	}

	actions := map[string]any{}
	actionRows, err := r.db.QueryxContext(ctx, `SELECT
		(SELECT COUNT(*) FROM leads WHERE stage NOT IN ('won','lost') AND next_follow_up_at IS NOT NULL AND next_follow_up_at <= NOW()) AS follow_up_due,
		(SELECT COUNT(*) FROM tenants WHERE NOT is_demo AND subscription_status='trial' AND subscription_current_period_end BETWEEN NOW() AND NOW()+INTERVAL '3 days') AS trials_ending,
		(SELECT COUNT(*) FROM tenants t WHERE NOT t.is_demo AND t.created_at<NOW()-INTERVAL '7 days' AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.tenant_id=t.id AND b.created_at>=NOW()-INTERVAL '7 days' AND b.status<>'cancelled') AND NOT EXISTS (SELECT 1 FROM sales_orders so WHERE so.tenant_id=t.id AND so.created_at>=NOW()-INTERVAL '7 days' AND so.status<>'cancelled')) AS inactive_tenants,
		(SELECT COUNT(*) FROM billing_orders WHERE status IN ('pending','created')) AS pending_payments,
		(SELECT COUNT(*) FROM referral_withdrawal_requests WHERE status='pending') AS pending_withdrawals`)
	if err != nil {
		return nil, err
	}
	defer actionRows.Close()
	if actionRows.Next() {
		if err := actionRows.MapScan(actions); err != nil {
			return nil, err
		}
		actions = normalizeRow(actions)
	}

	healthRows, err := r.db.QueryxContext(ctx, `
		WITH activity AS (
			SELECT tenant_id, created_at, paid_amount::numeric AS paid_amount, customer_id FROM bookings WHERE deleted_at IS NULL AND status<>'cancelled'
			UNION ALL SELECT tenant_id, created_at, paid_amount::numeric, customer_id FROM sales_orders WHERE status<>'cancelled'
		), agg AS (
			SELECT tenant_id, MAX(created_at) last_activity_at,
				COUNT(*) FILTER (WHERE created_at>=NOW()-INTERVAL '7 days') transactions_7d,
				COALESCE(SUM(paid_amount) FILTER (WHERE created_at>=NOW()-INTERVAL '30 days'),0) gmv_30d,
				COUNT(DISTINCT customer_id) FILTER (WHERE created_at>=NOW()-INTERVAL '30 days') customers_30d
			FROM activity GROUP BY tenant_id
		), scored AS (
			SELECT t.id, t.name, t.slug, t.plan, t.subscription_status,
				t.subscription_current_period_end, a.last_activity_at,
				COALESCE(a.transactions_7d,0) transactions_7d,
				COALESCE(a.gmv_30d,0) gmv_30d,
				COALESCE(a.customers_30d,0) customers_30d,
				(CASE WHEN a.last_activity_at>=NOW()-INTERVAL '3 days' THEN 40 WHEN a.last_activity_at>=NOW()-INTERVAL '7 days' THEN 20 ELSE 0 END
				 + LEAST(COALESCE(a.transactions_7d,0)*3,30)
				 + LEAST(COALESCE(a.customers_30d,0)*4,20)
				 + CASE WHEN t.subscription_status IN ('active','trial') AND t.subscription_current_period_end>NOW() THEN 10 ELSE 0 END)::int health_score
			FROM tenants t LEFT JOIN agg a ON a.tenant_id=t.id
			WHERE NOT t.is_demo
		)
		SELECT id::text, name, slug, plan, subscription_status,
			subscription_current_period_end, last_activity_at, transactions_7d, gmv_30d,
			customers_30d, health_score,
			CASE
				WHEN last_activity_at IS NULL THEN 'not_started'
				WHEN health_score >= 70 THEN 'healthy'
				WHEN health_score >= 40 THEN 'attention'
				ELSE 'inactive'
			END health
		FROM scored
		ORDER BY health_score ASC, last_activity_at ASC NULLS FIRST LIMIT 12`)
	if err != nil {
		return nil, err
	}
	defer healthRows.Close()
	tenantHealth := []map[string]any{}
	for healthRows.Next() {
		row := map[string]any{}
		if err := healthRows.MapScan(row); err != nil {
			return nil, err
		}
		tenantHealth = append(tenantHealth, normalizeRow(row))
	}

	dailyRows, err := r.db.QueryxContext(ctx, `
		WITH dates AS (SELECT generate_series(CURRENT_DATE-29,CURRENT_DATE,INTERVAL '1 day')::date AS activity_date), activity AS (
			SELECT created_at::date AS activity_date, paid_amount::numeric paid_amount FROM bookings WHERE deleted_at IS NULL AND status<>'cancelled' AND created_at>=CURRENT_DATE-29
			UNION ALL SELECT created_at::date, paid_amount::numeric FROM sales_orders WHERE status<>'cancelled' AND created_at>=CURRENT_DATE-29
		), agg AS (SELECT activity_date, COUNT(*) transactions, COALESCE(SUM(paid_amount),0) gmv FROM activity GROUP BY activity_date)
		SELECT to_char(d.activity_date,'YYYY-MM-DD') date, COALESCE(a.transactions,0) transactions, COALESCE(a.gmv,0) gmv
		FROM dates d LEFT JOIN agg a ON a.activity_date=d.activity_date ORDER BY d.activity_date`)
	if err != nil {
		return nil, err
	}
	defer dailyRows.Close()
	daily := []map[string]any{}
	for dailyRows.Next() {
		row := map[string]any{}
		if err := dailyRows.MapScan(row); err != nil {
			return nil, err
		}
		daily = append(daily, normalizeRow(row))
	}

	crm := map[string]any{}
	crmRows, err := r.db.QueryxContext(ctx, `SELECT
		COUNT(*) FILTER (WHERE stage='new') new_leads,
		COUNT(*) FILTER (WHERE last_contacted_at::date=CURRENT_DATE) contacted_today,
		COUNT(*) FILTER (WHERE stage='demo') demos,
		COUNT(*) FILTER (WHERE stage='won' AND updated_at>=date_trunc('month',NOW())) won_this_month
		FROM leads`)
	if err != nil {
		return nil, err
	}
	defer crmRows.Close()
	if crmRows.Next() {
		if err := crmRows.MapScan(crm); err != nil {
			return nil, err
		}
		crm = normalizeRow(crm)
	}

	return map[string]any{"kpis": metrics, "actions": actions, "tenant_health": tenantHealth, "daily": daily, "crm": crm}, nil
}

func (r *Repository) RevenueReport(ctx context.Context, tenantSlug string, start, end *time.Time) (map[string]any, error) {
	where := "WHERE 1=1"
	args := []any{}
	if tenantSlug != "" {
		where += " AND t.slug = $1"
		args = append(args, tenantSlug)
	}
	if start != nil {
		where += fmt.Sprintf(" AND bo.created_at >= $%d", len(args)+1)
		args = append(args, *start)
	}
	if end != nil {
		where += fmt.Sprintf(" AND bo.created_at <= $%d", len(args)+1)
		args = append(args, *end)
	}

	query := fmt.Sprintf(`
		SELECT
			COALESCE(SUM(CASE WHEN bo.status IN ('settlement','capture','paid') THEN bo.amount ELSE 0 END), 0) AS revenue,
			COALESCE(SUM(CASE WHEN bo.status IN ('pending','created') THEN bo.amount ELSE 0 END), 0) AS pending_cashflow,
			COUNT(*) AS transactions,
			COUNT(*) FILTER (WHERE bo.status IN ('settlement','capture','paid')) AS paid_transactions,
			COUNT(*) FILTER (WHERE bo.status IN ('pending','created')) AS pending_transactions
		FROM billing_orders bo
		JOIN tenants t ON t.id = bo.tenant_id
		%s`, where)

	var row revenueReportRow
	if err := r.db.GetContext(ctx, &row, query, args...); err != nil {
		return nil, err
	}
	return map[string]any{
		"revenue":              row.Revenue,
		"pending_cashflow":     row.PendingCashflow,
		"transactions":         row.Transactions,
		"paid_transactions":    row.PaidTransactions,
		"pending_transactions": row.PendingTransactions,
	}, nil
}

func (r *Repository) RevenueByTenant(ctx context.Context, start, end *time.Time) ([]map[string]any, error) {
	where := "WHERE 1=1"
	args := []any{}
	if start != nil {
		where += fmt.Sprintf(" AND bo.created_at >= $%d", len(args)+1)
		args = append(args, *start)
	}
	if end != nil {
		where += fmt.Sprintf(" AND bo.created_at <= $%d", len(args)+1)
		args = append(args, *end)
	}

	query := fmt.Sprintf(`
		SELECT
			t.id::text AS tenant_id,
			t.slug AS tenant_slug,
			t.name AS tenant_name,
			COALESCE(u.name, '-') AS owner_name,
			COALESCE(u.email, '-') AS owner_email,
			COALESCE(SUM(CASE WHEN bo.status IN ('settlement','capture','paid') THEN bo.amount ELSE 0 END), 0) AS revenue,
			COUNT(*) FILTER (WHERE bo.status IN ('settlement','capture','paid')) AS paid_orders,
			COUNT(*) FILTER (WHERE bo.status IN ('pending','created')) AS pending_orders
		FROM billing_orders bo
		JOIN tenants t ON t.id = bo.tenant_id
		LEFT JOIN users u ON u.tenant_id = t.id AND u.role = 'owner'
		%s
		GROUP BY t.id, t.slug, t.name, u.name, u.email
		ORDER BY revenue DESC`, where)

	rows, err := r.db.QueryxContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, err
		}
		result = append(result, normalizeRow(row))
	}
	return result, nil
}

func (r *Repository) RevenueTimeseries(ctx context.Context, tenantSlug, interval string, start, end *time.Time) ([]map[string]any, error) {
	if interval != "week" && interval != "month" {
		interval = "month"
	}

	where := "WHERE 1=1"
	args := []any{}
	if tenantSlug != "" {
		where += " AND t.slug = $1"
		args = append(args, tenantSlug)
	}
	if start != nil {
		where += fmt.Sprintf(" AND bo.created_at >= $%d", len(args)+1)
		args = append(args, *start)
	}
	if end != nil {
		where += fmt.Sprintf(" AND bo.created_at <= $%d", len(args)+1)
		args = append(args, *end)
	}

	query := fmt.Sprintf(`
		SELECT
			to_char(date_trunc('%s', bo.created_at), 'YYYY-MM-DD') AS period,
			COALESCE(SUM(CASE WHEN bo.status IN ('settlement','capture','paid') THEN bo.amount ELSE 0 END), 0) AS revenue,
			COALESCE(SUM(CASE WHEN bo.status IN ('pending','created') THEN bo.amount ELSE 0 END), 0) AS cashflow,
			COUNT(*) AS orders
		FROM billing_orders bo
		JOIN tenants t ON t.id = bo.tenant_id
		%s
		GROUP BY date_trunc('%s', bo.created_at)
		ORDER BY date_trunc('%s', bo.created_at) ASC`, interval, where, interval, interval)

	rows, err := r.db.QueryxContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, err
		}
		result = append(result, normalizeRow(row))
	}
	return result, nil
}

func (r *Repository) RevenueCSV(ctx context.Context, tenantSlug string, start, end *time.Time) (string, error) {
	where := "WHERE 1=1"
	args := []any{}
	if tenantSlug != "" {
		where += " AND t.slug = $1"
		args = append(args, tenantSlug)
	}
	if start != nil {
		where += fmt.Sprintf(" AND bo.created_at >= $%d", len(args)+1)
		args = append(args, *start)
	}
	if end != nil {
		where += fmt.Sprintf(" AND bo.created_at <= $%d", len(args)+1)
		args = append(args, *end)
	}

	query := fmt.Sprintf(`
		SELECT
			bo.order_id,
			t.slug AS tenant_slug,
			t.name AS tenant_name,
			bo.plan,
			bo.billing_interval,
			bo.amount,
			bo.currency,
			bo.status,
			bo.created_at
		FROM billing_orders bo
		JOIN tenants t ON t.id = bo.tenant_id
		%s
		ORDER BY bo.created_at DESC`, where)

	rows, err := r.db.QueryxContext(ctx, query, args...)
	if err != nil {
		return "", err
	}
	defer rows.Close()

	var b strings.Builder
	b.WriteString("order_id,tenant_slug,tenant_name,plan,billing_interval,amount,currency,status,created_at\n")
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return "", err
		}
		row = normalizeRow(row)
		fmt.Fprintf(&b, "%v,%v,%v,%v,%v,%v,%v,%v,%v\n",
			row["order_id"], row["tenant_slug"], row["tenant_name"], row["plan"], row["billing_interval"],
			row["amount"], row["currency"], row["status"], row["created_at"])
	}
	return b.String(), nil
}

func (r *Repository) ListReferralWithdrawals(ctx context.Context, status string) ([]map[string]any, error) {
	query := `
		SELECT
			r.id::text,
			r.tenant_id::text,
			t.name AS tenant_name,
			t.slug AS tenant_slug,
			r.amount,
			r.status,
			r.note,
			r.requested_by_user_id::text,
			r.reviewed_by_user_id::text,
			r.reviewed_at,
			r.paid_at,
			r.created_at,
			r.updated_at
		FROM referral_withdrawal_requests r
		JOIN tenants t ON t.id = r.tenant_id`
	args := []any{}
	if strings.TrimSpace(status) != "" {
		query += " WHERE r.status = $1"
		args = append(args, status)
	}
	query += " ORDER BY r.created_at DESC LIMIT 200"

	rows, err := r.db.QueryxContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, err
		}
		result = append(result, normalizeRow(row))
	}
	return result, nil
}

func (r *Repository) UpdateReferralWithdrawalStatus(ctx context.Context, withdrawalID string, status string) error {
	status = strings.ToLower(strings.TrimSpace(status))
	switch status {
	case "approved", "rejected", "paid":
	default:
		return fmt.Errorf("status tidak valid")
	}

	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var tenantID string
	if err := tx.GetContext(ctx, &tenantID, `
		SELECT tenant_id::text
		FROM referral_withdrawal_requests
		WHERE id::text = $1`, withdrawalID); err != nil {
		return err
	}

	_, err = tx.ExecContext(ctx, `
		UPDATE referral_withdrawal_requests
		SET status = $2,
			reviewed_at = CASE WHEN $2 IN ('approved', 'rejected', 'paid') THEN NOW() ELSE reviewed_at END,
			paid_at = CASE WHEN $2 = 'paid' THEN NOW() ELSE paid_at END,
			updated_at = NOW()
		WHERE id::text = $1`,
		withdrawalID, status,
	)
	if err != nil {
		return err
	}

	rewardStatus := "withdrawn"
	if status == "rejected" {
		rewardStatus = "available"
	}
	_, err = tx.ExecContext(ctx, `
		UPDATE referral_rewards
		SET status = $2,
			paid_at = CASE WHEN $2 = 'withdrawn' THEN NOW() ELSE paid_at END,
			updated_at = NOW()
		WHERE referrer_tenant_id::text = $1
			AND status = 'pending'`,
		tenantID, rewardStatus,
	)
	if err != nil {
		return err
	}

	return tx.Commit()
}

func (r *Repository) ListEmailLogs(ctx context.Context, page, pageSize int, eventKey, status, query string) ([]map[string]any, int, error) {
	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 || pageSize > 200 {
		pageSize = 25
	}
	offset := (page - 1) * pageSize

	whereParts := []string{"1=1"}
	args := []any{}

	if eventKey = strings.TrimSpace(eventKey); eventKey != "" {
		args = append(args, eventKey)
		whereParts = append(whereParts, fmt.Sprintf("event_key = $%d", len(args)))
	}
	if status = strings.TrimSpace(status); status != "" {
		args = append(args, status)
		whereParts = append(whereParts, fmt.Sprintf("status = $%d", len(args)))
	}
	if query = strings.TrimSpace(query); query != "" {
		args = append(args, "%"+strings.ToLower(query)+"%")
		whereParts = append(whereParts, fmt.Sprintf(`(
			LOWER(recipient) LIKE $%d OR
			LOWER(subject) LIKE $%d OR
			LOWER(event_key) LIKE $%d OR
			LOWER(source) LIKE $%d
		)`, len(args), len(args), len(args), len(args)))
	}

	where := strings.Join(whereParts, " AND ")
	args = append(args, pageSize, offset)
	limitArg := len(args) - 1
	offsetArg := len(args)

	querySQL := fmt.Sprintf(`
		SELECT
			id::text,
			provider,
			provider_message_id,
			source,
			event_key,
			template_key,
			recipient,
			subject,
			status,
			error_message,
			request_payload,
			tags,
			sent_at,
			created_at,
			updated_at
		FROM platform_email_logs
		WHERE %s
		ORDER BY created_at DESC
		LIMIT $%d OFFSET $%d`, where, limitArg, offsetArg)

	rows, err := r.db.QueryxContext(ctx, querySQL, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	var result []map[string]any
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, 0, err
		}
		result = append(result, normalizeRow(row))
	}

	countSQL := fmt.Sprintf(`SELECT COUNT(*) FROM platform_email_logs WHERE %s`, where)
	countArgs := []any{}
	if len(args) > 2 {
		countArgs = args[:len(args)-2]
	}
	var total int
	if err := r.db.GetContext(ctx, &total, countSQL, countArgs...); err != nil {
		return nil, 0, err
	}
	return result, total, nil
}

func (r *Repository) GetEmailLog(ctx context.Context, id string) (map[string]any, error) {
	rows, err := r.db.QueryxContext(ctx, `
		SELECT
			id::text,
			provider,
			provider_message_id,
			source,
			event_key,
			template_key,
			recipient,
			subject,
			status,
			error_message,
			request_payload,
			tags,
			sent_at,
			created_at,
			updated_at
		FROM platform_email_logs
		WHERE id::text = $1
		LIMIT 1`, strings.TrimSpace(id))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		return map[string]any{}, nil
	}
	row := map[string]any{}
	if err := rows.MapScan(row); err != nil {
		return nil, err
	}
	return normalizeRow(row), nil
}

func mustJSON(value any) string {
	raw, err := json.Marshal(value)
	if err != nil {
		return "{}"
	}
	return string(raw)
}

// =============================================================================
// PLAN PRICING - harga langganan (bulanan/tahunan) tersimpan di
// platform_feature_settings key 'plan_pricing'. Admin bisa ubah tanpa deploy.
// =============================================================================

// PlanPricingEntry = harga satu paket untuk kedua interval (dalam Rupiah penuh).
type PlanPricingEntry struct {
	Monthly int64 `json:"monthly"`
	Annual  int64 `json:"annual"`
}

// PlanPricing memetakan nama paket -> harga. mis. {"starter": {...}, "pro": {...}}
type PlanPricing struct {
	Plans     map[string]PlanPricingEntry `json:"plans"`
	UpdatedAt time.Time                   `json:"updated_at"`
}

// DefaultPlanPricing = fallback bila belum pernah di-set. WAJIB sama dengan
// billing.priceFor (harga yang benar-benar ditagih) dan referral.MonthPriceRange.
func DefaultPlanPricing() map[string]PlanPricingEntry {
	return map[string]PlanPricingEntry{
		"starter": {Monthly: 99000, Annual: 900000},
		"pro":     {Monthly: 199000, Annual: 2100000},
	}
}

func (r *Repository) GetPlanPricing(ctx context.Context) (*PlanPricing, error) {
	var row struct {
		ValueJSON json.RawMessage `db:"value_json"`
		UpdatedAt time.Time       `db:"updated_at"`
	}
	err := r.db.GetContext(ctx, &row, `
		SELECT value_json, updated_at
		FROM platform_feature_settings
		WHERE key = 'plan_pricing'
		LIMIT 1`)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return &PlanPricing{Plans: DefaultPlanPricing()}, nil
		}
		return nil, err
	}
	var payload struct {
		Plans map[string]PlanPricingEntry `json:"plans"`
	}
	_ = json.Unmarshal(row.ValueJSON, &payload)
	if len(payload.Plans) == 0 {
		payload.Plans = DefaultPlanPricing()
	}
	return &PlanPricing{Plans: payload.Plans, UpdatedAt: row.UpdatedAt}, nil
}

func (r *Repository) UpdatePlanPricing(ctx context.Context, plans map[string]PlanPricingEntry) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ('plan_pricing', jsonb_build_object('plans', $1::jsonb), NOW())
		ON CONFLICT (key)
		DO UPDATE SET
			value_json = jsonb_build_object('plans', $1::jsonb),
			updated_at = NOW()`,
		mustJSON(plans),
	)
	return err
}

// =============================================================================
// BILLING LIFECYCLE - durasi trial & ambang eskalasi grace (period/phase).
// Disimpan di platform_feature_settings key 'billing_lifecycle'.
// =============================================================================

type BillingLifecycle struct {
	TrialDays        int       `json:"trial_days"`
	GraceFrictionDay int       `json:"grace_friction_day"`
	GraceLockDay     int       `json:"grace_lock_day"`
	UpdatedAt        time.Time `json:"updated_at"`
}

func (r *Repository) GetBillingLifecycle(ctx context.Context) (*BillingLifecycle, error) {
	// Default = nilai runtime access (yang sudah menyerap env), agar admin melihat
	// nilai efektif saat belum pernah disimpan.
	def := BillingLifecycle{TrialDays: access.TrialDays()}
	def.GraceFrictionDay, def.GraceLockDay = access.GraceThresholds()

	var row struct {
		ValueJSON json.RawMessage `db:"value_json"`
		UpdatedAt time.Time       `db:"updated_at"`
	}
	err := r.db.GetContext(ctx, &row, `
		SELECT value_json, updated_at
		FROM platform_feature_settings
		WHERE key = 'billing_lifecycle'
		LIMIT 1`)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return &def, nil
		}
		return nil, err
	}
	var payload BillingLifecycle
	_ = json.Unmarshal(row.ValueJSON, &payload)
	if payload.TrialDays < 1 {
		payload.TrialDays = def.TrialDays
	}
	if payload.GraceFrictionDay < 1 || payload.GraceLockDay <= payload.GraceFrictionDay {
		payload.GraceFrictionDay = def.GraceFrictionDay
		payload.GraceLockDay = def.GraceLockDay
	}
	payload.UpdatedAt = row.UpdatedAt
	return &payload, nil
}

func (r *Repository) UpdateBillingLifecycle(ctx context.Context, cfg BillingLifecycle) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ('billing_lifecycle', $1::jsonb, NOW())
		ON CONFLICT (key)
		DO UPDATE SET value_json = $1::jsonb, updated_at = NOW()`,
		mustJSON(map[string]int{
			"trial_days":         cfg.TrialDays,
			"grace_friction_day": cfg.GraceFrictionDay,
			"grace_lock_day":     cfg.GraceLockDay,
		}),
	)
	return err
}

// =============================================================================
// OTP LOGS - audit pengiriman OTP (metadata saja, tanpa kode).
// =============================================================================

type OtpLog struct {
	ID           string    `db:"id" json:"id"`
	Channel      string    `db:"channel" json:"channel"`
	Scope        string    `db:"scope" json:"scope"`
	Phone        string    `db:"phone" json:"phone"`
	Recipient    string    `db:"recipient" json:"recipient"`
	Status       string    `db:"status" json:"status"`
	ErrorMessage string    `db:"error_message" json:"error_message"`
	CreatedAt    time.Time `db:"created_at" json:"created_at"`
}

type CreateOtpLogInput struct {
	Channel      string
	Scope        string
	Phone        string
	Recipient    string
	Status       string
	ErrorMessage string
}

func (r *Repository) CreateOtpLog(ctx context.Context, in CreateOtpLogInput) error {
	channel := strings.TrimSpace(in.Channel)
	if channel == "" {
		channel = "whatsapp"
	}
	status := strings.TrimSpace(in.Status)
	if status == "" {
		status = "sent"
	}
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO otp_logs (channel, scope, phone, recipient, status, error_message)
		VALUES ($1, $2, $3, $4, $5, $6)`,
		channel, strings.TrimSpace(in.Scope), strings.TrimSpace(in.Phone),
		strings.TrimSpace(in.Recipient), status, strings.TrimSpace(in.ErrorMessage),
	)
	return err
}

// ListOtpLogs mengembalikan halaman log OTP + total. status "" = semua.
func (r *Repository) ListOtpLogs(ctx context.Context, status, q string, page, pageSize int) ([]OtpLog, int, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 200 {
		pageSize = 25
	}
	where := "WHERE 1=1"
	args := []any{}
	i := 1
	if s := strings.TrimSpace(status); s != "" && s != "all" {
		where += fmt.Sprintf(" AND status = $%d", i)
		args = append(args, s)
		i++
	}
	if term := strings.TrimSpace(q); term != "" {
		where += fmt.Sprintf(" AND (phone ILIKE $%d OR recipient ILIKE $%d)", i, i)
		args = append(args, "%"+term+"%")
		i++
	}
	var total int
	if err := r.db.GetContext(ctx, &total, `SELECT COUNT(*) FROM otp_logs `+where, args...); err != nil {
		return nil, 0, err
	}
	args = append(args, pageSize, (page-1)*pageSize)
	list := []OtpLog{}
	query := fmt.Sprintf(`
		SELECT id::text, channel, scope, phone, recipient, status, error_message, created_at
		FROM otp_logs %s
		ORDER BY created_at DESC
		LIMIT $%d OFFSET $%d`, where, i, i+1)
	if err := r.db.SelectContext(ctx, &list, query, args...); err != nil {
		return nil, 0, err
	}
	return list, total, nil
}

// =============================================================================
// BROADCAST TARGETS - daftar id untuk kirim notifikasi massal.
// =============================================================================

// ListActiveTenantIDs mengembalikan id tenant yang tidak suspended.
func (r *Repository) ListActiveTenantIDs(ctx context.Context) ([]string, error) {
	ids := []string{}
	err := r.db.SelectContext(ctx, &ids, `
		SELECT id::text FROM tenants
		WHERE COALESCE(subscription_status,'') <> 'suspended'`)
	return ids, err
}

// ListCustomerIDs mengembalikan id customer; bila tenantID != "" difilter per tenant.
func (r *Repository) ListCustomerIDs(ctx context.Context, tenantID string) ([]string, error) {
	ids := []string{}
	var err error
	if strings.TrimSpace(tenantID) != "" {
		err = r.db.SelectContext(ctx, &ids, `SELECT id::text FROM customers WHERE tenant_id = $1`, tenantID)
	} else {
		err = r.db.SelectContext(ctx, &ids, `SELECT id::text FROM customers`)
	}
	return ids, err
}

// =============================================================================
// APP VERSION - kontrol update (soft/force) di platform_feature_settings key
// 'app_version'. App mobile cek build number-nya vs latest/min per platform.
// =============================================================================

// AppPlatformVersion menyimpan version (semver) DAN build number. App
// membandingkan sebagai tuple: version dulu, build sebagai tiebreaker saat
// version sama. Field kosong/0 = dimensi itu diabaikan. Ini memungkinkan
// pakai build number saja (version tetap "1.0.1", naikkan build) sekarang,
// lalu beralih ke version saat iOS memaksa naik CFBundleShortVersionString.
type AppPlatformVersion struct {
	LatestVersion string `json:"latest_version"` // mis. "1.0.2" (kosong = abaikan)
	MinVersion    string `json:"min_version"`    // versi minimum wajib
	LatestBuild   int    `json:"latest_build"`   // build terbaru (0 = abaikan)
	MinBuild      int    `json:"min_build"`      // build minimum wajib
	StoreURL      string `json:"store_url"`
}

type AppVersionConfig struct {
	Android   AppPlatformVersion `json:"android"`
	IOS       AppPlatformVersion `json:"ios"`
	Message   string             `json:"message"`
	UpdatedAt time.Time          `json:"updated_at"`
}

func defaultAppVersionConfig() AppVersionConfig {
	return AppVersionConfig{
		Android: AppPlatformVersion{
			StoreURL: "https://play.google.com/store/apps/details?id=id.bookinaja.app",
		},
		IOS:     AppPlatformVersion{},
		Message: "Versi baru Bookinaja tersedia dengan perbaikan & fitur terbaru.",
	}
}

func (r *Repository) GetAppVersionConfig(ctx context.Context) (*AppVersionConfig, error) {
	var row struct {
		ValueJSON json.RawMessage `db:"value_json"`
		UpdatedAt time.Time       `db:"updated_at"`
	}
	err := r.db.GetContext(ctx, &row, `
		SELECT value_json, updated_at
		FROM platform_feature_settings
		WHERE key = 'app_version'
		LIMIT 1`)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			cfg := defaultAppVersionConfig()
			return &cfg, nil
		}
		return nil, err
	}
	cfg := defaultAppVersionConfig()
	_ = json.Unmarshal(row.ValueJSON, &cfg)
	cfg.UpdatedAt = row.UpdatedAt
	return &cfg, nil
}

func (r *Repository) UpdateAppVersionConfig(ctx context.Context, cfg AppVersionConfig) error {
	payload := map[string]any{
		"android": cfg.Android,
		"ios":     cfg.IOS,
		"message": strings.TrimSpace(cfg.Message),
	}
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ('app_version', $1::jsonb, NOW())
		ON CONFLICT (key)
		DO UPDATE SET value_json = $1::jsonb, updated_at = NOW()`,
		mustJSON(payload),
	)
	return err
}

// UnarchiveTenant memulihkan workspace yg diarsipkan owner (tetap unpublished;
// owner mempublikasikan ulang sendiri).
func (r *Repository) UnarchiveTenant(ctx context.Context, tenantID uuid.UUID) error {
	res, err := r.db.ExecContext(ctx,
		`UPDATE workspaces SET archived_at = NULL, updated_at = NOW() WHERE tenant_id = $1 AND archived_at IS NOT NULL`, tenantID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return fmt.Errorf("workspace tidak diarsipkan")
	}
	return nil
}

// SetTenantPeriodEnd mengubah tanggal berakhir langganan (perpanjang/koreksi
// manual oleh admin platform). Paket & status tetap; tenant Free ditolak (tak
// punya masa langganan). Status yg sudah lewat/inactive pada paket berbayar
// dihidupkan lagi jadi active bila tanggal baru di masa depan.
func (r *Repository) SetTenantPeriodEnd(ctx context.Context, tenantID uuid.UUID, end time.Time) error {
	res, err := r.db.ExecContext(ctx, `
		UPDATE tenants
		SET subscription_current_period_end = $2,
			subscription_current_period_start = COALESCE(subscription_current_period_start, NOW()),
			subscription_status = CASE
				WHEN subscription_status IN ('trial', 'suspended') THEN subscription_status
				WHEN $2 > NOW() THEN 'active'
				ELSE subscription_status
			END
		WHERE id = $1 AND plan <> 'free'`, tenantID, end)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("tenant tidak ditemukan atau masih paket Free, ubah paket dulu")
	}
	return nil
}

// LogPlatformSubscriptionChange mencatat perubahan langganan oleh admin platform
// ke tenant_audit_logs (actor_user_id NULL; identitas admin di metadata).
func (r *Repository) LogPlatformSubscriptionChange(ctx context.Context, tenantID uuid.UUID, action string, meta map[string]any) {
	raw, _ := json.Marshal(meta)
	_, _ = r.db.ExecContext(ctx, `
		INSERT INTO tenant_audit_logs (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata, created_at)
		VALUES ($1, $2, NULL, $3, 'subscription', NULL, $4, NOW())`,
		uuid.New(), tenantID, action, raw)
}

// TenantSubscriptionHistory = order langganan (billing_orders) + perubahan
// manual admin platform, masing-masing terbaru dulu.
func (r *Repository) TenantSubscriptionHistory(ctx context.Context, tenantID uuid.UUID) (map[string]any, error) {
	orders := []map[string]any{}
	rows, err := r.db.QueryxContext(ctx, `
		SELECT order_id, plan, billing_interval, amount, status,
			COALESCE(payment_method, 'gateway') AS payment_method,
			COALESCE(midtrans_payment_type, '') AS payment_type,
			created_at, updated_at, reviewed_at
		FROM billing_orders WHERE tenant_id = $1
		ORDER BY created_at DESC LIMIT 100`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		m := map[string]any{}
		if err := rows.MapScan(m); err != nil {
			return nil, err
		}
		orders = append(orders, normalizeRow(m))
	}
	changes := []map[string]any{}
	crow, err := r.db.QueryxContext(ctx, `
		SELECT action, metadata, created_at FROM tenant_audit_logs
		WHERE tenant_id = $1 AND action LIKE 'platform_subscription_%'
		ORDER BY created_at DESC LIMIT 100`, tenantID)
	if err != nil {
		return nil, err
	}
	defer crow.Close()
	for crow.Next() {
		var action string
		var meta []byte
		var at time.Time
		if err := crow.Scan(&action, &meta, &at); err != nil {
			return nil, err
		}
		var md map[string]any
		_ = json.Unmarshal(meta, &md)
		changes = append(changes, map[string]any{"action": action, "metadata": md, "created_at": at})
	}
	return map[string]any{"orders": orders, "admin_changes": changes}, nil
}

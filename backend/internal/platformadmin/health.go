package platformadmin

import (
	"context"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

// Kesehatan tenant (stickiness) untuk platform admin.
//
// "Transaksi" = booking + order POS yang tidak dihapus & tidak dibatalkan,
// dihitung pada tanggal DIBUAT (bukan jadwal sesi) di zona waktu tenant.
// Staf aktif = user tenant yang tercatat sebagai aktor di tenant_audit_logs
// atau booking_events.

const tenantHealthSQL = `
WITH tz AS (
	SELECT id, COALESCE(NULLIF(timezone, ''), 'Asia/Jakarta') AS tz FROM tenants
), tx AS (
	SELECT b.tenant_id, b.created_at FROM bookings b
	WHERE b.deleted_at IS NULL AND b.status <> 'cancelled' AND b.created_at >= NOW() - INTERVAL '28 days'
	UNION ALL
	SELECT so.tenant_id, so.created_at FROM sales_orders so
	WHERE so.deleted_at IS NULL AND so.status NOT IN ('cancelled', 'open') AND so.created_at >= NOW() - INTERVAL '28 days'
), agg AS (
	SELECT x.tenant_id,
		COUNT(*) FILTER (WHERE x.created_at >= NOW() - INTERVAL '7 days') AS tx_7d,
		COUNT(*) FILTER (WHERE x.created_at >= NOW() - INTERVAL '14 days' AND x.created_at < NOW() - INTERVAL '7 days') AS tx_prev_7d,
		COUNT(*) AS tx_28d,
		COUNT(DISTINCT (x.created_at AT TIME ZONE tz.tz)::date) FILTER (WHERE x.created_at >= NOW() - INTERVAL '14 days') AS active_days_14
	FROM tx x JOIN tz ON tz.id = x.tenant_id
	GROUP BY x.tenant_id
), actors AS (
	SELECT tenant_id, actor_user_id, created_at FROM tenant_audit_logs
	WHERE actor_user_id IS NOT NULL AND created_at >= NOW() - INTERVAL '7 days'
	UNION ALL
	SELECT tenant_id, actor_user_id, created_at FROM booking_events
	WHERE actor_user_id IS NOT NULL AND created_at >= NOW() - INTERVAL '7 days'
), staff AS (
	SELECT tenant_id, COUNT(DISTINCT actor_user_id) AS active_staff_7d FROM actors GROUP BY tenant_id
), base AS (
	SELECT
		t.id::text AS id,
		t.name,
		t.slug,
		t.plan,
		CASE
			WHEN t.subscription_status = 'active' AND (t.subscription_current_period_end IS NULL OR t.subscription_current_period_end > NOW()) THEN 'active'
			WHEN t.subscription_status = 'trial' AND t.subscription_current_period_end > NOW() THEN 'trial'
			WHEN t.subscription_status = 'suspended' THEN 'suspended'
			ELSE 'inactive'
		END AS subscription_state,
		COALESCE(NULLIF(t.booking_form_config->>'app_mode', ''), 'booking_pos') AS app_mode,
		t.created_at,
		GREATEST(0, EXTRACT(DAY FROM NOW() - t.created_at))::int AS age_days,
		ws.archived_at,
		(SELECT u.name FROM users u WHERE u.tenant_id = t.id AND u.role = 'owner' AND u.deleted_at IS NULL LIMIT 1) AS owner_name,
		(SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND u.deleted_at IS NULL) AS staff_count,
		COALESCE(st.active_staff_7d, 0) AS active_staff_7d,
		COALESCE(a.tx_7d, 0) AS tx_7d,
		COALESCE(a.tx_prev_7d, 0) AS tx_prev_7d,
		COALESCE(a.tx_28d, 0) AS tx_28d,
		COALESCE(a.active_days_14, 0) AS active_days_14,
		LEAST(14, GREATEST(1, EXTRACT(DAY FROM NOW() - t.created_at)::int + 1)) AS window_days_14,
		GREATEST(
			(SELECT MAX(b.created_at) FROM bookings b WHERE b.tenant_id = t.id AND b.deleted_at IS NULL),
			(SELECT MAX(so.created_at) FROM sales_orders so WHERE so.tenant_id = t.id AND so.deleted_at IS NULL)
		) AS last_activity_at
	FROM tenants t
	LEFT JOIN agg a ON a.tenant_id = t.id
	LEFT JOIN staff st ON st.tenant_id = t.id
	LEFT JOIN LATERAL (SELECT w.archived_at FROM workspaces w WHERE w.tenant_id = t.id LIMIT 1) ws ON true
	WHERE NOT t.is_demo
)
SELECT base.*,
	CASE
		WHEN last_activity_at IS NULL THEN 'belum_pakai'
		WHEN last_activity_at < NOW() - INTERVAL '14 days' THEN 'tidur'
		WHEN last_activity_at < NOW() - INTERVAL '7 days' THEN 'pasif'
		WHEN tx_prev_7d >= 5 AND tx_7d * 2 < tx_prev_7d THEN 'menurun'
		WHEN active_days_14::numeric / window_days_14 >= 0.6 AND tx_7d >= 5 THEN 'sticky'
		ELSE 'aktif'
	END AS health
FROM base
ORDER BY tx_7d DESC, last_activity_at DESC NULLS LAST`

// ListTenantHealth mengembalikan sinyal stickiness untuk semua tenant.
func (r *Repository) ListTenantHealth(ctx context.Context) ([]map[string]any, error) {
	rows, err := r.db.QueryxContext(ctx, tenantHealthSQL)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []map[string]any{}
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, err
		}
		result = append(result, normalizeRow(row))
	}
	return result, rows.Err()
}

const tenantInsightSQL = `
WITH tc AS (
	SELECT id, COALESCE(NULLIF(timezone, ''), 'Asia/Jakarta') AS tz, created_at FROM tenants WHERE id::text = $1
), bounds AS (
	SELECT tc.id, tc.tz, tc.created_at,
		(date_trunc('day', NOW() AT TIME ZONE tc.tz) AT TIME ZONE tc.tz) AS today_start
	FROM tc
), periods AS (
	SELECT 'today' AS key, b.today_start AS start_at, NOW() AS end_at FROM bounds b
	UNION ALL SELECT 'd7', NOW() - INTERVAL '7 days', NOW() FROM bounds
	UNION ALL SELECT 'prev7', NOW() - INTERVAL '14 days', NOW() - INTERVAL '7 days' FROM bounds
	UNION ALL SELECT 'd30', NOW() - INTERVAL '30 days', NOW() FROM bounds
), bk AS (
	SELECT p.key,
		COUNT(bo.id) FILTER (WHERE bo.deleted_at IS NULL) AS bookings,
		COUNT(bo.id) FILTER (WHERE bo.deleted_at IS NULL AND bo.status = 'cancelled') AS bookings_cancelled,
		COUNT(bo.id) FILTER (WHERE bo.deleted_at IS NOT NULL) AS bookings_deleted,
		COALESCE(SUM(bo.grand_total) FILTER (WHERE bo.deleted_at IS NULL AND bo.status <> 'cancelled'), 0) AS booking_value,
		COALESCE(SUM(bo.paid_amount) FILTER (WHERE bo.deleted_at IS NULL AND bo.status <> 'cancelled'), 0) AS booking_paid,
		COUNT(DISTINCT bo.customer_id) FILTER (WHERE bo.deleted_at IS NULL AND bo.status <> 'cancelled') AS customers
	FROM periods p
	LEFT JOIN bookings bo ON bo.tenant_id::text = $1
		AND bo.created_at >= p.start_at AND bo.created_at < p.end_at
	GROUP BY p.key
), pos AS (
	SELECT p.key,
		COUNT(so.id) AS pos_orders,
		COALESCE(SUM(so.paid_amount), 0) AS pos_paid
	FROM periods p
	LEFT JOIN sales_orders so ON so.tenant_id::text = $1 AND so.deleted_at IS NULL
		AND so.status NOT IN ('cancelled', 'open')
		AND so.created_at >= p.start_at AND so.created_at < p.end_at
	GROUP BY p.key
), days AS (
	SELECT p.key, COUNT(DISTINCT (x.created_at AT TIME ZONE (SELECT tz FROM bounds))::date) AS active_days
	FROM periods p
	LEFT JOIN (
		SELECT created_at FROM bookings WHERE tenant_id::text = $1 AND deleted_at IS NULL AND status <> 'cancelled'
		UNION ALL
		SELECT created_at FROM sales_orders WHERE tenant_id::text = $1 AND deleted_at IS NULL AND status NOT IN ('cancelled', 'open')
	) x ON x.created_at >= p.start_at AND x.created_at < p.end_at
	GROUP BY p.key
)
SELECT bk.key, bk.bookings, bk.bookings_cancelled, bk.bookings_deleted, bk.booking_value, bk.customers,
	pos.pos_orders, bk.booking_paid + pos.pos_paid AS revenue_paid,
	bk.bookings - bk.bookings_cancelled + pos.pos_orders AS transactions,
	days.active_days
FROM bk JOIN pos USING (key) JOIN days USING (key)`

const tenantInsightSourceSQL = `
SELECT
	-- Sebelum 2026-11-18 event booking.created selalu ber-actor 'customer' tanpa
	-- nama (termasuk booking yg diinput admin) → tak bisa dibedakan: 'unknown'.
	CASE
		WHEN be.actor_type = 'admin' THEN 'admin'
		WHEN be.actor_type = 'customer' AND NULLIF(TRIM(COALESCE(be.actor_name, '')), '') IS NOT NULL THEN 'online'
		ELSE 'unknown'
	END AS source,
	COUNT(*) AS bookings
FROM booking_events be
WHERE be.tenant_id::text = $1 AND be.event_type = 'booking.created'
  AND be.created_at >= NOW() - INTERVAL '30 days'
GROUP BY 1`

const tenantInsightStaffSQL = `
WITH acts AS (
	SELECT actor_user_id, created_at FROM tenant_audit_logs
	WHERE tenant_id::text = $1 AND actor_user_id IS NOT NULL AND created_at >= NOW() - INTERVAL '30 days'
	UNION ALL
	SELECT actor_user_id, created_at FROM booking_events
	WHERE tenant_id::text = $1 AND actor_user_id IS NOT NULL AND created_at >= NOW() - INTERVAL '30 days'
)
SELECT u.id::text AS id, u.name, u.role,
	COUNT(a.created_at) FILTER (WHERE a.created_at >= NOW() - INTERVAL '7 days') AS actions_7d,
	COUNT(a.created_at) AS actions_30d,
	MAX(a.created_at) AS last_active_at
FROM users u
LEFT JOIN acts a ON a.actor_user_id = u.id
WHERE u.tenant_id::text = $1 AND u.deleted_at IS NULL
GROUP BY u.id, u.name, u.role
ORDER BY actions_7d DESC, actions_30d DESC, u.name`

func (r *Repository) queryMaps(ctx context.Context, q string, args ...any) ([]map[string]any, error) {
	rows, err := r.db.QueryxContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []map[string]any{}
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, err
		}
		result = append(result, normalizeRow(row))
	}
	return result, rows.Err()
}

// GetTenantInsight merangkum periode (hari ini / 7 hari / 7 hari sebelumnya /
// 30 hari), jalur booking (online vs admin) & aktivitas staf satu tenant.
func (r *Repository) GetTenantInsight(ctx context.Context, tenantID string) (map[string]any, error) {
	periodRows, err := r.queryMaps(ctx, tenantInsightSQL, tenantID)
	if err != nil {
		return nil, err
	}
	periods := map[string]any{}
	for _, row := range periodRows {
		if key, ok := row["key"].(string); ok {
			periods[key] = row
		}
	}
	sourceRows, err := r.queryMaps(ctx, tenantInsightSourceSQL, tenantID)
	if err != nil {
		return nil, err
	}
	sources := map[string]any{"online": int64(0), "admin": int64(0), "unknown": int64(0)}
	for _, row := range sourceRows {
		if key, ok := row["source"].(string); ok {
			sources[key] = row["bookings"]
		}
	}
	staff, err := r.queryMaps(ctx, tenantInsightStaffSQL, tenantID)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"periods":         periods,
		"booking_sources": sources,
		"staff":           staff,
	}, nil
}

func (h *Handler) TenantHealth(c *gin.Context) {
	data, err := h.repo.ListTenantHealth(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

func (h *Handler) TenantInsight(c *gin.Context) {
	tenantID := strings.TrimSpace(c.Param("tenant_id"))
	if tenantID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id wajib diisi"})
		return
	}
	data, err := h.repo.GetTenantInsight(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, data)
}

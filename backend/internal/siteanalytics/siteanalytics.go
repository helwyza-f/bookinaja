// Package siteanalytics mencatat kunjungan website publik tenant dan menyajikan
// funnel untuk owner: kunjungan → buka halaman booking → mulai isi form →
// booking terkirim, plus sumber pengunjung & tren harian.
package siteanalytics

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// Urutan tahap funnel; nilai event_type yang diterima endpoint publik.
var funnelStages = []string{"page_view", "booking_view", "booking_start", "booking_submit"}

var validEvents = map[string]bool{
	"page_view": true, "booking_view": true, "booking_start": true, "booking_submit": true,
}

type Handler struct{ db *sqlx.DB }

func NewHandler(db *sqlx.DB) *Handler { return &Handler{db: db} }

type trackReq struct {
	TenantID  string `json:"tenant_id"`
	Slug      string `json:"slug"`
	Event     string `json:"event"`
	SessionID string `json:"session_id"`
	Path      string `json:"path"`
	Referrer  string `json:"referrer"`
	UTMSource string `json:"utm_source"`
}

// classifySource memetakan referrer/utm ke kanal yang mudah dipahami owner.
func classifySource(referrer, utm string) string {
	if s := strings.ToLower(strings.TrimSpace(utm)); s != "" {
		switch {
		case strings.Contains(s, "ig") || strings.Contains(s, "instagram"):
			return "instagram"
		case strings.Contains(s, "wa") || strings.Contains(s, "whatsapp"):
			return "whatsapp"
		case strings.Contains(s, "tiktok"):
			return "tiktok"
		case strings.Contains(s, "google"):
			return "google"
		case strings.Contains(s, "facebook") || s == "fb":
			return "facebook"
		}
		return "lainnya"
	}
	if referrer == "" {
		return "langsung"
	}
	u, err := url.Parse(referrer)
	if err != nil || u.Host == "" {
		return "langsung"
	}
	h := strings.ToLower(u.Host)
	switch {
	case strings.Contains(h, "instagram."):
		return "instagram"
	case strings.Contains(h, "whatsapp.") || h == "wa.me":
		return "whatsapp"
	case strings.Contains(h, "tiktok."):
		return "tiktok"
	case strings.Contains(h, "google."):
		return "google"
	case strings.Contains(h, "facebook.") || h == "l.facebook.com" || h == "fb.me":
		return "facebook"
	case strings.HasSuffix(h, "bookinaja.com"):
		return "bookinaja"
	}
	return "lainnya"
}

func trunc(s string, n int) string {
	s = strings.TrimSpace(s)
	if len(s) > n {
		return s[:n]
	}
	return s
}

// Track POST /public/site-events - dipanggil beacon di website publik tenant.
// Selalu balas 204 untuk event valid agar beacon tak pernah mengganggu halaman.
func (h *Handler) Track(c *gin.Context) {
	var req trackReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.Status(http.StatusBadRequest)
		return
	}
	event := strings.ToLower(strings.TrimSpace(req.Event))
	if !validEvents[event] {
		c.Status(http.StatusBadRequest)
		return
	}
	ctx := c.Request.Context()
	var tenantID uuid.UUID
	if id, err := uuid.Parse(strings.TrimSpace(req.TenantID)); err == nil {
		tenantID = id
	} else if slug := strings.ToLower(strings.TrimSpace(req.Slug)); slug != "" {
		if err := h.db.GetContext(ctx, &tenantID, `SELECT id FROM tenants WHERE slug=$1`, slug); err != nil {
			c.Status(http.StatusNoContent)
			return
		}
	} else {
		c.Status(http.StatusBadRequest)
		return
	}
	_, _ = h.db.ExecContext(ctx, `
		INSERT INTO site_visit_events (tenant_id, event_type, session_id, path, source)
		SELECT $1, $2, $3, $4, $5 WHERE EXISTS (SELECT 1 FROM tenants WHERE id=$1)`,
		tenantID, event, trunc(req.SessionID, 64), trunc(req.Path, 200),
		classifySource(trunc(req.Referrer, 500), trunc(req.UTMSource, 60)))
	c.Status(http.StatusNoContent)
}

type stage struct {
	Key      string `json:"key"`
	Sessions int    `json:"sessions"`
}

type sourceRow struct {
	Source   string `db:"source" json:"source"`
	Sessions int    `db:"sessions" json:"sessions"`
}

type dailyRow struct {
	Day      string `db:"day" json:"day"`
	Visitors int    `db:"visitors" json:"visitors"`
	Bookings int    `db:"bookings" json:"bookings"`
}

// Summary GET /admin/site-analytics?days=7|30|90
func (h *Handler) Summary(c *gin.Context) {
	raw, ok := c.Get("tenantID")
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "sesi tidak valid"})
		return
	}
	tenantID, err := uuid.Parse(fmt.Sprint(raw))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant tidak valid"})
		return
	}
	days, _ := strconv.Atoi(c.DefaultQuery("days", "7"))
	if days != 7 && days != 30 && days != 90 {
		days = 7
	}
	ctx := c.Request.Context()
	since := time.Now().UTC().AddDate(0, 0, -days)
	prevSince := since.AddDate(0, 0, -days)

	stages, err := h.funnel(ctx, tenantID, since, time.Now().UTC())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memuat analitik"})
		return
	}
	prev, _ := h.funnel(ctx, tenantID, prevSince, since)

	var pageViews int
	_ = h.db.GetContext(ctx, &pageViews, `SELECT COUNT(*) FROM site_visit_events
		WHERE tenant_id=$1 AND event_type='page_view' AND created_at >= $2`, tenantID, since)

	sources := []sourceRow{}
	_ = h.db.SelectContext(ctx, &sources, `
		SELECT source, COUNT(DISTINCT session_id) AS sessions FROM site_visit_events
		WHERE tenant_id=$1 AND created_at >= $2 AND event_type IN ('page_view','booking_view')
		GROUP BY source ORDER BY sessions DESC LIMIT 8`, tenantID, since)

	daily := []dailyRow{}
	_ = h.db.SelectContext(ctx, &daily, `
		SELECT to_char(d::date,'YYYY-MM-DD') AS day,
		  COALESCE((SELECT COUNT(DISTINCT session_id) FROM site_visit_events e
		     WHERE e.tenant_id=$1 AND e.event_type IN ('page_view','booking_view')
		       AND (e.created_at AT TIME ZONE 'Asia/Jakarta')::date = d::date),0) AS visitors,
		  COALESCE((SELECT COUNT(DISTINCT session_id) FROM site_visit_events e
		     WHERE e.tenant_id=$1 AND e.event_type='booking_submit'
		       AND (e.created_at AT TIME ZONE 'Asia/Jakarta')::date = d::date),0) AS bookings
		FROM generate_series((NOW() AT TIME ZONE 'Asia/Jakarta')::date - ($2::int - 1),
		                     (NOW() AT TIME ZONE 'Asia/Jakarta')::date, '1 day') d
		ORDER BY d`, tenantID, days)

	c.JSON(http.StatusOK, gin.H{
		"days":       days,
		"page_views": pageViews,
		"stages":     stages,
		"previous":   prev,
		"sources":    sources,
		"daily":      daily,
	})
}

// funnel menghitung sesi unik per tahap. Tahap "kunjungan" = sesi yang punya
// event apa pun (orang bisa langsung membuka link booking tanpa beranda).
func (h *Handler) funnel(ctx context.Context, tenantID uuid.UUID, from, to time.Time) ([]stage, error) {
	var row struct {
		Visits  int `db:"visits"`
		Booking int `db:"booking"`
		Start   int `db:"start"`
		Submit  int `db:"submit"`
	}
	err := h.db.GetContext(ctx, &row, `
		SELECT
		  COUNT(DISTINCT session_id) AS visits,
		  COUNT(DISTINCT session_id) FILTER (WHERE event_type IN ('booking_view','booking_start','booking_submit')) AS booking,
		  COUNT(DISTINCT session_id) FILTER (WHERE event_type IN ('booking_start','booking_submit')) AS start,
		  COUNT(DISTINCT session_id) FILTER (WHERE event_type = 'booking_submit') AS submit
		FROM site_visit_events
		WHERE tenant_id=$1 AND created_at >= $2 AND created_at < $3`, tenantID, from, to)
	if err != nil {
		return nil, err
	}
	vals := []int{row.Visits, row.Booking, row.Start, row.Submit}
	out := make([]stage, len(funnelStages))
	for i, k := range funnelStages {
		out[i] = stage{Key: k, Sessions: vals[i]}
	}
	return out, nil
}

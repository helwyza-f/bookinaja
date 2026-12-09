package referral

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"
)

type Handler struct{ db *sqlx.DB }

func NewHandler(db *sqlx.DB) *Handler { return &Handler{db: db} }

// ReferredItem - satu bisnis yang diajak.
type ReferredItem struct {
	TenantID        uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	Name            string     `db:"name" json:"name"`
	ViaName         string     `db:"via_name" json:"via_name"` // bisnis pengajak penerima bonus
	Slug            string     `db:"slug" json:"slug"`
	Source          string     `db:"source" json:"source"`
	JoinedAt        time.Time  `db:"joined_at" json:"joined_at"`
	SubStatus       string     `db:"subscription_status" json:"subscription_status"`
	Plan            string     `db:"plan" json:"plan"`
	CreditStatus    *string    `db:"credit_status" json:"credit_status"` // nil = belum bayar
	CreditMonths    *int       `db:"credit_months" json:"credit_months"`
	RewardedAt      *time.Time `db:"rewarded_at" json:"rewarded_at"`
	CreditAppliedAt *time.Time `db:"applied_at" json:"applied_at"`
}

// Summary - isi halaman "Ajak teman" milik tenant.
type Summary struct {
	Code            string        `json:"code"`
	Mode            string        `json:"mode"` // owner | tenant (tenant lama tanpa akun owner)
	RewardTenant    *OwnedTenant  `json:"reward_tenant"`
	RewardOptions   []OwnedTenant `json:"reward_options"`
	CanChangeCode   bool          `json:"can_change_code"`
	Program         Settings      `json:"program"`
	ReferredBy      *Referrer     `json:"referred_by"`
	CanClaim        bool          `json:"can_claim"`
	TotalReferred   int           `json:"total_referred"`
	TotalSubscribed int           `json:"total_subscribed"`
	MonthsEarned    int           `json:"months_earned"`
	MonthsPending   int           `json:"months_pending"`
	QuotaRemaining  int           `json:"quota_remaining"`
	// Harga 1 bulan termurah & termahal (Rupiah) dari plan_pricing - untuk
	// menampilkan nilai bonus secara dinamis ("senilai Rp…").
	MonthValueMin int64          `json:"month_value_min"`
	MonthValueMax int64          `json:"month_value_max"`
	Items         []ReferredItem `json:"items"`
}

const referredItemsSQL = `
	SELECT t.id AS tenant_id, COALESCE(t.name, '') AS name, COALESCE(t.slug, '') AS slug,
	       a.source, a.created_at AS joined_at,
	       LOWER(COALESCE(t.subscription_status, '')) AS subscription_status,
	       LOWER(COALESCE(t.plan, '')) AS plan,
	       c.status AS credit_status, c.months AS credit_months,
	       c.created_at AS rewarded_at, c.applied_at,
	       COALESCE(rt.name, '') AS via_name
	FROM referral_attributions a
	JOIN tenants t ON t.id = a.referred_tenant_id
	LEFT JOIN referral_credits c ON c.referred_tenant_id = a.referred_tenant_id
	LEFT JOIN tenants rt ON rt.id = COALESCE(c.referrer_tenant_id, a.referrer_tenant_id)
	WHERE a.referrer_tenant_id = ANY($1) OR c.referrer_tenant_id = ANY($1)
	ORDER BY a.created_at DESC
	LIMIT 500`

func BuildSummary(ctx context.Context, db *sqlx.DB, tenantID uuid.UUID) (*Summary, error) {
	cfg, err := LoadSettings(ctx, db)
	if err != nil {
		return nil, err
	}
	out := &Summary{Program: cfg, Items: []ReferredItem{}, RewardOptions: []OwnedTenant{}}
	out.MonthValueMin, out.MonthValueMax = MonthPriceRange(ctx, db)
	scope := []uuid.UUID{tenantID}
	owner, isOwner, err := EnsureOwner(ctx, db, tenantID)
	if err != nil {
		return nil, err
	}
	if isOwner {
		out.Mode = "owner"
		out.Code = owner.Code
		out.CanChangeCode = !owner.CodeChanged
		owned, err := ownedTenants(ctx, db, owner.AccountID)
		if err != nil {
			return nil, err
		}
		out.RewardOptions = owned
		for i := range owned {
			if owner.RewardTenantID.Valid && owned[i].ID == owner.RewardTenantID.UUID {
				out.RewardTenant = &owned[i]
			}
		}
		if ids := tenantIDs(owned); len(ids) > 0 {
			scope = ids
		}
	} else {
		out.Mode = "tenant"
		code, err := EnsureCode(ctx, db, tenantID)
		if err != nil {
			return nil, err
		}
		out.Code = code
		var changed bool
		if err := db.GetContext(ctx, &changed, `SELECT EXISTS (SELECT 1 FROM referral_code_aliases WHERE tenant_id = $1 AND reason = 'owner_change')`, tenantID); err != nil {
			return nil, err
		}
		out.CanChangeCode = !changed
	}

	var by Referrer
	err = db.GetContext(ctx, &by, `
		SELECT r.id, COALESCE(r.name, '') AS name, COALESCE(r.slug, '') AS slug,
		       COALESCE(r.logo_url, '') AS logo_url, COALESCE(r.referral_code, '') AS code
		FROM referral_attributions a JOIN tenants r ON r.id = a.referrer_tenant_id
		WHERE a.referred_tenant_id = $1`, tenantID)
	if err == nil {
		out.ReferredBy = &by
	} else if !isNoRows(err) {
		return nil, err
	}
	out.CanClaim = out.ReferredBy == nil && cfg.Enabled

	if err := db.SelectContext(ctx, &out.Items, referredItemsSQL, pq.Array(scope)); err != nil {
		return nil, err
	}
	used := 0
	yearAgo := time.Now().Add(-365 * 24 * time.Hour)
	for _, it := range out.Items {
		out.TotalReferred++
		if it.CreditStatus == nil {
			continue
		}
		out.TotalSubscribed++
		m := 0
		if it.CreditMonths != nil {
			m = *it.CreditMonths
		}
		switch *it.CreditStatus {
		case "applied":
			out.MonthsEarned += m
		case "pending":
			out.MonthsPending += m
		}
		if *it.CreditStatus != "capped" && *it.CreditStatus != "repeat" && it.RewardedAt != nil && it.RewardedAt.After(yearAgo) {
			used += m
		}
	}
	out.QuotaRemaining = max(0, cfg.YearlyCap-used)
	return out, nil
}

func tenantIDFrom(c *gin.Context) (uuid.UUID, bool) {
	raw, ok := c.Get("tenantID")
	if !ok {
		return uuid.Nil, false
	}
	s, _ := raw.(string)
	id, err := uuid.Parse(s)
	return id, err == nil
}

func errStatus(err error) int {
	switch {
	case errors.Is(err, ErrInvalidCode), errors.Is(err, ErrTenantNotFound):
		return http.StatusNotFound
	case errors.Is(err, ErrSelfReferral), errors.Is(err, ErrMutualReferral), errors.Is(err, ErrCodeFormat),
		errors.Is(err, ErrNotOwnedTenant):
		return http.StatusBadRequest
	case errors.Is(err, ErrAlreadyReferred), errors.Is(err, ErrAlreadyRewarded),
		errors.Is(err, ErrCodeTaken), errors.Is(err, ErrCodeChangeUsed), errors.Is(err, ErrProgramInactive):
		return http.StatusConflict
	}
	return http.StatusInternalServerError
}

func respondErr(c *gin.Context, err error) {
	st := errStatus(err)
	msg := err.Error()
	if st == http.StatusInternalServerError {
		log.Printf("[referral] %v", err)
		msg = "Gagal memproses referral"
	}
	c.JSON(st, gin.H{"error": msg})
}

// TenantSummary GET /admin/referral (owner).
func (h *Handler) TenantSummary(c *gin.Context) {
	tID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	s, err := BuildSummary(c.Request.Context(), h.db, tID)
	if err != nil {
		respondErr(c, err)
		return
	}
	c.JSON(http.StatusOK, s)
}

// Claim POST /admin/referral/claim {code} - isi kode undangan belakangan.
func (h *Handler) Claim(c *gin.Context) {
	tID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	var req struct {
		Code string `json:"code"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Code) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Kode undangan wajib diisi"})
		return
	}
	ctx := c.Request.Context()
	cfg, err := LoadSettings(ctx, h.db)
	if err != nil {
		respondErr(c, err)
		return
	}
	if !cfg.Enabled {
		respondErr(c, ErrProgramInactive)
		return
	}
	if _, err := Attribute(ctx, h.db, tID, req.Code, SourceClaim, ""); err != nil {
		respondErr(c, err)
		return
	}
	s, err := BuildSummary(ctx, h.db, tID)
	if err != nil {
		respondErr(c, err)
		return
	}
	c.JSON(http.StatusOK, s)
}

// UpdateCode PUT /admin/referral/code {code} - ganti kode (sekali).
func (h *Handler) UpdateCode(c *gin.Context) {
	tID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	var req struct {
		Code string `json:"code"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Format tidak valid"})
		return
	}
	if err := ChangeOwnerCode(c.Request.Context(), h.db, tID, req.Code); err != nil {
		respondErr(c, err)
		return
	}
	s, err := BuildSummary(c.Request.Context(), h.db, tID)
	if err != nil {
		respondErr(c, err)
		return
	}
	c.JSON(http.StatusOK, s)
}

// UpdateRewardTenant PUT /admin/referral/reward-tenant {tenant_id} - pilih
// bisnis penerima bonus pengajak (owner multi-bisnis).
func (h *Handler) UpdateRewardTenant(c *gin.Context) {
	tID, ok := tenantIDFrom(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	var req struct {
		TenantID string `json:"tenant_id"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Format tidak valid"})
		return
	}
	target, err := uuid.Parse(strings.TrimSpace(req.TenantID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Bisnis tidak valid"})
		return
	}
	if err := SetRewardTenant(c.Request.Context(), h.db, tID, target); err != nil {
		respondErr(c, err)
		return
	}
	s, err := BuildSummary(c.Request.Context(), h.db, tID)
	if err != nil {
		respondErr(c, err)
		return
	}
	c.JSON(http.StatusOK, s)
}

// PublicLookup GET /public/referral/:code - banner "Diundang oleh X" di halaman daftar.
func (h *Handler) PublicLookup(c *gin.Context) {
	ctx := c.Request.Context()
	cfg, err := LoadSettings(ctx, h.db)
	if err != nil {
		respondErr(c, err)
		return
	}
	if !cfg.Enabled {
		c.JSON(http.StatusNotFound, gin.H{"error": ErrProgramInactive.Error()})
		return
	}
	r, err := Resolve(ctx, h.db, c.Param("code"))
	if err != nil {
		respondErr(c, err)
		return
	}
	lo, hi := MonthPriceRange(c.Request.Context(), h.db)
	c.JSON(http.StatusOK, gin.H{
		"name": r.Name, "slug": r.Slug, "logo_url": r.LogoURL, "code": r.Code,
		"referred_months": cfg.ReferredMonths,
		"month_value_min": lo, "month_value_max": hi,
	})
}

// ---------------------------------------------------------------- platform admin

type PlatformItem struct {
	ReferredID   uuid.UUID  `db:"referred_id" json:"referred_id"`
	ReferredName string     `db:"referred_name" json:"referred_name"`
	ReferredSlug string     `db:"referred_slug" json:"referred_slug"`
	ReferrerID   uuid.UUID  `db:"referrer_id" json:"referrer_id"`
	ReferrerName string     `db:"referrer_name" json:"referrer_name"`
	ReferrerCode string     `db:"referrer_code" json:"referrer_code"`
	Source       string     `db:"source" json:"source"`
	AssignedBy   *string    `db:"assigned_by" json:"assigned_by"`
	CreatedAt    time.Time  `db:"created_at" json:"created_at"`
	SubStatus    string     `db:"subscription_status" json:"subscription_status"`
	CreditStatus *string    `db:"credit_status" json:"credit_status"`
	CreditMonths *int       `db:"credit_months" json:"credit_months"`
	RewardedAt   *time.Time `db:"rewarded_at" json:"rewarded_at"`
}

// PlatformList GET /platform/referrals?q=&status=paid|unpaid|pending|capped
func (h *Handler) PlatformList(c *gin.Context) {
	ctx := c.Request.Context()
	q := "%" + strings.ToLower(strings.TrimSpace(c.Query("q"))) + "%"
	status := strings.TrimSpace(c.Query("status"))
	items := []PlatformItem{}
	err := h.db.SelectContext(ctx, &items, `
		SELECT a.referred_tenant_id AS referred_id, COALESCE(t.name, '') AS referred_name, COALESCE(t.slug, '') AS referred_slug,
		       COALESCE(c.referrer_tenant_id, a.referrer_tenant_id) AS referrer_id, COALESCE(r.name, '') AS referrer_name,
		       COALESCE((SELECT o.code FROM referral_owners o JOIN workspace_memberships m ON m.account_id = o.account_id AND m.role = 'owner'
		                 JOIN workspaces w ON w.id = m.workspace_id WHERE w.tenant_id = r.id LIMIT 1), r.referral_code, '') AS referrer_code,
		       a.source, a.assigned_by, a.created_at,
		       LOWER(COALESCE(t.subscription_status, '')) AS subscription_status,
		       c.status AS credit_status, c.months AS credit_months, c.created_at AS rewarded_at
		FROM referral_attributions a
		JOIN tenants t ON t.id = a.referred_tenant_id
		LEFT JOIN referral_credits c ON c.referred_tenant_id = a.referred_tenant_id
		JOIN tenants r ON r.id = COALESCE(c.referrer_tenant_id, a.referrer_tenant_id)
		WHERE (LOWER(t.name) LIKE $1 OR LOWER(r.name) LIKE $1 OR LOWER(COALESCE(r.referral_code, '')) LIKE $1)
		  AND ($2 = ''
		       OR ($2 = 'unpaid' AND c.id IS NULL)
		       OR ($2 = 'paid' AND c.id IS NOT NULL)
		       OR c.status = $2)
		ORDER BY a.created_at DESC
		LIMIT 500`, q, status)
	if err != nil {
		respondErr(c, err)
		return
	}
	var stats struct {
		Attributed int `db:"attributed" json:"attributed"`
		Paid       int `db:"paid" json:"paid"`
		Applied    int `db:"applied" json:"months_applied"`
		Pending    int `db:"pending" json:"months_pending"`
		Capped     int `db:"capped" json:"capped"`
	}
	_ = h.db.GetContext(ctx, &stats, `
		SELECT (SELECT COUNT(*) FROM referral_attributions) AS attributed,
		       (SELECT COUNT(*) FROM referral_credits) AS paid,
		       (SELECT COALESCE(SUM(months), 0) FROM referral_credits WHERE status = 'applied') AS applied,
		       (SELECT COALESCE(SUM(months), 0) FROM referral_credits WHERE status = 'pending') AS pending,
		       (SELECT COUNT(*) FROM referral_credits WHERE status = 'capped') AS capped`)
	cfg, _ := LoadSettings(ctx, h.db)
	c.JSON(http.StatusOK, gin.H{"items": items, "stats": stats, "settings": cfg})
}

// PlatformAssign POST /platform/referrals/assign {tenant_id, code} - pairing manual.
func (h *Handler) PlatformAssign(c *gin.Context) {
	var req struct {
		TenantID string `json:"tenant_id"`
		Code     string `json:"code"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Format tidak valid"})
		return
	}
	tID, err := uuid.Parse(strings.TrimSpace(req.TenantID))
	if err != nil || strings.TrimSpace(req.Code) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id dan kode wajib diisi"})
		return
	}
	ref, err := Attribute(c.Request.Context(), h.db, tID, req.Code, SourceAdmin, c.GetString("userID"))
	if err != nil {
		respondErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Pengajak dipasangkan", "referrer": ref})
}

// PlatformUpdateSettings PUT /platform/referrals/settings
func (h *Handler) PlatformUpdateSettings(c *gin.Context) {
	var req Settings
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Format tidak valid"})
		return
	}
	s, err := SaveSettings(c.Request.Context(), h.db, req)
	if err != nil {
		respondErr(c, err)
		return
	}
	c.JSON(http.StatusOK, s)
}

func isNoRows(err error) bool { return errors.Is(err, sql.ErrNoRows) }

// PublicCodeBySlug GET /public/referral-by-slug/:slug - kode referral bisnis untuk
// tautan kecil "Dibuat dengan Bookinaja" di halaman publik tenant, supaya pendaftar
// dari halaman itu otomatis tercatat sebagai rujukan bisnis tsb.
func (h *Handler) PublicCodeBySlug(c *gin.Context) {
	ctx := c.Request.Context()
	cfg, err := LoadSettings(ctx, h.db)
	if err != nil {
		respondErr(c, err)
		return
	}
	if !cfg.Enabled {
		c.JSON(http.StatusNotFound, gin.H{"error": ErrProgramInactive.Error()})
		return
	}
	var tenantID uuid.UUID
	slug := strings.ToLower(strings.TrimSpace(c.Param("slug")))
	if err := h.db.GetContext(ctx, &tenantID, `SELECT id FROM tenants WHERE LOWER(slug) = $1 AND is_published = TRUE LIMIT 1`, slug); err != nil {
		if isNoRows(err) {
			c.JSON(http.StatusNotFound, gin.H{"error": "tenant not found"})
			return
		}
		respondErr(c, err)
		return
	}
	code, err := CodeFor(ctx, h.db, tenantID)
	if err != nil || code == "" {
		c.JSON(http.StatusNotFound, gin.H{"error": "no referral code"})
		return
	}
	c.Header("Cache-Control", "public, max-age=3600")
	c.JSON(http.StatusOK, gin.H{"code": code})
}

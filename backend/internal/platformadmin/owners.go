package platformadmin

// Akun owner (accounts) di admin platform: daftar, detail (workspace yang
// dimiliki), hapus tenant permanen, & hapus akun owner beserta tenant yang ia
// miliki sendirian. Hapus = PERMANEN (bukan arsip) - UI wajib konfirmasi ketik.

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
)

type OwnerWorkspace struct {
	WorkspaceID string     `db:"workspace_id" json:"workspace_id"`
	TenantID    string     `db:"tenant_id" json:"tenant_id"`
	Name        string     `db:"name" json:"name"`
	Slug        string     `db:"slug" json:"slug"`
	Role        string     `db:"role" json:"role"`
	Plan        string     `db:"plan" json:"plan"`
	SubStatus   string     `db:"subscription_status" json:"subscription_status"`
	PeriodEnd   *time.Time `db:"subscription_current_period_end" json:"subscription_current_period_end"`
	Lifetime    bool       `db:"lifetime_deal" json:"lifetime_deal"`
	ArchivedAt  *time.Time `db:"archived_at" json:"archived_at"`
	// SoleOwner: akun ini satu-satunya owner → tenant ikut terhapus bila akun dihapus.
	SoleOwner bool `db:"sole_owner" json:"sole_owner"`
	// Staff (detail owner saja): user tenant selain akun ini, dgn No. WA.
	Staff []TenantStaff `db:"-" json:"staff,omitempty"`
}

type OwnerAccount struct {
	ID              string           `db:"id" json:"id"`
	Name            string           `db:"name" json:"name"`
	Email           string           `db:"email" json:"email"`
	Phone           string           `db:"phone" json:"phone"`
	GoogleLinked    bool             `db:"google_linked" json:"google_linked"`
	EmailVerifiedAt *time.Time       `db:"email_verified_at" json:"email_verified_at"`
	CreatedAt       time.Time        `db:"created_at" json:"created_at"`
	UTMSource       string           `db:"utm_source" json:"utm_source"`
	OwnedCount      int              `db:"owned_count" json:"owned_count"`
	MemberCount     int              `db:"member_count" json:"member_count"`
	Workspaces      []OwnerWorkspace `db:"-" json:"workspaces"`
}

const ownerWorkspacesSQL = `
	SELECT w.id::text AS workspace_id, w.tenant_id::text AS tenant_id,
		COALESCE(NULLIF(BTRIM(t.name), ''), w.name) AS name, t.slug, wm.role,
		t.plan, COALESCE(t.subscription_status, '') AS subscription_status,
		t.subscription_current_period_end, COALESCE(t.lifetime_deal, false) AS lifetime_deal,
		w.archived_at,
		(wm.role = 'owner' AND NOT EXISTS (
			SELECT 1 FROM workspace_memberships o
			WHERE o.workspace_id = w.id AND o.role = 'owner' AND o.status = 'active' AND o.account_id <> wm.account_id
		)) AS sole_owner
	FROM workspace_memberships wm
	JOIN workspaces w ON w.id = wm.workspace_id
	JOIN tenants t ON t.id = w.tenant_id
	WHERE wm.account_id = $1 AND wm.status = 'active'
	ORDER BY (wm.role = 'owner') DESC, w.created_at`

func (r *Repository) ListOwnerAccounts(ctx context.Context) ([]OwnerAccount, error) {
	rows := []OwnerAccount{}
	err := r.db.SelectContext(ctx, &rows, `
		SELECT a.id::text, a.name, a.email, COALESCE(a.phone, '') AS phone,
			(a.google_subject IS NOT NULL AND a.google_subject <> '') AS google_linked,
			a.email_verified_at, a.created_at, COALESCE(a.utm_source, '') AS utm_source,
			COUNT(wm.*) FILTER (WHERE wm.role = 'owner') AS owned_count,
			COUNT(wm.*) FILTER (WHERE wm.role <> 'owner') AS member_count
		FROM accounts a
		LEFT JOIN workspace_memberships wm ON wm.account_id = a.id AND wm.status = 'active'
		GROUP BY a.id
		-- Hanya akun bisnis: owner ≥1 workspace, atau belum punya workspace
		-- sama sekali (daftar tapi belum buat bisnis). Akun staff murni tampil
		-- di tab Staff detail tenant.
		HAVING COUNT(wm.*) FILTER (WHERE wm.role = 'owner') > 0 OR COUNT(wm.*) = 0
		ORDER BY a.created_at DESC`)
	if err != nil {
		return nil, err
	}
	// Ringkas nama workspace utk tabel (sekali query, bukan N+1).
	type ws struct {
		AccountID string `db:"account_id"`
		OwnerWorkspace
	}
	var all []ws
	if err := r.db.SelectContext(ctx, &all, `
		SELECT wm.account_id::text AS account_id, w.id::text AS workspace_id, w.tenant_id::text AS tenant_id,
			COALESCE(NULLIF(BTRIM(t.name), ''), w.name) AS name, t.slug, wm.role, t.plan,
			COALESCE(t.subscription_status, '') AS subscription_status, t.subscription_current_period_end,
			COALESCE(t.lifetime_deal, false) AS lifetime_deal, w.archived_at, false AS sole_owner
		FROM workspace_memberships wm
		JOIN workspaces w ON w.id = wm.workspace_id
		JOIN tenants t ON t.id = w.tenant_id
		WHERE wm.status = 'active'
		ORDER BY (wm.role = 'owner') DESC, w.created_at`); err != nil {
		return nil, err
	}
	idx := map[string]int{}
	for i := range rows {
		idx[rows[i].ID] = i
		rows[i].Workspaces = []OwnerWorkspace{}
	}
	for _, w := range all {
		if i, ok := idx[w.AccountID]; ok {
			rows[i].Workspaces = append(rows[i].Workspaces, w.OwnerWorkspace)
		}
	}
	return rows, nil
}

func (r *Repository) GetOwnerAccount(ctx context.Context, accountID uuid.UUID) (*OwnerAccount, error) {
	var a OwnerAccount
	err := r.db.GetContext(ctx, &a, `
		SELECT a.id::text, a.name, a.email, COALESCE(a.phone, '') AS phone,
			(a.google_subject IS NOT NULL AND a.google_subject <> '') AS google_linked,
			a.email_verified_at, a.created_at, COALESCE(a.utm_source, '') AS utm_source,
			0 AS owned_count, 0 AS member_count
		FROM accounts a WHERE a.id = $1`, accountID)
	if err == sql.ErrNoRows {
		return nil, errors.New("akun tidak ditemukan")
	}
	if err != nil {
		return nil, err
	}
	a.Workspaces = []OwnerWorkspace{}
	if err := r.db.SelectContext(ctx, &a.Workspaces, ownerWorkspacesSQL, accountID); err != nil {
		return nil, err
	}
	for i, w := range a.Workspaces {
		if w.Role == "owner" {
			a.OwnedCount++
		} else {
			a.MemberCount++
		}
		if tid, err := uuid.Parse(w.TenantID); err == nil {
			if staff, err := r.ListTenantStaff(ctx, tid); err == nil {
				others := []TenantStaff{}
				for _, s := range staff {
					if !strings.EqualFold(s.Email, a.Email) {
						others = append(others, s)
					}
				}
				a.Workspaces[i].Staff = others
			}
		}
	}
	return &a, nil
}

// deleteTenantTx menghapus tenant & seluruh datanya. Sebagian FK anak tak
// CASCADE (NO ACTION/RESTRICT) → baris penghalang dihapus dulu. Pelanggan global
// (customers.tenant_id NULL) tak ikut - mereka lintas tenant.
func deleteTenantTx(ctx context.Context, tx *sqlx.Tx, tenantID uuid.UUID) (string, error) {
	var slug string
	if err := tx.GetContext(ctx, &slug, `SELECT slug FROM tenants WHERE id = $1 FOR UPDATE`, tenantID); err != nil {
		if err == sql.ErrNoRows {
			return "", errors.New("tenant tidak ditemukan")
		}
		return "", err
	}
	stmts := []string{
		`DELETE FROM recipe_lines r USING fnb_items f WHERE f.id = r.ingredient_id AND f.tenant_id = $1`,
		`DELETE FROM order_items o USING fnb_items f WHERE f.id = o.fnb_item_id AND f.tenant_id = $1`,
		`DELETE FROM booking_options o USING resource_items ri JOIN resources r ON r.id = ri.resource_id
			WHERE ri.id = o.resource_item_id AND r.tenant_id = $1`,
		`DELETE FROM sales_orders s USING resources r WHERE r.id = s.resource_id AND r.tenant_id = $1`,
		`DELETE FROM sales_orders WHERE tenant_id = $1`,
		`DELETE FROM bookings b USING resources r WHERE r.id = b.resource_id AND r.tenant_id = $1`,
		`DELETE FROM bookings WHERE tenant_id = $1`,
		`DELETE FROM cash_movements c USING users u WHERE u.id = c.created_by AND u.tenant_id = $1`,
		`DELETE FROM cash_sessions c USING users u WHERE (u.id = c.opened_by OR u.id = c.closed_by) AND u.tenant_id = $1`,
		`DELETE FROM tenant_promo_redemptions p USING tenant_promo_codes c WHERE c.id = p.promo_id AND c.tenant_id = $1`,
		// Nomor WhatsApp tenant (owner_id tanpa FK): token & catatannya ikut terhapus.
		`DELETE FROM whatsapp_accounts WHERE owner_type = 'tenant' AND owner_id = $1`,
		`DELETE FROM workspaces WHERE tenant_id = $1`,
		`DELETE FROM tenants WHERE id = $1`,
	}
	for _, q := range stmts {
		if _, err := tx.ExecContext(ctx, q, tenantID); err != nil {
			return "", err
		}
	}
	return slug, nil
}

func (r *Repository) bustTenantCaches(ctx context.Context, tenantID uuid.UUID, slug string) {
	if r.rdb == nil {
		return
	}
	keys := []string{"tenant:public:list:v5", "discover:public:feed:v4", "tenant_id_by_slug:" + slug}
	for _, pat := range []string{"*" + slug + "*", "*" + tenantID.String() + "*"} {
		iter := r.rdb.Scan(ctx, 0, pat, 500).Iterator()
		for iter.Next(ctx) {
			keys = append(keys, iter.Val())
		}
	}
	_ = r.rdb.Del(ctx, keys...).Err()
}

// DeleteTenantPermanently: konfirmasi = slug tenant.
func (r *Repository) DeleteTenantPermanently(ctx context.Context, tenantID uuid.UUID, confirm string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var slug string
	if err := tx.GetContext(ctx, &slug, `SELECT slug FROM tenants WHERE id = $1`, tenantID); err != nil {
		return errors.New("tenant tidak ditemukan")
	}
	if !strings.EqualFold(strings.TrimSpace(confirm), slug) {
		return errors.New("konfirmasi tidak cocok, ketik slug tenant")
	}
	if _, err := deleteTenantTx(ctx, tx, tenantID); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.bustTenantCaches(ctx, tenantID, slug)
	return nil
}

// DeleteOwnerAccount menghapus akun + tenant yang ia miliki SENDIRIAN.
// Workspace dgn owner lain tetap (keanggotaan akun ini saja yang hilang).
// Konfirmasi = email akun.
func (r *Repository) DeleteOwnerAccount(ctx context.Context, accountID uuid.UUID, confirm string) ([]string, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var email string
	if err := tx.GetContext(ctx, &email, `SELECT email FROM accounts WHERE id = $1 FOR UPDATE`, accountID); err != nil {
		return nil, errors.New("akun tidak ditemukan")
	}
	if !strings.EqualFold(strings.TrimSpace(confirm), email) {
		return nil, errors.New("konfirmasi tidak cocok, ketik email akun")
	}
	var ws []OwnerWorkspace
	if err := tx.SelectContext(ctx, &ws, ownerWorkspacesSQL, accountID); err != nil {
		return nil, err
	}
	deleted := []string{}
	type gone struct {
		id   uuid.UUID
		slug string
	}
	var busts []gone
	for _, w := range ws {
		if !w.SoleOwner {
			continue
		}
		tid, err := uuid.Parse(w.TenantID)
		if err != nil {
			continue
		}
		slug, err := deleteTenantTx(ctx, tx, tid)
		if err != nil {
			return nil, err
		}
		deleted = append(deleted, slug)
		busts = append(busts, gone{tid, slug})
	}
	// Keanggotaan & onboarding events ikut CASCADE.
	if _, err := tx.ExecContext(ctx, `DELETE FROM accounts WHERE id = $1`, accountID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	for _, b := range busts {
		r.bustTenantCaches(ctx, b.id, b.slug)
	}
	return deleted, nil
}

// TenantStaff = user per-tenant (users) + nama peran + akun login tertaut.
type TenantStaff struct {
	ID              string     `db:"id" json:"id"`
	Name            string     `db:"name" json:"name"`
	Email           string     `db:"email" json:"email"`
	Role            string     `db:"role" json:"role"`
	RoleName        string     `db:"role_name" json:"role_name"`
	GoogleLinked    bool       `db:"google_linked" json:"google_linked"`
	EmailVerifiedAt *time.Time `db:"email_verified_at" json:"email_verified_at"`
	CreatedAt       time.Time  `db:"created_at" json:"created_at"`
	AccountID       *string    `db:"account_id" json:"account_id"`
	// No. WA dari akun login (accounts.phone) - kontak cadangan bila owner
	// tak bisa dihubungi.
	Phone string `db:"phone" json:"phone"`
}

func (r *Repository) ListTenantStaff(ctx context.Context, tenantID uuid.UUID) ([]TenantStaff, error) {
	rows := []TenantStaff{}
	err := r.db.SelectContext(ctx, &rows, `
		SELECT u.id::text, u.name, u.email, u.role, COALESCE(sr.name, '') AS role_name,
			(u.google_subject IS NOT NULL AND u.google_subject <> '') AS google_linked,
			u.email_verified_at, u.created_at,
			acc.id::text AS account_id, COALESCE(acc.phone, '') AS phone
		FROM users u
		LEFT JOIN LATERAL (SELECT a.id, a.phone FROM accounts a WHERE LOWER(a.email) = LOWER(u.email) LIMIT 1) acc ON true
		LEFT JOIN staff_roles sr ON sr.id = u.role_id
		WHERE u.tenant_id = $1 AND u.deleted_at IS NULL
		ORDER BY (u.role = 'owner') DESC, u.created_at`, tenantID)
	return rows, err
}

// --- handlers ---

func (h *Handler) TenantStaff(c *gin.Context) {
	id, err := uuid.Parse(strings.TrimSpace(c.Param("tenant_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant id tidak valid"})
		return
	}
	rows, err := h.repo.ListTenantStaff(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, rows)
}

func (h *Handler) OwnerAccounts(c *gin.Context) {
	rows, err := h.repo.ListOwnerAccounts(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	respondData(c, rows)
}

func (h *Handler) OwnerAccountDetail(c *gin.Context) {
	id, err := uuid.Parse(strings.TrimSpace(c.Param("account_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "account id tidak valid"})
		return
	}
	a, err := h.repo.GetOwnerAccount(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
		return
	}
	respondData(c, a)
}

// DELETE /platform/tenants/:tenant_id - body {"confirm":"<slug>"}
func (h *Handler) DeleteTenant(c *gin.Context) {
	id, err := uuid.Parse(strings.TrimSpace(c.Param("tenant_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant id tidak valid"})
		return
	}
	var req struct {
		Confirm string `json:"confirm"`
	}
	_ = c.ShouldBindJSON(&req)
	if err := h.repo.DeleteTenantPermanently(c.Request.Context(), id, req.Confirm); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	log.Printf("[platform] tenant %s DIHAPUS permanen oleh admin %s", id, c.GetString("userID"))
	c.JSON(http.StatusOK, gin.H{"message": "tenant dihapus permanen"})
}

// DELETE /platform/owners/:account_id - body {"confirm":"<email>"}
func (h *Handler) DeleteOwnerAccount(c *gin.Context) {
	id, err := uuid.Parse(strings.TrimSpace(c.Param("account_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "account id tidak valid"})
		return
	}
	var req struct {
		Confirm string `json:"confirm"`
	}
	_ = c.ShouldBindJSON(&req)
	deleted, err := h.repo.DeleteOwnerAccount(c.Request.Context(), id, req.Confirm)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	log.Printf("[platform] akun %s DIHAPUS oleh admin %s; tenant ikut dihapus: %v", id, c.GetString("userID"), deleted)
	c.JSON(http.StatusOK, gin.H{"message": "akun dihapus", "deleted_tenants": deleted})
}

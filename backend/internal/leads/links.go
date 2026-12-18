package leads

// Penghubung lead ↔ kontak WABA ↔ tenant. Kuncinya nomor WhatsApp: lead
// (phone_norm), kontak WA (wa_phone), dan tenant (No. WA bisnis / No. WA akun
// owner) yang sama dianggap orang yang sama.

import (
	"context"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// autoLinkSince = hanya tenant yang daftar sejak tanggal ini yang ditautkan
// otomatis. Tenant lama ditautkan manual (tombol →Tenant) setelah diperiksa.
var autoLinkSince = time.Date(2026, 12, 19, 0, 0, 0, 0, time.FixedZone("WIB", 7*3600))

// normPhoneSQL = padanan normalizePhone untuk kolom nomor di SQL.
func normPhoneSQL(col string) string {
	return `regexp_replace(regexp_replace(COALESCE(` + col + `,''),'[^0-9]','','g'),'^(0|620|(?=8))','62')`
}

// tenantPhonesSQL = nomor tiap tenant (WA bisnis + WA akun owner), tanpa demo.
var tenantPhonesSQL = `
	SELECT DISTINCT t.id AS tenant_id, t.name, t.created_at, w.archived_at, x.phone
	FROM tenants t
	LEFT JOIN workspaces w ON w.tenant_id = t.id
	LEFT JOIN workspace_memberships wm ON wm.workspace_id = w.id AND wm.role = 'owner' AND wm.status = 'active'
	LEFT JOIN accounts a ON a.id = wm.account_id
	CROSS JOIN LATERAL (VALUES (` + normPhoneSQL("t.whatsapp_number") + `), (` + normPhoneSQL("a.phone") + `)) x(phone)
	WHERE NOT COALESCE(t.is_demo, false) AND length(x.phone) >= 9`

// leadSource: kontak yang kita buka duluan bukan berasal dari chat masuk.
func leadSource(contactSource string) string {
	switch contactSource {
	case "signup":
		return "landing"
	case "outbound":
		return "manual"
	}
	return "whatsapp"
}

// EnsureFromContact memastikan kontak WA platform punya lead (idempotent):
// nomor yang sudah ada sebagai lead (mis. hasil impor) disambungkan ke kontak
// itu; selain itu lead baru dibuat. Kontak milik WABA tenant dilewati karena
// itu pelanggan tenant, bukan calon klien Bookinaja.
func (r *Repository) EnsureFromContact(ctx context.Context, contactID uuid.UUID, name, phone, source string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	norm := normalizePhone(phone)
	var ids []uuid.UUID
	if err := tx.SelectContext(ctx, &ids, `
		INSERT INTO leads AS l (contact_id, name, phone, phone_norm, source, stage, last_activity_at)
		SELECT c.id, $2, $3, $4, $5, 'new', now()
		FROM whatsapp_contacts c
		JOIN whatsapp_accounts a ON a.id = c.account_id AND a.owner_type = 'platform'
		WHERE c.id = $1 AND NOT EXISTS (SELECT 1 FROM leads x WHERE x.contact_id = $1)
		ON CONFLICT (phone_norm) WHERE phone_norm <> '' DO UPDATE SET
			contact_id = EXCLUDED.contact_id,
			name = CASE WHEN l.name = '' THEN EXCLUDED.name ELSE l.name END,
			last_activity_at = now(), updated_at = now()
		WHERE l.contact_id IS NULL
		RETURNING l.id
	`, contactID, name, phone, norm, source); err != nil {
		return err
	}
	if len(ids) > 0 {
		// Nomor ini mungkin sudah jadi klien → langsung tertaut ke tenant-nya.
		if _, err := linkLeads(ctx, tx, &ids[0]); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// linkLeads menautkan lead tanpa tenant ke tenant bernomor sama, tahap → trial
// ('won' tetap). leadID nil = semua lead, khusus tenant yang baru daftar.
func linkLeads(ctx context.Context, ex sqlx.ExecerContext, leadID *uuid.UUID) (int64, error) {
	res, err := ex.ExecContext(ctx, `
		WITH tp AS (`+tenantPhonesSQL+`),
		m AS (
			SELECT DISTINCT ON (l.id) l.id, l.stage AS old_stage, tp.tenant_id, tp.name AS tenant_name
			FROM leads l JOIN tp ON tp.phone = l.phone_norm
			WHERE l.converted_tenant_id IS NULL AND tp.archived_at IS NULL
			  AND (l.id = $1::uuid OR ($1::uuid IS NULL AND tp.created_at >= $2))
			ORDER BY l.id, tp.created_at
		),
		u AS (
			UPDATE leads l SET converted_tenant_id = m.tenant_id,
				stage = CASE WHEN l.stage = 'won' THEN 'won' ELSE 'trial' END,
				last_activity_at = now(), updated_at = now()
			FROM m WHERE l.id = m.id AND l.converted_tenant_id IS NULL
			RETURNING l.id, l.owner_pic_id, m.old_stage, m.tenant_name
		)
		INSERT INTO crm_lead_activities (lead_id, pic_id, actor_email, event_type, from_value, to_value)
		SELECT id, owner_pic_id, 'sistem', 'converted', old_stage, tenant_name FROM u
	`, leadID, autoLinkSince)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// promotePaid menaikkan lead tertaut menjadi 'won' setelah tenant-nya benar-benar
// membayar langganan (paket gratis/pemberian admin tidak dihitung).
func (r *Repository) promotePaid(ctx context.Context) (int64, error) {
	res, err := r.db.ExecContext(ctx, `
		WITH m AS (
			SELECT l.id, l.stage AS old_stage FROM leads l
			WHERE l.converted_tenant_id IS NOT NULL AND l.stage <> 'won'
			  AND EXISTS (SELECT 1 FROM billing_orders bo WHERE bo.tenant_id = l.converted_tenant_id
				AND bo.status IN ('settlement','capture','paid') AND COALESCE(bo.amount,0) > 0)
		),
		u AS (
			UPDATE leads l SET stage = 'won', last_activity_at = now(), updated_at = now()
			FROM m WHERE l.id = m.id AND l.stage <> 'won'
			RETURNING l.id, l.owner_pic_id, m.old_stage
		)
		INSERT INTO crm_lead_activities (lead_id, pic_id, actor_email, event_type, from_value, to_value)
		SELECT id, owner_pic_id, 'sistem', 'stage_changed', old_stage, 'won' FROM u`)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// StartTenantLinker menyapu berkala: tenant baru → tertaut ke lead-nya, tenant
// yang sudah bayar → lead 'won'. Disapu (bukan dipasang di alur daftar/bayar)
// supaya semua jalur daftar tercakup dan gangguan CRM tak menggagalkan
// pendaftaran. Idempotent, aman bila dua instance jalan bersamaan.
func (r *Repository) StartTenantLinker(ctx context.Context) {
	go func() {
		t := time.NewTicker(2 * time.Minute)
		defer t.Stop()
		for {
			if n, err := linkLeads(ctx, r.db, nil); err != nil {
				log.Printf("[leads] gagal menautkan lead ke tenant: %v", err)
			} else if n > 0 {
				log.Printf("[leads] %d lead tertaut ke tenant baru", n)
			}
			if n, err := r.promotePaid(ctx); err != nil {
				log.Printf("[leads] gagal menandai lead berbayar: %v", err)
			} else if n > 0 {
				log.Printf("[leads] %d lead jadi klien berbayar", n)
			}
			select {
			case <-ctx.Done():
				return
			case <-t.C:
			}
		}
	}()
}

// LinkedTenant = tenant yang terhubung dengan sebuah kontak WA.
type LinkedTenant struct {
	ID        uuid.UUID  `db:"id" json:"id"`
	Name      string     `db:"name" json:"name"`
	Slug      string     `db:"slug" json:"slug"`
	Plan      string     `db:"plan" json:"plan"`
	Status    string     `db:"status" json:"status"`
	PeriodEnd *time.Time `db:"period_end" json:"period_end,omitempty"`
}

// ContactTenants mencari tenant milik kontak WA: lewat lead tertaut atau nomor sama.
func (r *Repository) ContactTenants(ctx context.Context, contactID uuid.UUID) ([]LinkedTenant, error) {
	out := []LinkedTenant{}
	err := r.db.SelectContext(ctx, &out, `
		WITH tp AS (`+tenantPhonesSQL+`),
		ids AS (
			SELECT converted_tenant_id AS id FROM leads WHERE contact_id = $1 AND converted_tenant_id IS NOT NULL
			UNION
			SELECT tp.tenant_id FROM tp JOIN whatsapp_contacts c ON c.id = $1 AND `+normPhoneSQL("c.wa_phone")+` = tp.phone
		)
		SELECT t.id, t.name, t.slug, COALESCE(t.plan,'') AS plan,
			CASE WHEN t.subscription_status = 'suspended' THEN 'suspended'
				WHEN t.subscription_status IN ('active','trial') AND t.subscription_current_period_end > now() THEN t.subscription_status
				ELSE 'inactive' END AS status,
			t.subscription_current_period_end AS period_end
		FROM tenants t JOIN ids ON ids.id = t.id
		ORDER BY t.created_at DESC`, contactID)
	return out, err
}

// LinkedLead = lead / chat WABA yang terhubung dengan sebuah tenant.
type LinkedLead struct {
	LeadID        *uuid.UUID `db:"lead_id" json:"lead_id,omitempty"`
	LeadName      string     `db:"lead_name" json:"lead_name"`
	Source        string     `db:"source" json:"source"`
	Stage         string     `db:"stage" json:"stage"`
	LeadCreatedAt *time.Time `db:"lead_created_at" json:"lead_created_at,omitempty"`
	ContactID     *uuid.UUID `db:"contact_id" json:"contact_id,omitempty"`
	Phone         string     `db:"phone" json:"phone"`
	UnreadIn      int        `db:"unread_in" json:"unread_in"`
	LastInboundAt *time.Time `db:"last_inbound_at" json:"last_inbound_at,omitempty"`
	// Linked = tertaut resmi; false = baru cocok nomornya.
	Linked bool `db:"linked" json:"linked"`
}

// TenantLeads mencari lead & chat WABA platform milik tenant. Setiap kontak WA
// platform selalu punya lead, jadi cukup berangkat dari tabel leads.
func (r *Repository) TenantLeads(ctx context.Context, tenantID uuid.UUID) ([]LinkedLead, error) {
	out := []LinkedLead{}
	err := r.db.SelectContext(ctx, &out, `
		WITH tp AS (SELECT q.phone FROM (`+tenantPhonesSQL+`) q WHERE q.tenant_id = $1)
		SELECT l.id AS lead_id, l.name AS lead_name, l.source, l.stage, l.created_at AS lead_created_at,
			l.contact_id, l.phone_norm AS phone, COALESCE(c.unread_in,0) AS unread_in, c.last_inbound_at,
			COALESCE(l.converted_tenant_id = $1, false) AS linked
		FROM leads l LEFT JOIN whatsapp_contacts c ON c.id = l.contact_id
		WHERE l.converted_tenant_id = $1 OR l.phone_norm IN (SELECT phone FROM tp)
		ORDER BY linked DESC, (l.contact_id IS NOT NULL) DESC, l.created_at`, tenantID)
	return out, err
}

// Links - GET /platform/leads/links?contact_id=… atau ?tenant_id=…
func (h *Handler) Links(c *gin.Context) {
	if raw := strings.TrimSpace(c.Query("contact_id")); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "contact_id tidak valid"})
			return
		}
		tenants, err := h.repo.ContactTenants(c.Request.Context(), id)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusOK, gin.H{"tenants": tenants})
		return
	}
	id, err := uuid.Parse(strings.TrimSpace(c.Query("tenant_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "contact_id atau tenant_id wajib diisi"})
		return
	}
	found, err := h.repo.TenantLeads(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"leads": found})
}

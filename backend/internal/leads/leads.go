// Package leads = CRM sales Bookinaja (calon merchant). Fase 1: sumber utama dari
// WhatsApp inbound (auto-buat lead saat kontak baru), plus entri manual. UI di
// admin.bookinaja.com. Lihat docs/whatsapp-crm-leads-spec.md.
package leads

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"

	"github.com/helwiza/backend/internal/platform/whatsapp"
)

var errNotFound = errors.New("leads: tidak ditemukan")

// validStages = tahap pipeline yang diizinkan (sinkron dengan CHECK di migrasi).
var validStages = map[string]bool{
	"new": true, "contacted": true, "demo": true,
	"trial": true, "won": true, "lost": true,
}

// Lead = satu calon merchant.
type Lead struct {
	ID                uuid.UUID  `db:"id" json:"id"`
	ContactID         *uuid.UUID `db:"contact_id" json:"contact_id,omitempty"`
	Name              string     `db:"name" json:"name"`
	Phone             string     `db:"phone" json:"phone"`
	Source            string     `db:"source" json:"source"`
	Stage             string     `db:"stage" json:"stage"`
	OwnerAdmin        string     `db:"owner_admin" json:"owner_admin"`
	ConvertedTenantID *uuid.UUID `db:"converted_tenant_id" json:"converted_tenant_id,omitempty"`
	Note              string     `db:"note" json:"note"`
	LastActivityAt    *time.Time `db:"last_activity_at" json:"last_activity_at,omitempty"`
	CreatedAt         time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt         time.Time  `db:"updated_at" json:"updated_at"`
}

// --- Repository ---

type Repository struct{ db *sqlx.DB }

func NewRepository(db *sqlx.DB) *Repository { return &Repository{db: db} }

// EnsureFromContact membuat lead untuk kontak WA baru bila belum ada (idempotent).
func (r *Repository) EnsureFromContact(ctx context.Context, contactID uuid.UUID, name, phone string) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO leads (contact_id, name, phone, source, stage, last_activity_at)
		VALUES ($1,$2,$3,'whatsapp','new', now())
		ON CONFLICT (contact_id) WHERE contact_id IS NOT NULL DO NOTHING
	`, contactID, name, phone)
	return err
}

// Create menambah lead manual.
func (r *Repository) Create(ctx context.Context, l *Lead) (uuid.UUID, error) {
	var id uuid.UUID
	err := r.db.QueryRowxContext(ctx, `
		INSERT INTO leads (name, phone, source, stage, owner_admin, note, last_activity_at)
		VALUES ($1,$2,$3,$4,$5,$6, now())
		RETURNING id
	`, l.Name, l.Phone, orDefault(l.Source, "manual"), orDefault(l.Stage, "new"),
		l.OwnerAdmin, l.Note).Scan(&id)
	return id, err
}

// List mengembalikan lead terfilter stage (kosong = semua), terbaru dulu.
func (r *Repository) List(ctx context.Context, stage string) ([]Lead, error) {
	var out []Lead
	var err error
	if stage == "" {
		err = r.db.SelectContext(ctx, &out, `
			SELECT * FROM leads ORDER BY last_activity_at DESC NULLS LAST, created_at DESC`)
	} else {
		err = r.db.SelectContext(ctx, &out, `
			SELECT * FROM leads WHERE stage = $1
			ORDER BY last_activity_at DESC NULLS LAST, created_at DESC`, stage)
	}
	return out, err
}

// Patch memutakhirkan sebagian field (stage/owner/note). Field nil = tak diubah.
func (r *Repository) Patch(ctx context.Context, id uuid.UUID, stage, owner, note *string) error {
	res, err := r.db.ExecContext(ctx, `
		UPDATE leads SET
			stage = COALESCE($2, stage),
			owner_admin = COALESCE($3, owner_admin),
			note = COALESCE($4, note),
			last_activity_at = now(),
			updated_at = now()
		WHERE id = $1
	`, id, stage, owner, note)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errNotFound
	}
	return nil
}

// Convert menandai lead 'won' + menautkan tenant hasil konversi.
func (r *Repository) Convert(ctx context.Context, id, tenantID uuid.UUID) error {
	res, err := r.db.ExecContext(ctx, `
		UPDATE leads SET stage = 'won', converted_tenant_id = $2,
			last_activity_at = now(), updated_at = now()
		WHERE id = $1
	`, id, tenantID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errNotFound
	}
	return nil
}

// --- Handler (platform admin) ---

type Handler struct{ repo *Repository }

func NewHandler(repo *Repository) *Handler { return &Handler{repo: repo} }

// ContactHook mengembalikan callback untuk dipasang ke whatsapp.Service.
func (r *Repository) ContactHook() whatsapp.NewContactHook {
	return func(ctx context.Context, c *whatsapp.Contact) {
		name := c.ProfileName
		if name == "" {
			name = c.WAPhone
		}
		_ = r.EnsureFromContact(ctx, c.ID, name, c.WAPhone)
	}
}

func (h *Handler) List(c *gin.Context) {
	stage := strings.TrimSpace(c.Query("stage"))
	if stage != "" && !validStages[stage] {
		c.JSON(http.StatusBadRequest, gin.H{"error": "stage tidak valid"})
		return
	}
	out, err := h.repo.List(c.Request.Context(), stage)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"leads": out})
}

type createReq struct {
	Name       string `json:"name"`
	Phone      string `json:"phone"`
	Source     string `json:"source"`
	Note       string `json:"note"`
	OwnerAdmin string `json:"owner_admin"`
}

func (h *Handler) Create(c *gin.Context) {
	var req createReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	if strings.TrimSpace(req.Name) == "" && strings.TrimSpace(req.Phone) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "nama atau nomor wajib diisi"})
		return
	}
	id, err := h.repo.Create(c.Request.Context(), &Lead{
		Name: strings.TrimSpace(req.Name), Phone: strings.TrimSpace(req.Phone),
		Source: req.Source, Note: req.Note, OwnerAdmin: req.OwnerAdmin,
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

type patchReq struct {
	Stage      *string `json:"stage"`
	OwnerAdmin *string `json:"owner_admin"`
	Note       *string `json:"note"`
}

func (h *Handler) Patch(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id tidak valid"})
		return
	}
	var req patchReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	if req.Stage != nil && !validStages[*req.Stage] {
		c.JSON(http.StatusBadRequest, gin.H{"error": "stage tidak valid"})
		return
	}
	if err := h.repo.Patch(c.Request.Context(), id, req.Stage, req.OwnerAdmin, req.Note); err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, errNotFound) {
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "lead diperbarui"})
}

type convertReq struct {
	TenantID string `json:"tenant_id"`
}

func (h *Handler) Convert(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id tidak valid"})
		return
	}
	var req convertReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	tenantID, err := uuid.Parse(strings.TrimSpace(req.TenantID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	if err := h.repo.Convert(c.Request.Context(), id, tenantID); err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, errNotFound) {
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "lead dikonversi"})
}

func orDefault(v, def string) string {
	if v == "" {
		return def
	}
	return v
}

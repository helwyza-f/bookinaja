package leads

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/lib/pq"
)

var validPICRoles = map[string]bool{"agent": true, "supervisor": true, "admin": true}
var validPICStatuses = map[string]bool{"active": true, "leave": true, "inactive": true}

type PICMember struct {
	ID                uuid.UUID      `db:"id" json:"id"`
	Name              string         `db:"name" json:"name"`
	Email             string         `db:"email" json:"email"`
	Role              string         `db:"role" json:"role"`
	PermissionKeys    pq.StringArray `db:"permission_keys" json:"permission_keys"`
	Status            string         `db:"status" json:"status"`
	SupervisorID      *uuid.UUID     `db:"supervisor_id" json:"supervisor_id,omitempty"`
	SupervisorName    string         `db:"supervisor_name" json:"supervisor_name"`
	MonthlyTarget     int            `db:"monthly_target" json:"monthly_target"`
	RoundRobinEnabled bool           `db:"round_robin_enabled" json:"round_robin_enabled"`
	HasLogin          bool           `db:"has_login" json:"has_login"`
	LastAssignedAt    *string        `db:"last_assigned_at" json:"last_assigned_at,omitempty"`
	CreatedAt         string         `db:"created_at" json:"created_at"`
	UpdatedAt         string         `db:"updated_at" json:"updated_at"`
}

type PICInput struct {
	Name              string   `json:"name"`
	Email             string   `json:"email"`
	Role              string   `json:"role"`
	PermissionKeys    []string `json:"permission_keys"`
	Status            string   `json:"status"`
	SupervisorID      string   `json:"supervisor_id"`
	MonthlyTarget     int      `json:"monthly_target"`
	RoundRobinEnabled bool     `json:"round_robin_enabled"`
	// Password opsional: diisi saat owner men-set/mengganti kredensial login PIC.
	// Kosong = tidak mengubah password (saat update) / tanpa login (saat create).
	Password string `json:"password,omitempty"`
}

type PICPerformance struct {
	ID                 uuid.UUID `db:"id" json:"id"`
	Name               string    `db:"name" json:"name"`
	Email              string    `db:"email" json:"email"`
	Role               string    `db:"role" json:"role"`
	Status             string    `db:"status" json:"status"`
	MonthlyTarget      int       `db:"monthly_target" json:"monthly_target"`
	ActiveLeads        int       `db:"active_leads" json:"active_leads"`
	TotalLeads         int       `db:"total_leads" json:"total_leads"`
	WonThisMonth       int       `db:"won_this_month" json:"won_this_month"`
	LostThisMonth      int       `db:"lost_this_month" json:"lost_this_month"`
	FollowUpsThisMonth int       `db:"followups_this_month" json:"followups_this_month"`
	ConversionRate     float64   `db:"conversion_rate" json:"conversion_rate"`
	AvgResponseMinutes float64   `db:"avg_response_minutes" json:"avg_response_minutes"`
}

func (r *Repository) ListPICMembers(ctx context.Context) ([]PICMember, error) {
	out := []PICMember{}
	err := r.db.SelectContext(ctx, &out, `
		SELECT p.id, p.name, p.email, p.role, p.permission_keys, p.status,
			p.supervisor_id, COALESCE(s.name,'') supervisor_name, p.monthly_target,
			p.round_robin_enabled, (p.password_hash <> '') AS has_login,
			p.last_assigned_at::text, p.created_at::text, p.updated_at::text
		FROM crm_pic_members p
		LEFT JOIN crm_pic_members s ON s.id = p.supervisor_id
		ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'leave' THEN 1 ELSE 2 END, p.name`)
	return out, err
}

func normalizePICInput(in *PICInput) (*uuid.UUID, error) {
	in.Name = strings.TrimSpace(in.Name)
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	in.Role = strings.ToLower(strings.TrimSpace(in.Role))
	in.Status = strings.ToLower(strings.TrimSpace(in.Status))
	if in.Name == "" || !strings.Contains(in.Email, "@") {
		return nil, errors.New("nama dan email PIC wajib valid")
	}
	if !validPICRoles[in.Role] {
		return nil, errors.New("role PIC tidak valid")
	}
	if !validPICStatuses[in.Status] {
		return nil, errors.New("status PIC tidak valid")
	}
	if in.MonthlyTarget < 0 {
		return nil, errors.New("target bulanan tidak boleh negatif")
	}
	if strings.TrimSpace(in.SupervisorID) == "" {
		return nil, nil
	}
	id, err := uuid.Parse(in.SupervisorID)
	if err != nil {
		return nil, errors.New("supervisor_id tidak valid")
	}
	return &id, nil
}

func defaultPICPermissions(role string) []string {
	switch role {
	case "admin":
		return []string{"leads.read", "leads.update", "leads.assign", "team.manage", "reports.read"}
	case "supervisor":
		return []string{"leads.read", "leads.update", "leads.assign", "reports.read"}
	default:
		return []string{"leads.read", "leads.update"}
	}
}

func (r *Repository) CreatePICMember(ctx context.Context, in PICInput) (uuid.UUID, error) {
	supervisorID, err := normalizePICInput(&in)
	if err != nil {
		return uuid.Nil, err
	}
	if len(in.PermissionKeys) == 0 {
		in.PermissionKeys = defaultPICPermissions(in.Role)
	}
	passwordHash, err := hashPICPassword(in.Password)
	if err != nil {
		return uuid.Nil, err
	}
	var id uuid.UUID
	err = r.db.GetContext(ctx, &id, `
		INSERT INTO crm_pic_members (name,email,role,permission_keys,status,supervisor_id,monthly_target,round_robin_enabled,password_hash)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, in.Name, in.Email, in.Role,
		pq.Array(in.PermissionKeys), in.Status, supervisorID, in.MonthlyTarget, in.RoundRobinEnabled, passwordHash)
	return id, err
}

func (r *Repository) UpdatePICMember(ctx context.Context, id uuid.UUID, in PICInput) error {
	supervisorID, err := normalizePICInput(&in)
	if err != nil {
		return err
	}
	if supervisorID != nil && *supervisorID == id {
		return errors.New("PIC tidak dapat menjadi supervisor dirinya sendiri")
	}
	if len(in.PermissionKeys) == 0 {
		in.PermissionKeys = defaultPICPermissions(in.Role)
	}
	res, err := r.db.ExecContext(ctx, `
		UPDATE crm_pic_members SET name=$2,email=$3,role=$4,permission_keys=$5,status=$6,
			supervisor_id=$7,monthly_target=$8,round_robin_enabled=$9,updated_at=now()
		WHERE id=$1`, id, in.Name, in.Email, in.Role, pq.Array(in.PermissionKeys), in.Status,
		supervisorID, in.MonthlyTarget, in.RoundRobinEnabled)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errNotFound
	}
	// Ganti password hanya bila diisi (kosong = biarkan kredensial lama).
	if strings.TrimSpace(in.Password) != "" {
		passwordHash, hErr := hashPICPassword(in.Password)
		if hErr != nil {
			return hErr
		}
		if _, hErr = r.db.ExecContext(ctx, `UPDATE crm_pic_members SET password_hash=$2, updated_at=now() WHERE id=$1`, id, passwordHash); hErr != nil {
			return hErr
		}
	}
	// Email adalah identitas assignment kompatibel dengan sistem lama.
	// Dua perintah terpisah: driver menolak beberapa statement berparameter.
	if _, err = r.db.ExecContext(ctx, `
		UPDATE leads SET owner_admin=$2, updated_at=now() WHERE owner_pic_id=$1`, id, in.Email); err != nil {
		return err
	}
	_, err = r.db.ExecContext(ctx, `
		UPDATE whatsapp_contacts c SET assignee=$2, updated_at=now()
		FROM leads l WHERE l.contact_id=c.id AND l.owner_pic_id=$1`, id, in.Email)
	return err
}

// ArchivePICMember menonaktifkan PIC lalu melepas lead aktifnya (non-terminal)
// kembali ke pool tanpa owner, supaya bisa dibagikan ulang. Lead won/lost tetap
// terhubung untuk histori. Mengembalikan jumlah lead yang dilepas.
func (r *Repository) ArchivePICMember(ctx context.Context, id uuid.UUID) (int, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	res, err := tx.ExecContext(ctx, `UPDATE crm_pic_members SET status='inactive', round_robin_enabled=false, updated_at=now() WHERE id=$1`, id)
	if err != nil {
		return 0, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return 0, errNotFound
	}

	// Catat aktivitas "dilepas" per lead aktif sebelum owner dikosongkan.
	// to_value kosong pada event assigned = lead dilepas ke pool (tanpa owner).
	if _, err = tx.ExecContext(ctx, `
		INSERT INTO crm_lead_activities(lead_id,pic_id,event_type,from_value,to_value)
		SELECT id,$1,'assigned',COALESCE(owner_admin,''),'' FROM leads
		WHERE owner_pic_id=$1 AND stage NOT IN ('won','lost')`, id); err != nil {
		return 0, err
	}
	// Kosongkan assignee kontak WA untuk lead aktif yang dilepas.
	if _, err = tx.ExecContext(ctx, `
		UPDATE whatsapp_contacts c SET assignee='', updated_at=now()
		FROM leads l WHERE l.contact_id=c.id AND l.owner_pic_id=$1 AND l.stage NOT IN ('won','lost')`, id); err != nil {
		return 0, err
	}
	rel, err := tx.ExecContext(ctx, `
		UPDATE leads SET owner_pic_id=NULL, owner_admin='', updated_at=now()
		WHERE owner_pic_id=$1 AND stage NOT IN ('won','lost')`, id)
	if err != nil {
		return 0, err
	}
	released, _ := rel.RowsAffected()

	if err = tx.Commit(); err != nil {
		return 0, err
	}
	return int(released), nil
}

func (r *Repository) PICPerformance(ctx context.Context) ([]PICPerformance, error) {
	out := []PICPerformance{}
	err := r.db.SelectContext(ctx, &out, `
		SELECT p.id,p.name,p.email,p.role,p.status,p.monthly_target,
			COALESCE(s.active_leads,0)::int active_leads, COALESCE(s.total_leads,0)::int total_leads,
			COALESCE(s.won_this_month,0)::int won_this_month, COALESCE(s.lost_this_month,0)::int lost_this_month,
			COALESCE(a.followups_this_month,0)::int followups_this_month,
			COALESCE(s.conversion_rate,0)::float8 conversion_rate,
			COALESCE(s.avg_response_minutes,0)::float8 avg_response_minutes
		FROM crm_pic_members p
		LEFT JOIN LATERAL (
			SELECT count(*) FILTER (WHERE stage NOT IN ('won','lost')) active_leads,
				count(*) total_leads,
				count(*) FILTER (WHERE stage='won' AND updated_at >= date_trunc('month',now())) won_this_month,
				count(*) FILTER (WHERE stage='lost' AND updated_at >= date_trunc('month',now())) lost_this_month,
				CASE WHEN count(*) FILTER (WHERE stage IN ('won','lost'))=0 THEN 0 ELSE
					round(100.0*count(*) FILTER (WHERE stage='won')/count(*) FILTER (WHERE stage IN ('won','lost')),1) END conversion_rate,
				round(avg(extract(epoch from (first_contacted_at-created_at))/60.0)
					FILTER (WHERE first_contacted_at IS NOT NULL),1) avg_response_minutes
			FROM leads WHERE owner_pic_id=p.id
		) s ON true
		LEFT JOIN LATERAL (
			SELECT count(*) followups_this_month FROM crm_lead_activities
			WHERE pic_id=p.id AND event_type IN ('outreach','stage_changed','note')
				AND created_at >= date_trunc('month',now())
		) a ON true
		ORDER BY won_this_month DESC, active_leads ASC, p.name`)
	return out, err
}

// AutoAssignUnowned membagi lead tanpa PIC memakai round-robin least-recently-assigned.
func (r *Repository) AutoAssignUnowned(ctx context.Context, limit int) (int, error) {
	if limit <= 0 || limit > 1000 {
		limit = 100
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	rows, err := tx.QueryxContext(ctx, `SELECT id, contact_id FROM leads WHERE owner_pic_id IS NULL AND stage NOT IN ('won','lost') ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED`, limit)
	if err != nil {
		return 0, err
	}
	type item struct {
		id        uuid.UUID
		contactID *uuid.UUID
	}
	var items []item
	for rows.Next() {
		var x item
		if err := rows.Scan(&x.id, &x.contactID); err != nil {
			rows.Close()
			return 0, err
		}
		items = append(items, x)
	}
	rows.Close()
	assigned := 0
	for _, lead := range items {
		var pic struct {
			ID    uuid.UUID `db:"id"`
			Email string    `db:"email"`
		}
		err := tx.GetContext(ctx, &pic, `SELECT id,email FROM crm_pic_members WHERE status='active' AND round_robin_enabled=true AND 'leads.update'=ANY(permission_keys) ORDER BY last_assigned_at ASC NULLS FIRST, created_at FOR UPDATE SKIP LOCKED LIMIT 1`)
		if errors.Is(err, sql.ErrNoRows) {
			break
		}
		if err != nil {
			return 0, err
		}
		if _, err = tx.ExecContext(ctx, `UPDATE leads SET owner_pic_id=$2,owner_admin=$3,updated_at=now() WHERE id=$1`, lead.id, pic.ID, pic.Email); err != nil {
			return 0, err
		}
		if lead.contactID != nil {
			if _, err = tx.ExecContext(ctx, `UPDATE whatsapp_contacts SET assignee=$2,updated_at=now() WHERE id=$1`, *lead.contactID, pic.Email); err != nil {
				return 0, err
			}
		}
		if _, err = tx.ExecContext(ctx, `UPDATE crm_pic_members SET last_assigned_at=now() WHERE id=$1`, pic.ID); err != nil {
			return 0, err
		}
		_, _ = tx.ExecContext(ctx, `INSERT INTO crm_lead_activities(lead_id,pic_id,event_type,to_value) VALUES($1,$2,'assigned',$3)`, lead.id, pic.ID, pic.Email)
		assigned++
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return assigned, nil
}

func (r *Repository) PICSettings(ctx context.Context) (bool, error) {
	var enabled bool
	err := r.db.GetContext(ctx, &enabled, `SELECT auto_distribution_enabled FROM crm_pic_settings WHERE singleton=true`)
	return enabled, err
}

func (r *Repository) SetPICSettings(ctx context.Context, enabled bool) error {
	_, err := r.db.ExecContext(ctx, `UPDATE crm_pic_settings SET auto_distribution_enabled=$1,updated_at=now() WHERE singleton=true`, enabled)
	return err
}

func (h *Handler) ListPICMembers(c *gin.Context) {
	out, err := h.repo.ListPICMembers(c.Request.Context())
	if err != nil {
		c.JSON(500, gin.H{"error": err.Error()})
		return
	}
	c.JSON(200, gin.H{"members": out})
}
func (h *Handler) CreatePICMember(c *gin.Context) {
	var in PICInput
	if c.ShouldBindJSON(&in) != nil {
		c.JSON(400, gin.H{"error": "payload tidak valid"})
		return
	}
	id, err := h.repo.CreatePICMember(c.Request.Context(), in)
	if err != nil {
		c.JSON(400, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}
func (h *Handler) UpdatePICMember(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(400, gin.H{"error": "id tidak valid"})
		return
	}
	var in PICInput
	if c.ShouldBindJSON(&in) != nil {
		c.JSON(400, gin.H{"error": "payload tidak valid"})
		return
	}
	if err = h.repo.UpdatePICMember(c.Request.Context(), id, in); err != nil {
		c.JSON(400, gin.H{"error": err.Error()})
		return
	}
	c.JSON(200, gin.H{"message": "PIC diperbarui"})
}
func (h *Handler) ArchivePICMember(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(400, gin.H{"error": "id tidak valid"})
		return
	}
	released, err := h.repo.ArchivePICMember(c.Request.Context(), id)
	if err != nil {
		c.JSON(400, gin.H{"error": err.Error()})
		return
	}
	c.JSON(200, gin.H{"message": "PIC dinonaktifkan", "released": released})
}
func (h *Handler) PICDashboard(c *gin.Context) {
	out, err := h.repo.PICPerformance(c.Request.Context())
	if err != nil {
		c.JSON(500, gin.H{"error": err.Error()})
		return
	}
	enabled, _ := h.repo.PICSettings(c.Request.Context())
	c.JSON(200, gin.H{"members": out, "auto_distribution_enabled": enabled})
}
func (h *Handler) AutoAssign(c *gin.Context) {
	var req struct {
		Limit int `json:"limit"`
	}
	_ = c.ShouldBindJSON(&req)
	n, err := h.repo.AutoAssignUnowned(c.Request.Context(), req.Limit)
	if err != nil {
		c.JSON(500, gin.H{"error": err.Error()})
		return
	}
	c.JSON(200, gin.H{"assigned": n})
}
func (h *Handler) UpdatePICSettings(c *gin.Context) {
	var req struct {
		Enabled bool `json:"enabled"`
	}
	if c.ShouldBindJSON(&req) != nil {
		c.JSON(400, gin.H{"error": "payload tidak valid"})
		return
	}
	if err := h.repo.SetPICSettings(c.Request.Context(), req.Enabled); err != nil {
		c.JSON(500, gin.H{"error": err.Error()})
		return
	}
	c.JSON(200, gin.H{"message": "pengaturan distribusi diperbarui"})
}

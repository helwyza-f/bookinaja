package leads

// Ruang kerja outreach: daftar sederhana untuk orang yang menghubungi prospek
// (anggota tim dengan akses terbatas), template pesan bersama, dan ringkasan
// hasil untuk pemilik.

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const templateSettingKey = "leads_outreach_template"

// validWA = nomor HP Indonesia yang sudah dinormalisasi (telepon kantor bukan).
var validWA = regexp.MustCompile(`^628[0-9]{7,12}$`)

const validWASQL = `l.phone_norm ~ '^628[0-9]{7,12}$'`

var (
	errPhoneInvalid = errors.New("nomor HP tidak valid, contoh: 081234567890")
	errPhoneTaken   = errors.New("nomor ini sudah dipakai lead lain")
)

// outreachScopeSQL = lead yang boleh dilihat & dicatat anggota terbatas: calon
// klien di luar chat WhatsApp Bookinaja, atau yang memang pernah dihubungi tim.
// Klien (trial/won) tidak termasuk.
const outreachScopeSQL = `
	l.converted_tenant_id IS NULL AND l.stage NOT IN ('trial','won')
	AND (l.contact_id IS NULL OR EXISTS (
		SELECT 1 FROM crm_lead_activities a
		JOIN crm_pic_members m ON lower(m.email) = lower(a.actor_email)
		WHERE a.lead_id = l.id AND a.event_type = 'outreach'))`

// interestedSQL = pernah menyatakan tertarik dan belum menolak. Pesan lanjutan
// yang belum dibalas tidak menghapusnya dari daftar.
const interestedSQL = `
	l.last_contact_outcome NOT IN ('not_interested','wrong_number') AND EXISTS (
		SELECT 1 FROM crm_lead_activities i WHERE i.lead_id = l.id
		AND i.event_type = 'outreach' AND split_part(i.to_value,'|',1) = 'interested')`

// limitedMember: anggota tim tanpa izin mengatur lead (hanya outreach).
func limitedMember(c *gin.Context) bool {
	if c.GetString("userRole") != "crm_pic" {
		return false
	}
	return !slices.Contains(c.GetStringSlice("picPermissions"), "leads.assign")
}

// ensureInScope menolak anggota terbatas yang membuka lead di luar jatahnya.
// Mengembalikan false bila respons sudah dikirim.
func (h *Handler) ensureInScope(c *gin.Context, id uuid.UUID) bool {
	if !limitedMember(c) {
		return true
	}
	var ok bool
	err := h.repo.db.GetContext(c.Request.Context(), &ok,
		`SELECT EXISTS (SELECT 1 FROM leads l WHERE l.id=$1 AND `+outreachScopeSQL+`)`, id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal memeriksa akses lead"})
		return false
	}
	if !ok {
		c.JSON(http.StatusNotFound, gin.H{"error": errNotFound.Error()})
		return false
	}
	return true
}

// WorkLead = lead + catatan kontak terakhir, supaya tahu harus lanjut dari mana.
type WorkLead struct {
	Lead
	LastRemark string `db:"last_remark" json:"last_remark"`
}

type Worklist struct {
	Prospects     []WorkLead `json:"prospects"`
	ProspectsLeft int        `json:"prospects_left"` // semua yang siap dihubungi, bukan cuma jatah hari ini
	FollowUps     []WorkLead `json:"follow_ups"`
	Interested    []WorkLead `json:"interested"`
	MissingPhone  []WorkLead `json:"missing_phone"`
	Quota         int        `json:"quota"`
	DoneToday     int        `json:"done_today"`
	Template      string     `json:"template"`
}

const workSelect = `
	SELECT l.*, COALESCE((SELECT split_part(a.to_value,'|',2) FROM crm_lead_activities a
		WHERE a.lead_id = l.id AND a.event_type = 'outreach'
		ORDER BY a.created_at DESC LIMIT 1),'') AS last_remark
	FROM leads l WHERE ` + outreachScopeSQL

const readyProspectSQL = `
	l.stage='new' AND l.contact_id IS NULL AND l.first_contacted_at IS NULL
	AND l.next_follow_up_at IS NULL AND ` + validWASQL

const startOfTodaySQL = `date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'`

func (r *Repository) Worklist(ctx context.Context, quota int) (*Worklist, error) {
	out := &Worklist{Prospects: []WorkLead{}, FollowUps: []WorkLead{}, Interested: []WorkLead{}, MissingPhone: []WorkLead{}, Quota: quota}
	if err := r.db.GetContext(ctx, &out.DoneToday, `
		SELECT count(*) FROM leads WHERE contact_id IS NULL AND first_contacted_at >= `+startOfTodaySQL); err != nil {
		return nil, err
	}
	if err := r.db.GetContext(ctx, &out.ProspectsLeft, `SELECT count(*) FROM leads l WHERE `+readyProspectSQL); err != nil {
		return nil, err
	}
	if left := quota - out.DoneToday; left > 0 {
		if err := r.db.SelectContext(ctx, &out.Prospects, workSelect+` AND `+readyProspectSQL+`
			ORDER BY CASE l.priority WHEN 'prioritize' THEN 0 ELSE 1 END,
				CASE l.fit WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
				l.review_count DESC, l.created_at, l.name
			LIMIT $1`, left); err != nil {
			return nil, err
		}
	}
	if err := r.db.SelectContext(ctx, &out.FollowUps, workSelect+`
		AND l.stage <> 'lost' AND l.next_follow_up_at < `+startOfTodaySQL+` + interval '1 day'
		ORDER BY l.next_follow_up_at LIMIT 200`); err != nil {
		return nil, err
	}
	if err := r.db.SelectContext(ctx, &out.Interested, workSelect+`
		AND l.stage <> 'lost' AND `+interestedSQL+`
		ORDER BY l.last_contacted_at DESC LIMIT 200`); err != nil {
		return nil, err
	}
	if err := r.db.SelectContext(ctx, &out.MissingPhone, workSelect+`
		AND l.contact_id IS NULL AND l.stage <> 'lost'
		AND (NOT (`+validWASQL+`) OR l.last_contact_outcome = 'wrong_number')
		ORDER BY CASE l.priority WHEN 'prioritize' THEN 0 ELSE 1 END, l.city, l.name LIMIT 300`); err != nil {
		return nil, err
	}
	tpl, err := r.OutreachTemplate(ctx)
	if err != nil {
		return nil, err
	}
	out.Template = tpl
	return out, nil
}

// OutreachTemplate mengembalikan template bersama; kosong = pakai bawaan panel.
func (r *Repository) OutreachTemplate(ctx context.Context) (string, error) {
	var raw []byte
	err := r.db.GetContext(ctx, &raw, `SELECT value_json FROM platform_feature_settings WHERE key=$1`, templateSettingKey)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	var v struct {
		Text string `json:"text"`
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		return "", err
	}
	return v.Text, nil
}

func (r *Repository) SaveOutreachTemplate(ctx context.Context, text string) error {
	raw, err := json.Marshal(map[string]string{"text": text})
	if err != nil {
		return err
	}
	_, err = r.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at) VALUES ($1, $2::jsonb, NOW())
		ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`, templateSettingKey, string(raw))
	return err
}

// SetPhone melengkapi/mengganti nomor HP. Lead yang tadinya "nomor salah"
// kembali jadi prospek baru supaya masuk jatah harian lagi.
func (r *Repository) SetPhone(ctx context.Context, id uuid.UUID, phone, actorEmail string) error {
	norm := normalizePhone(phone)
	if !validWA.MatchString(norm) {
		return errPhoneInvalid
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var taken bool
	if err := tx.GetContext(ctx, &taken, `SELECT EXISTS (SELECT 1 FROM leads WHERE phone_norm=$1 AND id<>$2)`, norm, id); err != nil {
		return err
	}
	if taken {
		return errPhoneTaken
	}
	var before string
	if err := tx.GetContext(ctx, &before, `SELECT phone FROM leads WHERE id=$1 FOR UPDATE`, id); errors.Is(err, sql.ErrNoRows) {
		return errNotFound
	} else if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE leads SET phone=$2, phone_norm=$3,
			stage = CASE WHEN last_contact_outcome='wrong_number' AND stage='contacted' THEN 'new' ELSE stage END,
			first_contacted_at = CASE WHEN last_contact_outcome='wrong_number' THEN NULL ELSE first_contacted_at END,
			last_contacted_at = CASE WHEN last_contact_outcome='wrong_number' THEN NULL ELSE last_contacted_at END,
			last_contact_outcome = CASE WHEN last_contact_outcome='wrong_number' THEN '' ELSE last_contact_outcome END,
			last_activity_at=now(), updated_at=now()
		WHERE id=$1`, id, "+"+norm, norm); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO crm_lead_activities(lead_id,pic_id,actor_email,event_type,from_value,to_value)
		SELECT id,owner_pic_id,$2,'note',$3,$4 FROM leads WHERE id=$1`,
		id, actorEmail, before, "Nomor HP diisi: +"+norm); err != nil {
		return err
	}
	return tx.Commit()
}

// SummaryRow = jumlah lead (bukan jumlah pesan) menurut hasilnya.
type SummaryRow struct {
	Contacted  int `db:"contacted" json:"contacted"`
	Replied    int `db:"replied" json:"replied"`
	Interested int `db:"interested" json:"interested"`
	Trial      int `db:"trial" json:"trial"`
}

type SummaryMember struct {
	Email string `db:"email" json:"email"`
	Name  string `db:"name" json:"name"`
	SummaryRow
}

type Summary struct {
	Days int `json:"days"`
	SummaryRow
	ReadyLeft int             `json:"ready_left"`
	Members   []SummaryMember `json:"members"`
}

const summaryActsSQL = `
	WITH acts AS (
		SELECT a.lead_id, lower(a.actor_email) AS email, split_part(a.to_value,'|',1) AS outcome,
			(l.converted_tenant_id IS NOT NULL OR l.stage IN ('trial','won')) AS trial
		FROM crm_lead_activities a JOIN leads l ON l.id = a.lead_id
		WHERE a.event_type='outreach' AND a.created_at >= ` + startOfTodaySQL + ` - make_interval(days => $1::int - 1)
	)`

const summaryCountsSQL = `
	count(DISTINCT lead_id) AS contacted,
	count(DISTINCT lead_id) FILTER (WHERE outcome IN ('connected','callback','interested','not_interested')) AS replied,
	count(DISTINCT lead_id) FILTER (WHERE outcome='interested') AS interested,
	count(DISTINCT lead_id) FILTER (WHERE trial) AS trial`

func (r *Repository) Summary(ctx context.Context, days int) (*Summary, error) {
	out := &Summary{Days: days, Members: []SummaryMember{}}
	if err := r.db.GetContext(ctx, &out.SummaryRow, summaryActsSQL+` SELECT `+summaryCountsSQL+` FROM acts`, days); err != nil {
		return nil, err
	}
	if err := r.db.SelectContext(ctx, &out.Members, summaryActsSQL+`
		SELECT acts.email, COALESCE(max(m.name),'') AS name, `+summaryCountsSQL+`
		FROM acts LEFT JOIN crm_pic_members m ON lower(m.email)=acts.email
		GROUP BY acts.email ORDER BY contacted DESC`, days); err != nil {
		return nil, err
	}
	err := r.db.GetContext(ctx, &out.ReadyLeft, `SELECT count(*) FROM leads l WHERE `+readyProspectSQL)
	return out, err
}

// --- Handler ---

// Worklist - GET /platform/leads/outreach.
func (h *Handler) Worklist(c *gin.Context) {
	out, err := h.repo.Worklist(c.Request.Context(), prospectQuota)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, out)
}

// SetPhone - POST /platform/leads/:id/phone.
func (h *Handler) SetPhone(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id tidak valid"})
		return
	}
	var req struct {
		Phone string `json:"phone"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	if !h.ensureInScope(c, id) {
		return
	}
	switch err := h.repo.SetPhone(c.Request.Context(), id, req.Phone, c.GetString("userEmail")); {
	case err == nil:
		c.JSON(http.StatusOK, gin.H{"message": "nomor tersimpan"})
	case errors.Is(err, errPhoneInvalid):
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
	case errors.Is(err, errPhoneTaken):
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
	case errors.Is(err, errNotFound):
		c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
	default:
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
	}
}

// Summary - GET /platform/leads/outreach-summary?days=7.
func (h *Handler) Summary(c *gin.Context) {
	days, _ := strconv.Atoi(c.Query("days"))
	if days <= 0 || days > 365 {
		days = 7
	}
	out, err := h.repo.Summary(c.Request.Context(), days)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, out)
}

// GetTemplate - GET /platform/leads/outreach-template.
func (h *Handler) GetTemplate(c *gin.Context) {
	text, err := h.repo.OutreachTemplate(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"template": text})
}

// PutTemplate - PUT /platform/leads/outreach-template.
func (h *Handler) PutTemplate(c *gin.Context) {
	var req struct {
		Template string `json:"template"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	text := strings.TrimSpace(req.Template)
	if len([]rune(text)) > 1500 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "template maksimal 1500 karakter"})
		return
	}
	if err := h.repo.SaveOutreachTemplate(c.Request.Context(), text); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"template": text})
}

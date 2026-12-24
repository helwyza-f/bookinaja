package leads

// Tabel leads: satu daftar dengan SATU status per lead, dihitung dari tahap,
// chat, hasil kontak, dan jadwal follow-up. Dipakai owner dan tim outreach.

import (
	"context"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

// Batas prospek baru per hari supaya nomor pengirim aman.
const prospectQuota = 20

// Urutan = urutan kerja: yang paling perlu ditindak di atas.
var tableStatuses = []string{"reply", "follow_up", "interested", "new", "contacted", "no_phone", "trial", "client", "lost"}

const needsReplySQL = `
	c.last_inbound_at > now() - interval '14 days'
	AND c.last_inbound_at > COALESCE(l.last_contacted_at, 'epoch')
	AND c.last_inbound_at > COALESCE((SELECT max(m.created_at) FROM whatsapp_messages m
		WHERE m.contact_id=c.id AND m.direction='out' AND m.auto_reply=''), 'epoch')`

const tableStatusSQL = `CASE
	WHEN l.stage = 'lost' THEN 'lost'
	WHEN ` + needsReplySQL + ` THEN 'reply'
	WHEN l.stage = 'won' THEN 'client'
	WHEN l.stage = 'trial' OR l.converted_tenant_id IS NOT NULL THEN 'trial'
	WHEN l.last_contact_outcome = 'wrong_number' THEN 'no_phone'
	WHEN l.next_follow_up_at < ` + startOfTodaySQL + ` + interval '1 day' THEN 'follow_up'
	WHEN l.stage = 'demo' OR (` + interestedSQL + `) THEN 'interested'
	WHEN ` + readyProspectSQL + ` THEN 'new'
	WHEN l.contact_id IS NULL AND l.first_contacted_at IS NULL AND NOT (` + validWASQL + `) THEN 'no_phone'
	ELSE 'contacted' END`

// handlerSQL = siapa yang terakhir menghubungi: anggota tim (email) atau
// "admin". Balasan lewat WA Inbox hanya bisa dari admin.
const handlerSQL = `COALESCE((SELECT COALESCE(NULLIF(lower(h.actor_email),''),'admin') FROM crm_lead_activities h
	WHERE h.lead_id = l.id AND h.event_type = 'outreach' ORDER BY h.created_at DESC LIMIT 1),
	(SELECT 'admin' FROM whatsapp_messages hm WHERE hm.contact_id = l.contact_id
		AND hm.direction = 'out' AND hm.auto_reply = '' LIMIT 1), '')`

const prospectOrder = `CASE priority WHEN 'prioritize' THEN 0 ELSE 1 END,
	CASE fit WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, review_count DESC, created_at, name, id`

type TableFilter struct {
	Status, Q, City, Group, Handler, Fit, BatchID, ContactID string
	Limit, Offset                                            int
}

type TableLead struct {
	Lead
	Status          string     `db:"status" json:"status"`
	CategoryGroup   string     `db:"category_group" json:"category_group"`
	Handler         string     `db:"handler" json:"handler"`           // email anggota tim / "admin"
	HandlerName     string     `db:"handler_name" json:"handler_name"` // kosong = admin atau belum ada
	LastRemark      string     `db:"last_remark" json:"last_remark"`
	LastInboundAt   *time.Time `db:"last_inbound_at" json:"last_inbound_at,omitempty"`
	LastInboundText string     `db:"last_inbound_text" json:"last_inbound_text"`
}

type Handled struct {
	Key  string `db:"handler" json:"key"`
	Name string `db:"handler_name" json:"name"`
}

type LeadTable struct {
	Leads     []TableLead     `json:"leads"`
	Total     int             `json:"total"`
	Counts    map[string]int  `json:"counts"` // per status, mengikuti filter lain
	Cities    []string        `json:"cities"`
	Groups    []CategoryGroup `json:"groups"`   // daftar baku jenis usaha
	Handlers  []Handled       `json:"handlers"` // yang pernah menghubungi lead
	Quota     int             `json:"quota"`
	DoneToday int             `json:"done_today"`
	ReadyLeft int             `json:"ready_left"`
	Template  string          `json:"template"`
}

func (r *Repository) Table(ctx context.Context, f TableFilter) (*LeadTable, error) {
	out := &LeadTable{Leads: []TableLead{}, Counts: map[string]int{}, Cities: []string{}, Groups: categoryGroups, Handlers: []Handled{}, Quota: prospectQuota}
	if err := r.db.GetContext(ctx, &out.DoneToday, `
		SELECT count(*) FROM leads WHERE contact_id IS NULL AND first_contacted_at >= `+startOfTodaySQL); err != nil {
		return nil, err
	}
	if err := r.db.GetContext(ctx, &out.ReadyLeft, `SELECT count(*) FROM leads l WHERE `+readyProspectSQL); err != nil {
		return nil, err
	}

	base := `WITH t AS (
		SELECT l.*, ` + tableStatusSQL + ` AS status, ` + categoryGroupSQL + ` AS category_group,
			` + handlerSQL + ` AS handler,
			COALESCE((SELECT p.name FROM crm_pic_members p WHERE lower(p.email) = ` + handlerSQL + ` LIMIT 1),'') AS handler_name,
			c.last_inbound_at,
			COALESCE((SELECT CASE WHEN split_part(a.to_value,'|',2) LIKE 'followup:%' THEN '' ELSE split_part(a.to_value,'|',2) END
				FROM crm_lead_activities a
				WHERE a.lead_id = l.id AND a.event_type = 'outreach'
				ORDER BY a.created_at DESC LIMIT 1),'') AS last_remark,
			COALESCE((SELECT left(m.body,160) FROM whatsapp_messages m
				WHERE m.contact_id = c.id AND m.direction = 'in'
				ORDER BY m.created_at DESC LIMIT 1),'') AS last_inbound_text
		FROM leads l LEFT JOIN whatsapp_contacts c ON c.id = l.contact_id)`

	conds, args := []string{"TRUE"}, []any{}
	add := func(cond, val string) {
		if val == "" {
			return
		}
		args = append(args, val)
		conds = append(conds, strings.ReplaceAll(cond, "?", fmt.Sprintf("$%d", len(args))))
	}
	add("city = ?", f.City)
	add("category_group = ?", f.Group)
	add("handler = ?", f.Handler)
	add("fit = ?", f.Fit)
	add("import_batch_id::text = ?", f.BatchID)
	add("contact_id::text = ?", f.ContactID)
	if q := strings.TrimSpace(f.Q); q != "" {
		add("(name ILIKE '%' || ? || '%' OR phone ILIKE '%' || ? || '%' OR business_category ILIKE '%' || ? || '%')", q)
		// 0812-3456 dan +62 812 3456 sama-sama ketemu.
		if norm := normalizePhone(q); len(norm) >= 5 {
			args = append(args, norm)
			last := len(conds) - 1
			conds[last] = fmt.Sprintf("(%s OR phone_norm LIKE '%%' || $%d || '%%')", conds[last], len(args))
		}
	}

	var counts []struct {
		Status string `db:"status"`
		N      int    `db:"n"`
	}
	where := " WHERE " + strings.Join(conds, " AND ")
	if err := r.db.SelectContext(ctx, &counts, base+` SELECT status, count(*) AS n FROM t`+where+` GROUP BY status`, args...); err != nil {
		return nil, err
	}
	for _, c := range counts {
		out.Counts[c.Status] = c.N
		if f.Status == "" || f.Status == c.Status {
			out.Total += c.N
		}
	}

	add("status = ?", f.Status)
	where = " WHERE " + strings.Join(conds, " AND ")
	if f.Limit <= 0 || f.Limit > 5000 {
		f.Limit = 50
	}
	if err := r.db.SelectContext(ctx, &out.Leads, base+` SELECT * FROM t`+where+fmt.Sprintf(`
		ORDER BY array_position(ARRAY['%s'], status),
			CASE WHEN status='follow_up' THEN next_follow_up_at END,
			CASE WHEN status NOT IN ('new','no_phone') THEN GREATEST(last_contacted_at, last_inbound_at, last_activity_at) END DESC NULLS LAST,
			%s LIMIT %d OFFSET %d`, strings.Join(tableStatuses, "','"), prospectOrder, f.Limit, max(0, f.Offset)), args...); err != nil {
		return nil, err
	}

	if err := r.db.SelectContext(ctx, &out.Cities, base+` SELECT DISTINCT city FROM t WHERE city <> '' ORDER BY 1`); err != nil {
		return nil, err
	}
	if err := r.db.SelectContext(ctx, &out.Handlers, base+` SELECT DISTINCT handler, handler_name FROM t WHERE handler <> '' ORDER BY 2, 1`); err != nil {
		return nil, err
	}
	var err error
	out.Template, err = r.OutreachTemplate(ctx)
	return out, err
}

// Table - GET /platform/leads/table.
func (h *Handler) Table(c *gin.Context) {
	limit, _ := strconv.Atoi(c.Query("limit"))
	offset, _ := strconv.Atoi(c.Query("offset"))
	out, err := h.repo.Table(c.Request.Context(), TableFilter{
		Status:    c.Query("status"),
		Q:         c.Query("q"),
		City:      c.Query("city"),
		Group:     c.Query("group"),
		Handler:   c.Query("handler"),
		Fit:       canonFit(c.Query("fit")),
		BatchID:   c.Query("batch_id"),
		ContactID: c.Query("contact_id"),
		Limit:     limit,
		Offset:    offset,
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, out)
}

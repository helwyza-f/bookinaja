package leads

// "Hari ini" = daftar kerja harian untuk operasional solo: siapa yang perlu
// dibalas / dihubungi hari ini, tanpa harus menyaring tabel ratusan baris.

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// TodayLead = lead + konteks chat WhatsApp-nya (bila tertaut ke kontak WA).
type TodayLead struct {
	Lead
	WASource        string     `db:"wa_source" json:"wa_source"`
	WASourceDetail  string     `db:"wa_source_detail" json:"wa_source_detail"`
	UnreadIn        int        `db:"unread_in" json:"unread_in"`
	LastInboundAt   *time.Time `db:"last_inbound_at" json:"last_inbound_at,omitempty"`
	LastInboundText string     `db:"last_inbound_text" json:"last_inbound_text"`
}

// Today = tiga daftar kerja.
// prospectQuota = batas prospek baru per hari supaya nomor pengirim aman.
const prospectQuota = 20

type Today struct {
	// Chat masuk yang belum dibalas manusia (balasan bot tidak dihitung).
	Unanswered []TodayLead `json:"unanswered"`
	// Follow-up yang jatuh tempo hari ini atau terlambat.
	FollowUps []TodayLead `json:"follow_ups"`
	// Lead panas (fit=high) yang belum disentuh >= 3 hari.
	HotIdle []TodayLead `json:"hot_idle"`
	// Sudah menyatakan tertarik, menunggu ditindaklanjuti.
	Interested []TodayLead `json:"interested"`
	// Jatah prospek baru hari ini (hasil import yg belum pernah dihubungi),
	// panas & ulasan terbanyak dulu. Dibatasi agar kontak keluar bertahap.
	Prospects     []TodayLead `json:"prospects"`
	ProspectQuota int         `json:"prospect_quota"`
	ProspectsDone int         `json:"prospects_done"` // prospek yg dihubungi hari ini
}

const todaySelect = `
	SELECT l.*,
		COALESCE(c.source,'') AS wa_source,
		COALESCE(c.source_detail,'') AS wa_source_detail,
		COALESCE(c.unread_in,0) AS unread_in,
		c.last_inbound_at,
		COALESCE((SELECT left(m.body,160) FROM whatsapp_messages m
			WHERE m.contact_id=c.id AND m.direction='in'
			ORDER BY m.created_at DESC LIMIT 1),'') AS last_inbound_text
	FROM leads l
	LEFT JOIN whatsapp_contacts c ON c.id = l.contact_id`

// Today menyusun daftar kerja harian (zona Asia/Jakarta utk "hari ini").
func (r *Repository) Today(ctx context.Context, quota int) (*Today, error) {
	out := &Today{Unanswered: []TodayLead{}, FollowUps: []TodayLead{}, HotIdle: []TodayLead{}, Interested: []TodayLead{}, Prospects: []TodayLead{}, ProspectQuota: quota}
	// Prospek yg sudah dihubungi pertama kali hari ini (WIB) mengurangi jatah.
	if err := r.db.GetContext(ctx, &out.ProspectsDone, `
		SELECT count(*) FROM leads WHERE contact_id IS NULL
		  AND first_contacted_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'`); err != nil {
		return nil, err
	}
	if left := quota - out.ProspectsDone; left > 0 {
		if err := r.db.SelectContext(ctx, &out.Prospects, todaySelect+`
			WHERE l.stage='new' AND l.contact_id IS NULL AND l.first_contacted_at IS NULL
			  AND `+validWASQL+` AND l.next_follow_up_at IS NULL
			ORDER BY CASE l.fit WHEN 'high' THEN 0 WHEN 'medium' THEN 1 WHEN '' THEN 2 ELSE 3 END,
				l.review_count DESC, l.rating DESC, l.created_at ASC
			LIMIT $1`, left); err != nil {
			return nil, err
		}
	}
	if err := r.db.SelectContext(ctx, &out.Unanswered, todaySelect+`
		WHERE l.stage <> 'lost' AND c.last_inbound_at IS NOT NULL -- klien ('won') tetap perlu dibalas
		  AND c.last_inbound_at > COALESCE((SELECT max(m.created_at) FROM whatsapp_messages m
				WHERE m.contact_id=c.id AND m.direction='out' AND m.auto_reply=''), 'epoch')
		  AND c.last_inbound_at > now() - interval '14 days'
		ORDER BY c.last_inbound_at ASC
		LIMIT 50`); err != nil {
		return nil, err
	}
	if err := r.db.SelectContext(ctx, &out.FollowUps, todaySelect+`
		WHERE l.stage NOT IN ('won','lost') AND l.next_follow_up_at IS NOT NULL
		  AND l.next_follow_up_at < (date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') + interval '1 day') AT TIME ZONE 'Asia/Jakarta'
		ORDER BY l.next_follow_up_at ASC
		LIMIT 50`); err != nil {
		return nil, err
	}
	if err := r.db.SelectContext(ctx, &out.HotIdle, todaySelect+`
		WHERE l.stage NOT IN ('won','lost') AND l.fit='high' AND l.last_contact_outcome <> 'wrong_number' AND NOT (`+interestedSQL+`)
		  AND (l.first_contacted_at IS NOT NULL OR l.contact_id IS NOT NULL)
		  AND COALESCE(l.last_activity_at, l.created_at) < now() - interval '3 days'
		  AND (l.next_follow_up_at IS NULL OR l.next_follow_up_at > now())
		ORDER BY COALESCE(l.last_activity_at, l.created_at) ASC
		LIMIT 20`); err != nil {
		return nil, err
	}
	if err := r.db.SelectContext(ctx, &out.Interested, todaySelect+`
		WHERE l.stage NOT IN ('trial','won','lost') AND `+interestedSQL+`
		ORDER BY l.last_contacted_at DESC LIMIT 50`); err != nil {
		return nil, err
	}
	return out, nil
}

// Today - GET /platform/leads/today.
func (h *Handler) Today(c *gin.Context) {
	quota, _ := strconv.Atoi(c.Query("quota"))
	if quota <= 0 || quota > 200 {
		quota = prospectQuota
	}
	t, err := h.repo.Today(c.Request.Context(), quota)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, t)
}

// AppendGreetingAnswer menyimpan jawaban lead atas pertanyaan sapaan bot ke
// catatan lead (jenis bisnis, cabang, kebutuhan) supaya terbaca di Leads.
func (r *Repository) AppendGreetingAnswer(ctx context.Context, contactID uuid.UUID, text string) error {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}
	if rs := []rune(text); len(rs) > 1000 {
		text = string(rs[:1000])
	}
	_, err := r.db.ExecContext(ctx, `
		UPDATE leads SET
			note = CASE WHEN note='' THEN $2 ELSE note || E'\n\n' || $2 END,
			last_activity_at = now(), updated_at = now()
		WHERE contact_id=$1`, contactID, "Jawaban awal (WA): "+text)
	return err
}

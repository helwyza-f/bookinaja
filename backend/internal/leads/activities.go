package leads

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

var validOutreachChannels = map[string]bool{"call": true, "whatsapp": true}
var validOutreachOutcomes = map[string]bool{
	"connected": true, "no_answer": true, "busy": true, "callback": true,
	"interested": true, "not_interested": true, "wrong_number": true,
}

// LeadActivity adalah satu baris riwayat timeline lead (assign, ubah tahap,
// catatan, outreach, konversi). Dibaca untuk panel detail lead.
type LeadActivity struct {
	ID         uuid.UUID `db:"id" json:"id"`
	EventType  string    `db:"event_type" json:"event_type"`
	FromValue  string    `db:"from_value" json:"from_value"`
	ToValue    string    `db:"to_value" json:"to_value"`
	ActorEmail string    `db:"actor_email" json:"actor_email"`
	PICName    string    `db:"pic_name" json:"pic_name"`
	CreatedAt  string    `db:"created_at" json:"created_at"`
}

func (r *Repository) ListActivities(ctx context.Context, leadID uuid.UUID) ([]LeadActivity, error) {
	out := []LeadActivity{}
	err := r.db.SelectContext(ctx, &out, `
		SELECT a.id, a.event_type, a.from_value, a.to_value, a.actor_email,
			COALESCE(p.name,'') pic_name, a.created_at::text
		FROM crm_lead_activities a
		LEFT JOIN crm_pic_members p ON CASE WHEN a.actor_email <> ''
			THEN lower(p.email) = lower(a.actor_email) ELSE p.id = a.pic_id END
		WHERE a.lead_id=$1
		ORDER BY a.created_at DESC`, leadID)
	return out, err
}

func (h *Handler) ListActivities(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(400, gin.H{"error": "id tidak valid"})
		return
	}
	out, err := h.repo.ListActivities(c.Request.Context(), id)
	if err != nil {
		c.JSON(500, gin.H{"error": err.Error()})
		return
	}
	c.JSON(200, gin.H{"activities": out})
}

func (h *Handler) RecordOutreach(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id tidak valid"})
		return
	}
	var req struct {
		Channel      string  `json:"channel"`
		Outcome      string  `json:"outcome"`
		Remark       string  `json:"remark"`
		NextFollowUp *string `json:"next_follow_up_at"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	req.Channel = strings.ToLower(strings.TrimSpace(req.Channel))
	req.Outcome = strings.ToLower(strings.TrimSpace(req.Outcome))
	if !validOutreachChannels[req.Channel] || !validOutreachOutcomes[req.Outcome] {
		c.JSON(http.StatusBadRequest, gin.H{"error": "channel atau hasil kontak tidak valid"})
		return
	}
	var followUp *time.Time
	if req.NextFollowUp != nil && strings.TrimSpace(*req.NextFollowUp) != "" {
		parsed, err := time.Parse(time.RFC3339, strings.TrimSpace(*req.NextFollowUp))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "jadwal follow-up tidak valid"})
			return
		}
		followUp = &parsed
	}
	if err := h.repo.RecordOutreach(c.Request.Context(), id, req.Channel, req.Outcome, req.Remark, followUp, c.GetString("userEmail")); err != nil {
		status := http.StatusInternalServerError
		if err == errNotFound {
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "hasil kontak tersimpan"})
}

package leads

import (
	"context"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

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
		LEFT JOIN crm_pic_members p ON p.id = a.pic_id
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

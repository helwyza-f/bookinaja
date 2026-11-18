package reservation

import (
	"context"
	"strings"

	"github.com/google/uuid"
)

// notifyStaffOfAdminChange memberi tahu admin/staff LAIN saat seorang admin
// membuat, menjadwal ulang, atau membatalkan booking. Pelaku dikecualikan
// (exclude by userID → lintas account/user via email di TokensForTenant).
// Sengaja hanya 3 kejadian ini agar notifikasi tidak ramai. Best-effort & async.
func (s *Service) notifyStaffOfAdminChange(tenantID, bookingID uuid.UUID, actor ActorContext, typ, title string) {
	if s.staffNotifier == nil || actor.Type == "customer" {
		return
	}
	go func() {
		ctx := context.Background()
		detail, err := s.repo.FindByID(ctx, bookingID, tenantID)
		if err != nil || detail == nil {
			return
		}
		parts := []string{}
		if n := strings.TrimSpace(detail.CustomerName); n != "" {
			parts = append(parts, n)
		}
		if r := strings.TrimSpace(detail.ResourceName); r != "" {
			parts = append(parts, r)
		}
		loc := s.resolveTenantLocation(ctx, tenantID)
		parts = append(parts, detail.StartTime.In(loc).Format("02/01 15:04"))
		body := strings.Join(parts, " · ")
		if who := strings.TrimSpace(actor.Name); who != "" {
			body += " — oleh " + who
		}
		data := map[string]string{
			"type": typ, "booking_id": bookingID.String(),
			// Web memakai ini untuk tidak men-toast aksi pelaku sendiri.
			"actor_user_id": actorIDString(actor.UserID),
			"actor_email":   strings.ToLower(strings.TrimSpace(actor.Email)),
		}
		s.staffNotifier.NotifyTenantStaff(ctx, tenantID.String(), actorIDString(actor.UserID), title, body, data)
	}()
}

package reservation

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"
)

// staffReminderTolerance: jendela toleransi supaya tick yang terlewat (restart,
// deploy blue-green) tetap mengirim pengingat; dedup via booking_staff_reminders.
const staffReminderTolerance = 5

type staffReminderJob struct {
	ID           string    `db:"id"`
	TenantID     string    `db:"tenant_id"`
	Timezone     string    `db:"timezone"`
	ResourceName string    `db:"resource_name"`
	CustomerName string    `db:"customer_name"`
	StartTime    time.Time `db:"start_time"`
	Status       string    `db:"status"`
	Offset       int       `db:"offset_minutes"`
}

// runStaffReminders mengirim push+inbox ke staff/admin tenant N menit sebelum
// sesi mulai, sesuai tenants.staff_reminder_settings (opt-in per tenant).
func (s *Scheduler) runStaffReminders(ctx context.Context, now time.Time) {
	if s.staffNotifier == nil {
		return
	}
	var jobs []staffReminderJob
	err := s.db.SelectContext(ctx, &jobs, `
		SELECT b.id, b.tenant_id,
			COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta') AS timezone,
			COALESCE(res.name, '') AS resource_name,
			COALESCE(c.name, '') AS customer_name,
			b.start_time, b.status, o.off AS offset_minutes
		FROM tenants t
		CROSS JOIN LATERAL (
			SELECT (v)::int AS off
			FROM jsonb_array_elements_text(COALESCE(t.staff_reminder_settings->'offsets', '[]'::jsonb)) v
			WHERE v ~ '^[0-9]+$'
		) o
		JOIN bookings b ON b.tenant_id = t.id
		LEFT JOIN resources res ON res.id = b.resource_id
		LEFT JOIN customers c ON c.id = b.customer_id
		WHERE COALESCE((t.staff_reminder_settings->>'enabled')::boolean, FALSE)
		  AND b.status IN ('pending', 'confirmed')
		  AND b.deleted_at IS NULL
		  AND b.start_time >  $1::timestamptz + make_interval(mins => o.off - $2)
		  AND b.start_time <= $1::timestamptz + make_interval(mins => o.off)
		  AND NOT EXISTS (
			SELECT 1 FROM booking_staff_reminders r
			WHERE r.booking_id = b.id AND r.offset_minutes = o.off
		  )
		ORDER BY b.start_time ASC
		LIMIT 500`, now, staffReminderTolerance)
	if err != nil {
		log.Printf("[SCHEDULER] staff reminder query failed: %v", err)
		return
	}
	for _, j := range jobs {
		// Klaim dulu (ON CONFLICT) → aman bila dua slot blue-green jalan bersamaan.
		res, err := s.db.ExecContext(ctx, `
			INSERT INTO booking_staff_reminders (booking_id, offset_minutes)
			VALUES ($1, $2) ON CONFLICT DO NOTHING`, j.ID, j.Offset)
		if err != nil {
			log.Printf("[SCHEDULER] staff reminder claim failed: %v", err)
			continue
		}
		if n, _ := res.RowsAffected(); n == 0 {
			continue
		}
		title, body := staffReminderText(j)
		s.staffNotifier.NotifyTenantStaff(ctx, j.TenantID, "", title, body,
			map[string]string{"type": "booking.staff_reminder", "booking_id": j.ID})
	}
}

func offsetLabel(min int) string {
	switch {
	case min >= 1440 && min%1440 == 0:
		return fmt.Sprintf("%d hari", min/1440)
	case min >= 60 && min%60 == 0:
		return fmt.Sprintf("%d jam", min/60)
	default:
		return fmt.Sprintf("%d menit", min)
	}
}

func staffReminderText(j staffReminderJob) (string, string) {
	loc, err := time.LoadLocation(j.Timezone)
	if err != nil {
		loc = time.FixedZone("WIB", 7*3600)
	}
	start := j.StartTime.In(loc)
	unit := strings.TrimSpace(j.ResourceName)
	if unit == "" {
		unit = "Sesi"
	}
	title := fmt.Sprintf("Pengingat: %s %s lagi", unit, offsetLabel(j.Offset))
	parts := []string{"Mulai " + start.Format("15:04")}
	if j.Offset >= 1440 {
		parts[0] = "Mulai " + start.Format("02 Jan 15:04")
	}
	if name := strings.TrimSpace(j.CustomerName); name != "" {
		parts = append(parts, name)
	}
	if j.Status == "pending" {
		parts = append(parts, "belum dibayar")
	}
	return title, strings.Join(parts, " · ")
}

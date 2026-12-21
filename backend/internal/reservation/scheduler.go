package reservation

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/fonnte"
	platformrealtime "github.com/helwiza/backend/internal/platform/realtime"
	"github.com/helwiza/backend/internal/platform/wamsg"
	"github.com/jmoiron/sqlx"
)

type Scheduler struct {
	db            *sqlx.DB
	repo          *Repository
	deviceSvc     deviceAutomation
	custNotifier  customerNotifier
	staffNotifier staffNotifier
	realtime      realtimeBroadcaster
	stopChan      chan struct{}
}

// SetRealtime menyuntik publisher realtime (hub) agar event terjadwal seperti
// session.overtime ikut disiarkan ke bus (bukan cuma push notif staff), supaya
// list/dashboard admin auto-refresh saat sesi lewat waktu.
func (s *Scheduler) SetRealtime(rt realtimeBroadcaster) { s.realtime = rt }

// SetNotifiers menyuntik notifier inbox+push (notification.Service) untuk
// pengingat sesi (customer), overtime & tutup-buku (staff), dan kedaluwarsa.
func (s *Scheduler) SetNotifiers(cust customerNotifier, staff staffNotifier) {
	s.custNotifier = cust
	s.staffNotifier = staff
}

type sessionJob struct {
	ID            string    `db:"id"`
	TenantID      string    `db:"tenant_id"`
	TenantName    string    `db:"tenant_name"`
	TenantSlug    string    `db:"tenant_slug"`
	Timezone      string    `db:"timezone"`
	CustomerID    string    `db:"customer_id"`
	CustomerName  string    `db:"customer_name"`
	CustomerPhone string    `db:"customer_phone"`
	ResourceName  string    `db:"resource_name"`
	ResourceID    string    `db:"resource_id"`
	StartTime     time.Time `db:"start_time"`
	EndTime       time.Time `db:"end_time"`
	AccessToken   string    `db:"access_token"`
	Status        string    `db:"status"`
}

func NewScheduler(db *sqlx.DB, repo *Repository, deviceSvc deviceAutomation) *Scheduler {
	return &Scheduler{
		db:        db,
		repo:      repo,
		deviceSvc: deviceSvc,
		stopChan:  make(chan struct{}),
	}
}

func (s *Scheduler) Start() {
	go func() {
		ticker := time.NewTicker(1 * time.Minute)
		defer ticker.Stop()
		s.runOnce(context.Background())
		for {
			select {
			case <-ticker.C:
				s.runOnce(context.Background())
			case <-s.stopChan:
				return
			}
		}
	}()
}

func (s *Scheduler) Stop() {
	close(s.stopChan)
}

func (s *Scheduler) runOnce(ctx context.Context) {
	now := time.Now().UTC()

	// Bebaskan slot dari booking 'pending' yang hold-nya kedaluwarsa.
	if expired, err := s.repo.ExpireHeldBookings(ctx); err != nil {
		log.Printf("[SCHEDULER] expire holds failed: %v", err)
	} else {
		for _, e := range expired {
			s.repo.InvalidateBookingCacheByID(ctx, e.ID)
			if s.deviceSvc != nil {
				_ = s.deviceSvc.EnqueueStandbyByResource(ctx, e.TenantID.String(), e.ResourceID.String())
			}
			// Booking kedaluwarsa (belum dibayar) → kabari customer & staff.
			data := map[string]string{"booking_id": e.ID.String()}
			if s.custNotifier != nil && e.CustomerID != nil && *e.CustomerID != uuid.Nil {
				s.custNotifier.NotifyCustomer(ctx, *e.CustomerID, "booking_expired",
					"Booking hangus", "Pembayaran tidak masuk tepat waktu, reservasi dibatalkan otomatis.", data)
			}
			if s.staffNotifier != nil {
				s.staffNotifier.NotifyTenantStaff(ctx, e.TenantID.String(), "", "Booking kedaluwarsa",
					"Booking belum dibayar dilepas otomatis. Slot kembali kosong.",
					map[string]string{"type": "booking.expired", "booking_id": e.ID.String()})
			}

			// Re-evaluasi BOGO: leg beli yang hangus → leg gratis pasangannya yang
			// jadi yatim ikut dibatalkan (promo butuh pasangan yang dibayar).
			if e.CustomerID != nil && *e.CustomerID != uuid.Nil {
				orphans, rerr := s.repo.ReevaluateBogoFreeAtSlot(ctx, e.TenantID, *e.CustomerID, e.StartTime, e.EndTime)
				if rerr == nil {
					for _, o := range orphans {
						if s.deviceSvc != nil {
							_ = s.deviceSvc.EnqueueStandbyByResource(ctx, e.TenantID.String(), o.ResourceID.String())
						}
						if s.custNotifier != nil {
							s.custNotifier.NotifyCustomer(ctx, *e.CustomerID, "booking_cancelled",
								"Booking gratis dibatalkan",
								"Booking gratis dibatalkan karena booking berbayar pasangannya tidak jadi. Slot kembali kosong.",
								map[string]string{"booking_id": o.ID.String()})
						}
					}
				}
			}
		}
		if len(expired) > 0 {
			log.Printf("[SCHEDULER] %d booking pending kedaluwarsa dibatalkan (hold habis)", len(expired))
		}
	}

	var jobs []sessionJob
	err := s.db.SelectContext(ctx, &jobs, `
		SELECT b.id, b.tenant_id, t.name AS tenant_name, t.slug AS tenant_slug, COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta') AS timezone, c.name AS customer_name, c.phone AS customer_phone,
			b.customer_id, res.name AS resource_name, b.resource_id, b.start_time, b.end_time, b.access_token,
			b.status
		FROM bookings b
		JOIN tenants t ON t.id = b.tenant_id
		JOIN customers c ON c.id = b.customer_id
		JOIN resources res ON res.id = b.resource_id
		WHERE
			(
				b.status IN ('pending', 'confirmed')
				AND (
					(b.reminder_20m_sent_at IS NULL AND b.start_time > ($1::timestamptz + INTERVAL '19 minute') AND b.start_time <= ($1::timestamptz + INTERVAL '20 minute'))
					OR
					(b.reminder_5m_sent_at IS NULL AND b.start_time > ($1::timestamptz + INTERVAL '4 minute') AND b.start_time <= ($1::timestamptz + INTERVAL '5 minute'))
				)
			)
			OR
			(
				b.status IN ('active', 'ongoing')
				AND b.end_time > ($1::timestamptz - INTERVAL '1 minute')
				AND b.end_time <= ($1::timestamptz + INTERVAL '5 minute')
			)
		ORDER BY b.start_time ASC`,
		now,
	)
	if err != nil {
		log.Printf("[SCHEDULER] query failed: %v", err)
		return
	}

	for _, job := range jobs {
		startIn := job.StartTime.Sub(now)
		endIn := job.EndTime.Sub(now)

		if job.Status == "pending" || job.Status == "confirmed" {
			if startIn <= 20*time.Minute && startIn > 19*time.Minute {
				_ = s.sendReminder(job, 20)         // WA best-effort
				s.pushBookingReminder(ctx, job, 20) // push in-app best-effort
				// Tandai terkirim apa pun hasil WA agar tak dobel (dedup via kolom).
				_ = s.repo.MarkReminderSent(ctx, mustParseUUID(job.ID), mustParseUUID(job.TenantID), "reminder_20m_sent_at")
			}
			if startIn <= 5*time.Minute && startIn > 4*time.Minute {
				if err := s.sendReminder(job, 5); err == nil {
					_ = s.repo.MarkReminderSent(ctx, mustParseUUID(job.ID), mustParseUUID(job.TenantID), "reminder_5m_sent_at")
				}
			}
		}

		// Overtime → kabari staff (window 1 menit → sekali). Independen device.
		if (job.Status == "active" || job.Status == "ongoing") && endIn <= 0 && endIn > -1*time.Minute && s.staffNotifier != nil {
			body := "Sesi lewat jadwal selesai"
			if job.ResourceName != "" {
				body = job.ResourceName + " lewat jadwal selesai (overtime)"
			}
			s.staffNotifier.NotifyTenantStaff(ctx, job.TenantID, "", "Sesi overtime", body,
				map[string]string{"type": "session.overtime", "booking_id": job.ID})
			// Siarkan juga ke bus realtime → list/dashboard/POS admin auto-refresh
			// (bukan cuma push). Best-effort; kegagalan tak menghentikan scheduler.
			if s.realtime != nil {
				ev := platformrealtime.NewEvent("session.overtime")
				ev.TenantID = job.TenantID
				ev.EntityType = "booking"
				ev.EntityID = job.ID
				ev.Summary = map[string]any{"status": "active", "resource_name": job.ResourceName}
				ev.Refs = map[string]any{"booking_id": job.ID}
				_ = s.realtime.Publish(platformrealtime.TenantBookingsChannel(job.TenantID), ev)
				_ = s.realtime.Publish(platformrealtime.TenantBookingChannel(job.TenantID, job.ID), ev)
				_ = s.realtime.Publish(platformrealtime.TenantDashboardChannel(job.TenantID), ev)
			}
		}

		if s.deviceSvc == nil {
			continue
		}
		if (job.Status == "active" || job.Status == "ongoing") && endIn <= 5*time.Minute && endIn > 4*time.Minute {
			_ = s.deviceSvc.EnqueueWarning(ctx, job.TenantID, job.ID)
		}
		if (job.Status == "active" || job.Status == "ongoing") && endIn <= 0 && endIn > -1*time.Minute {
			_ = s.deviceSvc.EnqueueTimeout(ctx, job.TenantID, job.ID)
			_ = s.deviceSvc.EnqueueStandbyByResource(ctx, job.TenantID, job.ResourceID)
		}
	}

	s.runDailyCloseReminders(ctx)
	s.runStaffReminders(ctx, now)
}

// pushBookingReminder mengirim pengingat sesi ke inbox+push customer.
func (s *Scheduler) pushBookingReminder(ctx context.Context, job sessionJob, minutes int) {
	if s.custNotifier == nil {
		return
	}
	cid, err := uuid.Parse(job.CustomerID)
	if err != nil || cid == uuid.Nil {
		return
	}
	unit := job.ResourceName
	if unit == "" {
		unit = "Reservasi"
	}
	body := fmt.Sprintf("%s mulai %d menit lagi. Sampai jumpa!", unit, minutes)
	s.custNotifier.NotifyCustomer(ctx, cid, "booking_reminder", "Sesi sebentar lagi", body,
		map[string]string{"booking_id": job.ID})
}

type staleSession struct {
	ID       string `db:"id"`
	TenantID string `db:"tenant_id"`
}

// runDailyCloseReminders mengingatkan staff bila ada sesi kas yang dibuka pada
// hari sebelumnya (waktu tenant) masih terbuka, untuk tenant yang mewajibkan
// tutup buku. Dikirim sekali per sesi (dedup: close_reminder_sent_at).
func (s *Scheduler) runDailyCloseReminders(ctx context.Context) {
	if s.staffNotifier == nil {
		return
	}
	var rows []staleSession
	err := s.db.SelectContext(ctx, &rows, `
		SELECT cs.id, cs.tenant_id
		FROM cash_sessions cs
		JOIN tenants t ON t.id = cs.tenant_id
		WHERE cs.status = 'open'
		  AND t.cash_session_require_daily_close = TRUE
		  AND cs.close_reminder_sent_at IS NULL
		  AND (cs.opened_at AT TIME ZONE COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta'))::date
		      < (NOW() AT TIME ZONE COALESCE(NULLIF(BTRIM(t.timezone), ''), 'Asia/Jakarta'))::date
	`)
	if err != nil {
		log.Printf("[SCHEDULER] daily-close query failed: %v", err)
		return
	}
	for _, r := range rows {
		s.staffNotifier.NotifyTenantStaff(ctx, r.TenantID, "", "Tutup buku harian",
			"Kas hari kemarin belum ditutup. Selesaikan laporan harian & tutup buku.",
			map[string]string{"type": "daily_close_reminder"})
		if _, uerr := s.db.ExecContext(ctx,
			`UPDATE cash_sessions SET close_reminder_sent_at = NOW() WHERE id = $1`, r.ID); uerr != nil {
			log.Printf("[SCHEDULER] mark daily-close reminder failed: %v", uerr)
		}
	}
}

func (s *Scheduler) sendReminder(job sessionJob, minutes int) error {
	tenantSlug := job.TenantSlug
	if tenantSlug == "" {
		tenantSlug = "tenant"
	}
	url := bookingVerifyURL(tenantSlug, job.AccessToken)
	msg := wamsg.SessionReminder(job.CustomerName, job.TenantName, job.ResourceName, minutes, formatBookingTime(job.StartTime, job.Timezone), url)
	_, sendErr := fonnte.SendAutoForTenant(job.TenantID, job.CustomerPhone, msg)
	return sendErr
}

func mustParseUUID(v string) uuid.UUID {
	id, err := uuid.Parse(v)
	if err != nil {
		return uuid.Nil
	}
	return id
}

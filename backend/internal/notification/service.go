package notification

import (
	"context"
	"log"
	"strings"

	"github.com/google/uuid"
	platformrealtime "github.com/helwiza/backend/internal/platform/realtime"
)

const (
	RecipientCustomer = "customer"
	// RecipientTenant = inbox bersama per-tenant (semua staff melihat feed sama).
	RecipientTenant = "tenant"
)

// customerPusher dipenuhi oleh push.Service (best-effort, boleh nil).
type customerPusher interface {
	PushToCustomer(ctx context.Context, customerID, title, body string, data map[string]string)
}

// staffPusher dipenuhi oleh push.Service — push ke seluruh token staff tenant.
type staffPusher interface {
	NotifyTenantStaff(ctx context.Context, tenantID, excludeOwnerID, title, body string, data map[string]string)
}

type Service struct {
	repo        *Repository
	pusher      customerPusher
	staffPusher staffPusher
	realtime    realtimePublisher
}

type realtimePublisher interface {
	Publish(channel string, event platformrealtime.Event) error
}

// SetRealtime: notif staff baru juga disiarkan via WebSocket (event
// "notification.created" di channel dashboard tenant) → web admin men-toast.
func (s *Service) SetRealtime(p realtimePublisher) { s.realtime = p }

func NewService(repo *Repository, pusher customerPusher) *Service {
	return &Service{repo: repo, pusher: pusher}
}

// SetStaffPusher menyuntik pengirim push staff (push.Service). Setelah diset,
// notifikasi staff tersimpan ke inbox tenant + dikirim sebagai push.
func (s *Service) SetStaffPusher(p staffPusher) { s.staffPusher = p }

// NotifyCustomer menyimpan notifikasi ke inbox customer lalu mengirim push
// (best-effort). Tidak mengembalikan error agar aman dipanggil dari goroutine
// di alur transaksi/pembayaran.
func (s *Service) NotifyCustomer(ctx context.Context, customerID uuid.UUID, typ, title, body string, data map[string]string) {
	if s == nil || customerID == uuid.Nil {
		return
	}
	jb := JSONB{}
	for k, v := range data {
		jb[k] = v
	}
	if _, err := s.repo.Insert(ctx, Notification{
		RecipientType: RecipientCustomer,
		RecipientID:   customerID,
		Type:          typ,
		Title:         title,
		Body:          body,
		Data:          jb,
	}); err != nil {
		log.Printf("notification: gagal simpan inbox customer=%s: %v", customerID, err)
	}
	if s.pusher != nil {
		if data == nil {
			data = map[string]string{}
		}
		data["type"] = typ
		s.pusher.PushToCustomer(ctx, customerID.String(), title, body, data)
	}
}

// NotifyTenantStaff menyimpan notifikasi ke inbox tenant lalu push ke semua
// token staff (best-effort). Signature-nya cocok dengan staff-notifier lama
// (sales/midtrans) sehingga bisa menggantikan push.Service langsung tanpa ubah
// pemanggil. Tipe inbox diambil dari data["type"], fallback "staff_alert".
func (s *Service) NotifyTenantStaff(ctx context.Context, tenantID, excludeOwnerID, title, body string, data map[string]string) {
	if s == nil {
		return
	}
	tID, err := uuid.Parse(strings.TrimSpace(tenantID))
	if err == nil && tID != uuid.Nil {
		typ := "staff_alert"
		if data != nil {
			if t := strings.TrimSpace(data["type"]); t != "" {
				typ = t
			}
		}
		jb := JSONB{}
		for k, v := range data {
			jb[k] = v
		}
		id, err := s.repo.Insert(ctx, Notification{
			RecipientType: RecipientTenant,
			RecipientID:   tID,
			TenantID:      &tID,
			Type:          typ,
			Title:         title,
			Body:          body,
			Data:          jb,
		})
		if err != nil {
			log.Printf("notification: gagal simpan inbox tenant=%s: %v", tenantID, err)
		} else if s.realtime != nil {
			ev := platformrealtime.NewEvent("notification.created")
			ev.TenantID = tID.String()
			ev.EntityType = "notification"
			ev.EntityID = id.String()
			ev.Summary = map[string]any{"id": id.String(), "type": typ, "title": title, "body": body}
			refs := map[string]any{}
			for k, v := range data {
				refs[k] = v
			}
			// Pengecualian pelaku = sama persis dengan push: excludeOwnerID (+ email-nya).
			if ex := strings.TrimSpace(excludeOwnerID); ex != "" {
				refs["exclude_id"] = ex
				if em := s.repo.ActorEmail(ctx, ex); em != "" {
					refs["exclude_email"] = em
				}
			}
			ev.Refs = refs
			_ = s.realtime.Publish(platformrealtime.TenantDashboardChannel(tID.String()), ev)
		}
	}
	if s.staffPusher != nil {
		s.staffPusher.NotifyTenantStaff(ctx, tenantID, excludeOwnerID, title, body, data)
	}
}

// NotifyStaff = pembungkus ergonomis NotifyTenantStaff dengan tipe eksplisit.
func (s *Service) NotifyStaff(ctx context.Context, tenantID uuid.UUID, excludeUserID, typ, title, body string, data map[string]string) {
	if data == nil {
		data = map[string]string{}
	}
	data["type"] = typ
	s.NotifyTenantStaff(ctx, tenantID.String(), excludeUserID, title, body, data)
}

func (s *Service) ListForTenant(ctx context.Context, tenantID uuid.UUID, limit int) ([]Notification, error) {
	items, err := s.repo.List(ctx, RecipientTenant, tenantID, limit)
	if err != nil {
		return nil, err
	}
	if items == nil {
		items = []Notification{}
	}
	return items, nil
}

func (s *Service) CountUnreadTenant(ctx context.Context, tenantID uuid.UUID) (int, error) {
	return s.repo.CountUnread(ctx, RecipientTenant, tenantID)
}

func (s *Service) MarkReadTenant(ctx context.Context, tenantID, id uuid.UUID) error {
	return s.repo.MarkRead(ctx, RecipientTenant, tenantID, id)
}

func (s *Service) MarkAllReadTenant(ctx context.Context, tenantID uuid.UUID) error {
	return s.repo.MarkAllRead(ctx, RecipientTenant, tenantID)
}

func (s *Service) ListForCustomer(ctx context.Context, customerID uuid.UUID, limit int) ([]Notification, error) {
	items, err := s.repo.List(ctx, RecipientCustomer, customerID, limit)
	if err != nil {
		return nil, err
	}
	if items == nil {
		items = []Notification{}
	}
	return items, nil
}

func (s *Service) CountUnread(ctx context.Context, customerID uuid.UUID) (int, error) {
	return s.repo.CountUnread(ctx, RecipientCustomer, customerID)
}

func (s *Service) MarkRead(ctx context.Context, customerID, id uuid.UUID) error {
	return s.repo.MarkRead(ctx, RecipientCustomer, customerID, id)
}

func (s *Service) MarkAllRead(ctx context.Context, customerID uuid.UUID) error {
	return s.repo.MarkAllRead(ctx, RecipientCustomer, customerID)
}

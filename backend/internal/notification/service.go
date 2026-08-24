package notification

import (
	"context"
	"log"

	"github.com/google/uuid"
)

const RecipientCustomer = "customer"

// customerPusher dipenuhi oleh push.Service (best-effort, boleh nil).
type customerPusher interface {
	PushToCustomer(ctx context.Context, customerID, title, body string, data map[string]string)
}

type Service struct {
	repo   *Repository
	pusher customerPusher
}

func NewService(repo *Repository, pusher customerPusher) *Service {
	return &Service{repo: repo, pusher: pusher}
}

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

package push

import (
	"context"
	"log"
)

type Service struct {
	repo   *Repository
	sender *Sender // opsional; nil bila FCM belum dikonfigurasi
}

func NewService(repo *Repository, sender *Sender) *Service {
	return &Service{repo: repo, sender: sender}
}

func (s *Service) Register(ctx context.Context, ownerType, ownerID string, tenantID *string, req RegisterReq) error {
	return s.repo.Upsert(ctx, DeviceToken{
		OwnerType:  ownerType,
		OwnerID:    ownerID,
		TenantID:   tenantID,
		FCMToken:   req.Token,
		Platform:   req.Platform,
		AppVersion: req.AppVersion,
	})
}

func (s *Service) Unregister(ctx context.Context, token string) error {
	return s.repo.DeleteByToken(ctx, token)
}

// PushToCustomer mengirim push ke semua perangkat satu customer. Best-effort:
// diam bila sender belum dikonfigurasi / tak ada token. Membersihkan token
// yang ditolak FCM.
func (s *Service) PushToCustomer(ctx context.Context, customerID, title, body string, data map[string]string) {
	if s == nil || s.sender == nil || customerID == "" {
		return
	}
	toks, err := s.repo.TokensForOwner(ctx, "customer", customerID)
	if err != nil || len(toks) == 0 {
		return
	}
	list := make([]string, 0, len(toks))
	for _, t := range toks {
		list = append(list, t.FCMToken)
	}
	// Penanda penerima: service worker web mengarahkan klik notifikasi customer
	// ke portal customer (/user/me/...), bukan dashboard admin.
	withAudience := make(map[string]string, len(data)+1)
	for k, v := range data {
		withAudience[k] = v
	}
	withAudience["audience"] = "customer"
	invalid := s.sender.Send(ctx, list, title, body, withAudience)
	if len(invalid) > 0 {
		if err := s.repo.DeleteTokens(ctx, invalid); err != nil {
			log.Printf("fcm: gagal bersihkan token invalid: %v", err)
		}
	}
}

// NotifyTenantStaff mengirim push ke semua perangkat staff/owner tenant.
// [excludeOwnerID] menyaring pelaku aksi sendiri (anti bunyi untuk diri sendiri).
// Best-effort: diam bila sender belum dikonfigurasi / tak ada token.
func (s *Service) NotifyTenantStaff(ctx context.Context, tenantID, excludeOwnerID, title, body string, data map[string]string) {
	if s == nil || s.sender == nil || tenantID == "" {
		return
	}
	toks, err := s.repo.TokensForTenant(ctx, tenantID, excludeOwnerID)
	if err != nil || len(toks) == 0 {
		return
	}
	list := make([]string, 0, len(toks))
	for _, t := range toks {
		list = append(list, t.FCMToken)
	}
	invalid := s.sender.Send(ctx, list, title, body, data)
	if len(invalid) > 0 {
		if err := s.repo.DeleteTokens(ctx, invalid); err != nil {
			log.Printf("fcm: gagal bersihkan token invalid: %v", err)
		}
	}
}

// PushToAccount mengirim push ke perangkat satu akun owner. Mengembalikan false
// bila ia tak punya perangkat terdaftar.
func (s *Service) PushToAccount(ctx context.Context, accountID, title, body string, data map[string]string) bool {
	if s == nil || s.sender == nil || accountID == "" {
		return false
	}
	toks, err := s.repo.TokensForOwner(ctx, "account", accountID)
	if err != nil || len(toks) == 0 {
		return false
	}
	list := make([]string, 0, len(toks))
	for _, t := range toks {
		list = append(list, t.FCMToken)
	}
	invalid := s.sender.Send(ctx, list, title, body, data)
	if len(invalid) > 0 {
		if err := s.repo.DeleteTokens(ctx, invalid); err != nil {
			log.Printf("fcm: gagal bersihkan token invalid: %v", err)
		}
	}
	return len(invalid) < len(list)
}

// PlatformOwnerID = pemilik token perangkat admin platform (satu kelompok:
// semua perangkat admin platform menerima notifikasi yang sama).
const PlatformOwnerID = "00000000-0000-0000-0000-000000000000"

// PushToPlatform mengirim push ke semua perangkat admin platform (mis. telepon
// WhatsApp masuk). Best-effort.
func (s *Service) PushToPlatform(ctx context.Context, title, body string, data map[string]string) {
	if s == nil || s.sender == nil {
		return
	}
	toks, err := s.repo.TokensForOwner(ctx, "platform", PlatformOwnerID)
	if err != nil || len(toks) == 0 {
		return
	}
	list := make([]string, 0, len(toks))
	for _, t := range toks {
		list = append(list, t.FCMToken)
	}
	withAudience := make(map[string]string, len(data)+1)
	for k, v := range data {
		withAudience[k] = v
	}
	withAudience["audience"] = "platform"
	if invalid := s.sender.Send(ctx, list, title, body, withAudience); len(invalid) > 0 {
		if err := s.repo.DeleteTokens(ctx, invalid); err != nil {
			log.Printf("fcm: gagal bersihkan token invalid: %v", err)
		}
	}
}

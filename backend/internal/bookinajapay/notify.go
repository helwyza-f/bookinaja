package bookinajapay

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/opsnotify"
	"github.com/helwiza/backend/internal/platform/env"
	"github.com/helwiza/backend/internal/platform/fonnte"
)

// StaffNotifier = notification.Service (inbox + push staff tenant).
type StaffNotifier interface {
	NotifyStaff(ctx context.Context, tenantID uuid.UUID, excludeUserID, typ, title, body string, data map[string]string)
}

func (s *Service) SetStaffNotifier(n StaffNotifier) { s.staff = n }

// notifyTenant: inbox+push ke staff tenant (aplikasi saja, tanpa WA).
func (s *Service) notifyTenant(ctx context.Context, tenantID uuid.UUID, title, body string) {
	if s.staff != nil {
		s.staff.NotifyStaff(ctx, tenantID, "", "bookinaja_pay", title, body, map[string]string{"route": "/admin/settings/bookinaja-pay"})
	}
}

// notifyTenantWA: seperti notifyTenant + WA ke nomor owner (hanya utk uang
// terkirim, agar owner yakin dana masuk).
func (s *Service) notifyTenantWA(ctx context.Context, tenantID uuid.UUID, title, body string) {
	s.notifyTenant(ctx, tenantID, title, body)
	var phone string
	_ = s.db.GetContext(ctx, &phone, `
		SELECT COALESCE(a.phone, '') FROM users u
		JOIN accounts a ON lower(a.email) = lower(u.email)
		WHERE u.tenant_id = $1 AND u.role = 'owner' AND u.deleted_at IS NULL
		ORDER BY u.created_at ASC LIMIT 1`, tenantID)
	if phone = strings.TrimSpace(phone); phone != "" {
		go func() { _, _ = fonnte.SendMessage(phone, fmt.Sprintf("*%s*\n%s\n\n_Bookinaja Pay_", title, body)) }()
	}
}

// notifyOps → grup WA operasional (opsnotify, event bookinaja_pay).
func notifyOps(msg string) { opsnotify.Notify(opsnotify.EventBookinajaPay, msg) }

// adminLink = tautan halaman Bookinaja Pay di panel admin platform.
func adminLink(tenantID uuid.UUID) string {
	_ = tenantID
	return "https://admin." + env.AppDomain() + "/bookinaja-pay"
}

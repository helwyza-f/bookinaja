package bookinajapay

import (
	"context"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/opsnotify"
	"github.com/helwiza/backend/internal/platform/env"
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

// notifyOps → grup WA operasional (opsnotify, event bookinaja_pay).
func notifyOps(msg string) { opsnotify.Notify(opsnotify.EventBookinajaPay, msg) }

// adminLink = tautan halaman Bookinaja Pay di panel admin platform.
func adminLink(tenantID uuid.UUID) string {
	_ = tenantID
	return "https://admin." + env.AppDomain() + "/bookinaja-pay?tab=today"
}

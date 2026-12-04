package wasender

import (
	"context"
	"sync"
	"time"

	"github.com/google/uuid"
)

type mutedEntry struct {
	muted bool
	at    time.Time
}

var (
	prefMu    sync.Mutex
	prefCache = map[string]mutedEntry{}
)

// autoMuted: hook fonnte.TenantAutoMuted (cache 60 dtk).
func (s *Service) autoMuted(tenantID string) bool {
	prefMu.Lock()
	if e, ok := prefCache[tenantID]; ok && time.Since(e.at) < time.Minute {
		prefMu.Unlock()
		return e.muted
	}
	prefMu.Unlock()
	on, err := s.CustomerAutoNotif(context.Background(), tenantID)
	muted := err == nil && !on
	prefMu.Lock()
	prefCache[tenantID] = mutedEntry{muted: muted, at: time.Now()}
	prefMu.Unlock()
	return muted
}

// CustomerAutoNotif: default true bila belum diatur.
func (s *Service) CustomerAutoNotif(ctx context.Context, tenantID string) (bool, error) {
	tid, err := uuid.Parse(tenantID)
	if err != nil {
		return true, err
	}
	on := true
	err = s.db.GetContext(ctx, &on, `SELECT COALESCE((SELECT customer_auto_notif FROM tenant_wa_prefs WHERE tenant_id=$1), true)`, tid)
	return on, err
}

func (s *Service) SetCustomerAutoNotif(ctx context.Context, tid uuid.UUID, on bool) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO tenant_wa_prefs (tenant_id, customer_auto_notif) VALUES ($1,$2)
		ON CONFLICT (tenant_id) DO UPDATE SET customer_auto_notif=$2, updated_at=NOW()`, tid, on)
	prefMu.Lock()
	delete(prefCache, tid.String())
	prefMu.Unlock()
	return err
}

var (
	demoMu    sync.Mutex
	demoCache = map[string]mutedEntry{}
)

// isDemo: hook fonnte.TenantIsDemo (cache 5 menit).
func (s *Service) isDemo(tenantID string) bool {
	demoMu.Lock()
	if e, ok := demoCache[tenantID]; ok && time.Since(e.at) < 5*time.Minute {
		demoMu.Unlock()
		return e.muted
	}
	demoMu.Unlock()
	tid, err := uuid.Parse(tenantID)
	if err != nil {
		return false
	}
	demo := false
	_ = s.db.GetContext(context.Background(), &demo, `SELECT COALESCE((SELECT is_demo FROM tenants WHERE id=$1), false)`, tid)
	demoMu.Lock()
	demoCache[tenantID] = mutedEntry{muted: demo, at: time.Now()}
	demoMu.Unlock()
	return demo
}

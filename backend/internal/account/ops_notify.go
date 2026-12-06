package account

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/opsnotify"
)

func dash(v string) string {
	if v = strings.TrimSpace(v); v == "" {
		return "-"
	}
	return v
}

var appModeLabel = map[string]string{
	"booking_pos":  "Booking + Kasir",
	"booking_only": "Booking saja",
	"pos_only":     "Kasir saja",
}

// notifyNewWorkspace — kabari grup WA tim saat bisnis dibuat. Bisnis pertama
// sebuah akun = registrasi LENGKAP (akun + WA + bisnis) → satu pesan berisi
// semua data; notif tak dikirim saat akun baru dibuat supaya tim tak menerima
// data setengah jadi. Bisnis berikutnya → pesan "Tenant baru".
func notifyNewWorkspace(ctx context.Context, repo *Repository, accountID uuid.UUID, w *Workspace, appMode string) {
	if w == nil || repo == nil {
		return
	}
	a, err := repo.GetAccountByID(ctx, accountID)
	if err != nil || a == nil {
		return
	}
	mode := appModeLabel[appMode]
	if mode == "" {
		mode = dash(appMode)
	}
	business := fmt.Sprintf("Bisnis: %s\nLink: %s.bookinaja.com\nBidang: %s\nFitur: %s",
		dash(w.Name), dash(w.Slug), dash(w.BusinessCategory), mode)

	first := true
	if list, err := repo.ListWorkspacesByAccountID(ctx, accountID); err == nil && len(list) > 1 {
		first = false
	}
	if !first {
		opsnotify.Notify(opsnotify.EventTenant, fmt.Sprintf(
			"🏪 *Tenant baru* (bisnis tambahan)\n%s\nOwner: %s (%s)",
			business, dash(a.Name), dash(a.Email)))
		return
	}

	via := "email"
	if a.GoogleSubject != nil && strings.TrimSpace(*a.GoogleSubject) != "" {
		via = "Google"
	}
	src := strings.TrimSpace(a.UTMSource)
	if src != "" && strings.TrimSpace(a.UTMCampaign) != "" {
		src += " / " + strings.TrimSpace(a.UTMCampaign)
	}
	opsnotify.Notify(opsnotify.EventRegister, fmt.Sprintf(
		"🆕 *Registrasi baru* (via %s)\nNama: %s\nEmail: %s\nWA: %s\n%s\nSumber: %s",
		via, dash(a.Name), dash(a.Email), dash(a.Phone), business, dash(src)))
}

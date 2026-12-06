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

// notifyNewAccount — kabari grup WA tim saat akun owner baru daftar.
func notifyNewAccount(a *Account, via string) {
	if a == nil {
		return
	}
	src := strings.TrimSpace(a.UTMSource)
	if src != "" && strings.TrimSpace(a.UTMCampaign) != "" {
		src += " / " + strings.TrimSpace(a.UTMCampaign)
	}
	opsnotify.Notify(opsnotify.EventRegister, fmt.Sprintf(
		"🆕 *Registrasi baru* (%s)\nNama: %s\nEmail: %s\nWA: %s\nSumber: %s",
		via, dash(a.Name), dash(a.Email), dash(a.Phone), dash(src)))
}

// notifyNewWorkspace — kabari grup WA tim saat tenant/workspace baru dibuat.
func notifyNewWorkspace(ctx context.Context, repo *Repository, accountID uuid.UUID, w *Workspace) {
	if w == nil {
		return
	}
	owner, email := "-", "-"
	if repo != nil {
		if a, err := repo.GetAccountByID(ctx, accountID); err == nil && a != nil {
			owner, email = dash(a.Name), dash(a.Email)
		}
	}
	opsnotify.Notify(opsnotify.EventTenant, fmt.Sprintf(
		"🏪 *Tenant baru*\nBisnis: %s\nSlug: %s.bookinaja.com\nKategori: %s\nOwner: %s (%s)\nWA bisnis: %s",
		dash(w.Name), dash(w.Slug), dash(w.BusinessCategory), owner, email, dash(w.WhatsappNumber)))
}

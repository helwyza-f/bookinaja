package account

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"

	platformenv "github.com/helwiza/backend/internal/platform/env"
)

// Pengingat langganan via EMAIL. App mobile tak boleh mengajak bayar (aturan
// toko aplikasi), jadi ajakan perpanjang dikirim dari luar app dengan link
// sekali pakai yang langsung login & membuka /admin/billing di web.

var (
	trialReminderDays  = []int{3, 1, 0}
	activeReminderDays = []int{7, 1, 0}
	reminderLoc        = func() *time.Location {
		if l, err := time.LoadLocation("Asia/Jakarta"); err == nil {
			return l
		}
		return time.FixedZone("WIB", 7*3600)
	}()
)

const (
	loginLinkTTL         = 72 * time.Hour
	loginLinkPurposeBill = "billing"
	billingPath          = "/admin/billing"
)

// StartSubscriptionReminders menjalankan pengecekan tiap 30 menit; email hanya
// dikirim pukul 09.00-19.59 WIB. Duplikat dicegah oleh subscription_reminder_logs.
func (s *Service) StartSubscriptionReminders(ctx context.Context) {
	go func() {
		t := time.NewTicker(30 * time.Minute)
		defer t.Stop()
		s.runSubscriptionReminders(ctx)
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				s.runSubscriptionReminders(ctx)
			}
		}
	}()
}

type reminderTenant struct {
	ID        uuid.UUID `db:"id"`
	Name      string    `db:"name"`
	Slug      string    `db:"slug"`
	Status    string    `db:"status"`
	Plan      string    `db:"plan"`
	PeriodEnd time.Time `db:"period_end"`
}

func (s *Service) runSubscriptionReminders(ctx context.Context) {
	if s.mailer == nil || !s.mailer.Enabled() {
		return
	}
	now := time.Now().In(reminderLoc)
	if now.Hour() < 9 || now.Hour() >= 20 {
		return
	}
	db := s.repo.db
	_, _ = db.ExecContext(ctx, `DELETE FROM account_login_links WHERE expires_at < NOW() - INTERVAL '7 days'`)

	var rows []reminderTenant
	err := db.SelectContext(ctx, &rows, `
		SELECT id, name, slug, LOWER(COALESCE(subscription_status,'')) AS status,
		       LOWER(COALESCE(plan,'')) AS plan, subscription_current_period_end AS period_end
		FROM tenants
		WHERE subscription_current_period_end IS NOT NULL
		  AND NOT COALESCE(lifetime_deal, false)
		  AND LOWER(COALESCE(subscription_status,'')) IN ('trial','active')
		  AND subscription_current_period_end > NOW() - INTERVAL '1 day'
		  AND subscription_current_period_end < NOW() + INTERVAL '8 days'`)
	if err != nil {
		log.Printf("[sub-reminder] query: %v", err)
		return
	}
	today := dateOnly(now)
	for _, t := range rows {
		end := dateOnly(t.PeriodEnd.In(reminderLoc))
		days := int(end.Sub(today).Hours() / 24)
		trial := t.Status == "trial"
		if !containsInt(map[bool][]int{true: trialReminderDays, false: activeReminderDays}[trial], days) {
			continue
		}
		var claimed int
		err := db.GetContext(ctx, &claimed, `
			INSERT INTO subscription_reminder_logs (tenant_id, period_end, days_left)
			VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING 1`, t.ID, end, days)
		if errors.Is(err, sql.ErrNoRows) {
			continue // sudah dikirim
		}
		if err != nil {
			log.Printf("[sub-reminder] log %s: %v", t.Slug, err)
			continue
		}
		n := s.sendSubscriptionReminder(ctx, t, days, trial)
		_, _ = db.ExecContext(ctx, `UPDATE subscription_reminder_logs SET recipients = $4 WHERE tenant_id = $1 AND period_end = $2 AND days_left = $3`, t.ID, end, days, n)
	}
}

type reminderOwner struct {
	ID    uuid.UUID `db:"id"`
	Name  string    `db:"name"`
	Email string    `db:"email"`
}

func (s *Service) sendSubscriptionReminder(ctx context.Context, t reminderTenant, days int, trial bool) int {
	var owners []reminderOwner
	if err := s.repo.db.SelectContext(ctx, &owners, `
		SELECT DISTINCT a.id, COALESCE(a.name,'') AS name, a.email
		FROM workspaces w
		JOIN workspace_memberships m ON m.workspace_id = w.id AND LOWER(m.role) = 'owner'
		JOIN accounts a ON a.id = m.account_id
		WHERE w.tenant_id = $1 AND COALESCE(a.email,'') <> ''`, t.ID); err != nil {
		log.Printf("[sub-reminder] owners %s: %v", t.Slug, err)
		return 0
	}
	sent := 0
	for _, o := range owners {
		if !ReminderRecipientAllowed(o.Email) {
			continue
		}
		link, err := s.CreateLoginLink(ctx, o.ID, t.ID, loginLinkPurposeBill, billingPath)
		if err != nil {
			log.Printf("[sub-reminder] link %s: %v", t.Slug, err)
			continue
		}
		subject, html, text := subscriptionReminderCopy(o.Name, t, days, trial, link)
		if err := s.sendAccountAuthEmail(ctx, o.Email, subject, html, text, "subscription_reminder", fmt.Sprintf("subscription_reminder_%s_d%d", map[bool]string{true: "trial", false: "paid"}[trial], days)); err != nil {
			log.Printf("[sub-reminder] send %s: %v", t.Slug, err)
			continue
		}
		sent++
	}
	return sent
}

func subscriptionReminderCopy(name string, t reminderTenant, days int, trial bool, link string) (subject, html, text string) {
	biz := t.Name
	if strings.TrimSpace(biz) == "" {
		biz = t.Slug
	}
	when := map[int]string{0: "hari ini", 1: "besok"}[days]
	if when == "" {
		when = fmt.Sprintf("%d hari lagi", days)
	}
	endStr := t.PeriodEnd.In(reminderLoc).Format("2 Jan 2006")
	var what, after string
	if trial {
		what = "Masa coba gratis"
		after = "Setelah berakhir, menambah booking/menu baru dikunci bertahap. Data kamu tetap aman."
	} else {
		what = "Langganan"
		after = "Perpanjang sekarang supaya operasional tidak terhenti. Data kamu tetap aman."
	}
	subject = fmt.Sprintf("%s %s berakhir %s", what, biz, when)
	if days == 0 {
		subject = fmt.Sprintf("%s %s berakhir hari ini", what, biz)
	}
	cta := "Pilih paket"
	if !trial {
		cta = "Perpanjang langganan"
	}
	greet := strings.TrimSpace(name)
	if greet == "" {
		greet = "Kak"
	}
	html = fmt.Sprintf(`<p>Halo %s,</p>
<p>%s <b>%s</b> berakhir <b>%s</b> (%s).</p>
<p>%s</p>
<p><a href="%s" style="display:inline-block;background:#174ea6;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">%s</a></p>
<p style="color:#64748b;font-size:13px">Tombol ini langsung membuka halaman langganan dalam keadaan masuk, berlaku 3 hari dan hanya sekali pakai. Jangan teruskan email ini ke orang lain.</p>`,
		safeAccountHTML(greet), what, safeAccountHTML(biz), when, endStr, after, link, cta)
	text = fmt.Sprintf("Halo %s,\n\n%s %s berakhir %s (%s).\n%s\n\n%s: %s\n\nLink langsung masuk, berlaku 3 hari & sekali pakai. Jangan teruskan email ini.\n",
		greet, what, biz, when, endStr, after, cta, link)
	return
}

// CreateLoginLink membuat link sekali pakai → /auth/link?token=… di web.
func (s *Service) CreateLoginLink(ctx context.Context, accountID, tenantID uuid.UUID, purpose, nextPath string) (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	token := hex.EncodeToString(raw)
	sum := sha256.Sum256([]byte(token))
	if _, err := s.repo.db.ExecContext(ctx, `
		INSERT INTO account_login_links (token_hash, account_id, tenant_id, purpose, next_path, expires_at)
		VALUES ($1,$2,$3,$4,$5,$6)`,
		hex.EncodeToString(sum[:]), accountID, tenantID, purpose, nextPath, time.Now().Add(loginLinkTTL)); err != nil {
		return "", err
	}
	return platformenv.PlatformURL("/auth/link?token=" + url.QueryEscape(token)), nil
}

// LoginLinkResult = sesi akun + tujuan (slug tenant & path admin).
type LoginLinkResult struct {
	AuthResponse
	TenantSlug string `json:"tenant_slug"`
	NextPath   string `json:"next_path"`
}

var errLoginLinkInvalid = errors.New("link sudah kedaluwarsa atau sudah dipakai, silakan masuk seperti biasa")

// RedeemLoginLink menukar token sekali pakai dengan sesi akun. Akun harus
// masih owner tenant tersebut.
func (s *Service) RedeemLoginLink(ctx context.Context, token string) (*LoginLinkResult, error) {
	token = strings.TrimSpace(token)
	if len(token) != 64 {
		return nil, errLoginLinkInvalid
	}
	sum := sha256.Sum256([]byte(token))
	var row struct {
		AccountID uuid.UUID `db:"account_id"`
		TenantID  uuid.UUID `db:"tenant_id"`
		NextPath  string    `db:"next_path"`
	}
	err := s.repo.db.GetContext(ctx, &row, `
		UPDATE account_login_links SET used_at = NOW()
		WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
		RETURNING account_id, tenant_id, next_path`, hex.EncodeToString(sum[:]))
	if err != nil {
		return nil, errLoginLinkInvalid
	}
	var slug string
	if err := s.repo.db.GetContext(ctx, &slug, `
		SELECT t.slug FROM tenants t
		JOIN workspaces w ON w.tenant_id = t.id
		JOIN workspace_memberships m ON m.workspace_id = w.id
		WHERE t.id = $1 AND m.account_id = $2 AND LOWER(m.role) = 'owner' LIMIT 1`, row.TenantID, row.AccountID); err != nil {
		return nil, errLoginLinkInvalid
	}
	acc, err := s.repo.GetAccountByID(ctx, row.AccountID)
	if err != nil || acc == nil {
		return nil, errLoginLinkInvalid
	}
	tok, err := s.authSvc.GenerateAccountToken(acc.ID)
	if err != nil {
		return nil, err
	}
	return &LoginLinkResult{AuthResponse: AuthResponse{Token: tok, Account: *acc}, TenantSlug: slug, NextPath: row.NextPath}, nil
}

func dateOnly(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, t.Location())
}

func containsInt(xs []int, v int) bool {
	for _, x := range xs {
		if x == v {
			return true
		}
	}
	return false
}

// ReminderRecipientAllowed: di luar produksi (staging = salinan data owner
// asli) email hanya dikirim ke alamat di REMINDER_TEST_EMAILS (pisah koma).
func ReminderRecipientAllowed(email string) bool {
	if strings.EqualFold(strings.TrimSpace(os.Getenv("APP_ENV")), "production") {
		return true
	}
	for _, e := range strings.Split(os.Getenv("REMINDER_TEST_EMAILS"), ",") {
		if e = strings.TrimSpace(e); e != "" && strings.EqualFold(e, strings.TrimSpace(email)) {
			return true
		}
	}
	return false
}

// Package activation membantu pendaftar baru sampai transaksi pertamanya:
//   - daftar "Perlu dibantu" di panel admin (siapa macet, di langkah apa);
//   - pengingat otomatis H+1, H+4, H+10 lewat email (H+1 juga push).
//
// Pengingat berhenti sendiri begitu ada transaksi, owner chat ke WhatsApp
// Bookinaja, atau ia memilih berhenti berlangganan.
package activation

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"

	platformenv "github.com/helwiza/backend/internal/platform/env"
	"github.com/helwiza/backend/internal/platform/mailer"
	"github.com/helwiza/backend/internal/platformadmin"
)

const (
	settingKey = "activation_messages"
	dailyCap   = 40 // paket email gratis dibagi dengan email akun & langganan
	loginPath  = "/login"
)

var wib = time.FixedZone("WIB", 7*3600)

// Deps = kebutuhan dari paket lain, disuntik dari main.
type Deps struct {
	Mailer    mailer.Provider
	Emails    *platformadmin.Repository
	LoginLink func(ctx context.Context, accountID, tenantID uuid.UUID, purpose, nextPath string) (string, error)
	// Push mengembalikan true bila owner punya perangkat terdaftar.
	Push func(ctx context.Context, accountID, title, body string, data map[string]string) bool
	// Allowed menyaring penerima di luar produksi (staging = salinan data asli).
	Allowed func(email string) bool
}

type Service struct {
	db *sqlx.DB
	d  Deps
}

func NewService(db *sqlx.DB, d Deps) *Service { return &Service{db: db, d: d} }

type Settings struct {
	Enabled bool `json:"enabled"`
	// Since = kapan dinyalakan. Yang daftar sebelumnya tidak dikirimi.
	Since *time.Time `json:"since,omitempty"`
}

func (s *Service) loadSettings(ctx context.Context) (Settings, error) {
	var st Settings
	var raw []byte
	err := s.db.GetContext(ctx, &raw, `SELECT value_json FROM platform_feature_settings WHERE key=$1`, settingKey)
	if errors.Is(err, sql.ErrNoRows) {
		return st, nil
	}
	if err != nil {
		return st, err
	}
	return st, json.Unmarshal(raw, &st)
}

func (s *Service) saveEnabled(ctx context.Context, on bool) (Settings, error) {
	st, err := s.loadSettings(ctx)
	if err != nil {
		return st, err
	}
	if !on {
		st = Settings{}
	} else if !st.Enabled || st.Since == nil {
		now := time.Now()
		st = Settings{Enabled: true, Since: &now}
	}
	raw, _ := json.Marshal(st)
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at) VALUES ($1, $2::jsonb, NOW())
		ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`, settingKey, string(raw))
	return st, err
}

// Row = tenant trial yang belum punya transaksi.
type Row struct {
	TenantID    uuid.UUID `db:"tenant_id" json:"tenant_id"`
	Name        string    `db:"name" json:"name"`
	Slug        string    `db:"slug" json:"slug"`
	AppMode     string    `db:"app_mode" json:"app_mode"`
	CreatedAt   time.Time `db:"created_at" json:"created_at"`
	TrialEnd    time.Time `db:"trial_end" json:"trial_end"`
	AccountID   uuid.UUID `db:"account_id" json:"account_id"`
	OwnerName   string    `db:"owner_name" json:"owner_name"`
	Email       string    `db:"email" json:"email"`
	Phone       string    `db:"phone" json:"phone"`
	HasItems    bool      `db:"has_items" json:"-"`
	Published   bool      `db:"published" json:"-"`
	Chatted     bool      `db:"chatted" json:"chatted"`           // pernah chat ke WA Bookinaja sejak daftar
	OwnerActive bool      `db:"owner_active" json:"-"`            // bisnis lain miliknya sudah dipakai
	OptedOut    bool      `db:"opted_out" json:"opted_out"`       // berhenti berlangganan
	EmailStatus string    `db:"email_status" json:"email_status"` // status email terakhir ke owner
	Steps       string    `db:"steps" json:"steps"`               // langkah terkirim, pisah koma
	Stage       string    `db:"-" json:"stage"`
}

const rowsSQL = `
WITH used AS (
	SELECT tenant_id FROM bookings WHERE deleted_at IS NULL AND status <> 'cancelled'
	UNION
	SELECT tenant_id FROM sales_orders WHERE deleted_at IS NULL AND status NOT IN ('cancelled','open')
), owners AS (
	SELECT DISTINCT ON (w.tenant_id) w.tenant_id, m.account_id
	FROM workspaces w
	JOIN workspace_memberships m ON m.workspace_id = w.id AND LOWER(m.role) = 'owner' AND m.status = 'active'
	WHERE w.archived_at IS NULL
	ORDER BY w.tenant_id, m.created_at
), acc AS (
	SELECT a.id, COALESCE(a.name,'') AS name, COALESCE(a.email,'') AS email, COALESCE(a.phone,'') AS phone,
		regexp_replace(regexp_replace(COALESCE(a.phone,''),'[^0-9]','','g'),'^(0|620|(?=8))','62') AS wa
	FROM accounts a WHERE a.id IN (SELECT account_id FROM owners)
)
SELECT t.id AS tenant_id, COALESCE(t.name,'') AS name, t.slug,
	COALESCE(NULLIF(t.booking_form_config->>'app_mode',''),'booking_pos') AS app_mode,
	t.created_at, t.subscription_current_period_end AS trial_end,
	a.id AS account_id, a.name AS owner_name, a.email, a.phone,
	(EXISTS (SELECT 1 FROM resources r WHERE r.tenant_id = t.id)
		OR EXISTS (SELECT 1 FROM fnb_items f WHERE f.tenant_id = t.id)) AS has_items,
	COALESCE(t.is_published,false) AS published,
	EXISTS (SELECT 1 FROM whatsapp_contacts c JOIN whatsapp_accounts wa ON wa.id = c.account_id AND wa.owner_type = 'platform'
		WHERE c.wa_phone = a.wa AND length(a.wa) >= 10 AND c.last_inbound_at > t.created_at) AS chatted,
	EXISTS (SELECT 1 FROM owners o2 JOIN used u ON u.tenant_id = o2.tenant_id WHERE o2.account_id = a.id) AS owner_active,
	EXISTS (SELECT 1 FROM account_email_opt_outs x WHERE x.account_id = a.id) AS opted_out,
	COALESCE((SELECT l.status FROM platform_email_logs l WHERE LOWER(l.recipient) = LOWER(a.email) ORDER BY l.created_at DESC LIMIT 1),'') AS email_status,
	COALESCE((SELECT string_agg(am.step, ',' ORDER BY am.created_at) FROM activation_messages am WHERE am.account_id = a.id),'') AS steps
FROM tenants t
JOIN owners o ON o.tenant_id = t.id
JOIN acc a ON a.id = o.account_id
WHERE NOT COALESCE(t.is_demo,false)
  AND LOWER(COALESCE(t.subscription_status,'')) = 'trial' AND t.subscription_current_period_end > NOW()
  AND NOT EXISTS (SELECT 1 FROM used u WHERE u.tenant_id = t.id)
ORDER BY t.created_at DESC`

func (s *Service) stuck(ctx context.Context) ([]Row, error) {
	out := []Row{}
	if err := s.db.SelectContext(ctx, &out, rowsSQL); err != nil {
		return nil, err
	}
	for i := range out {
		out[i].Stage = out[i].stage()
	}
	return out, nil
}

func (r Row) posOnly() bool { return r.AppMode == "pos_only" }

func (r Row) stage() string {
	switch {
	case !r.HasItems:
		return StageSetup
	case !r.Published && !r.posOnly():
		return StagePublish
	}
	return StageFirstTx
}

func (r Row) emailDead() bool {
	switch r.EmailStatus {
	case "bounced", "suppressed", "complained":
		return true
	}
	return r.Email == ""
}

// dueStep = langkah yang jatuh tempo menurut umur tenant; "" bila tidak ada.
// Tiap langkah punya jendela, jadi yang terlewat tidak dikirim beruntun.
func dueStep(age time.Duration) string {
	const day = 24 * time.Hour
	switch {
	case age >= day && age < 4*day:
		return StepD1
	case age >= 4*day && age < 10*day:
		return StepD4
	case age >= 10*day && age < 14*day:
		return StepD10
	}
	return ""
}

// nextStep menentukan langkah yang perlu dikirim sekarang untuk baris ini.
func (r Row) nextStep(now, since time.Time) string {
	if r.Chatted || r.OwnerActive || r.OptedOut || r.CreatedAt.Before(since) {
		return ""
	}
	step := dueStep(now.Sub(r.CreatedAt))
	for _, sent := range strings.Split(r.Steps, ",") {
		if sent == step {
			return ""
		}
	}
	return step
}

// Start memeriksa tiap 10 menit.
func (s *Service) Start(ctx context.Context) {
	go func() {
		t := time.NewTicker(10 * time.Minute)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				s.refreshEmailStatus(ctx)
				if err := s.run(ctx, time.Now()); err != nil {
					log.Printf("[activation] %v", err)
				}
			}
		}
	}()
}

func (s *Service) run(ctx context.Context, now time.Time) error {
	if h := now.In(wib).Hour(); h < 9 || h >= 20 {
		return nil
	}
	st, err := s.loadSettings(ctx)
	if err != nil || !st.Enabled || st.Since == nil || s.d.Mailer == nil || !s.d.Mailer.Enabled() {
		return err
	}
	var today int
	if err := s.db.GetContext(ctx, &today, `
		SELECT count(*) FROM activation_messages
		WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'`); err != nil {
		return err
	}
	rows, err := s.stuck(ctx)
	if err != nil {
		return err
	}
	for _, r := range rows {
		if today >= dailyCap {
			return nil
		}
		step := r.nextStep(now, *st.Since)
		if step == "" || !s.d.Allowed(r.Email) {
			continue
		}
		// Klaim dulu: aman walau dua instance API jalan bersamaan.
		res, err := s.db.ExecContext(ctx, `
			INSERT INTO activation_messages (account_id, step, tenant_id, stage) VALUES ($1,$2,$3,$4)
			ON CONFLICT DO NOTHING`, r.AccountID, step, r.TenantID, r.Stage)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			continue
		}
		today++
		emailed, pushed := s.send(ctx, r, step)
		if _, err := s.db.ExecContext(ctx, `UPDATE activation_messages SET emailed=$3, pushed=$4 WHERE account_id=$1 AND step=$2`,
			r.AccountID, step, emailed, pushed); err != nil {
			log.Printf("[activation] catat hasil: %v", err)
		}
	}
	return nil
}

func (s *Service) send(ctx context.Context, r Row, step string) (emailed, pushed bool) {
	m := compose(step, r.Stage, r.bizName(), r.posOnly())
	if m.PushTitle != "" && s.d.Push != nil {
		pushed = s.d.Push(ctx, r.AccountID.String(), m.PushTitle, m.PushBody, map[string]string{
			"type": "activation", "tenant_id": r.TenantID.String(),
		})
	}
	if r.emailDead() {
		return false, pushed
	}
	link, err := s.d.LoginLink(ctx, r.AccountID, r.TenantID, "activation", m.Path)
	if err != nil {
		log.Printf("[activation] link %s: %v", r.Slug, err)
		return false, pushed
	}
	stop := StopURL(r.AccountID)
	htmlBody, text := m.render(r.OwnerName, link, s.d.Emails.SupportWALink(ctx, waText(r.bizName())), stop)
	req := mailer.SendRequest{
		To: []string{r.Email}, Subject: m.Subject, HTML: htmlBody, Text: text,
		Headers: map[string]string{
			"List-Unsubscribe":      "<" + stop + ">",
			"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
		},
		Tags: map[string]string{"source": "activation", "event_key": "activation_" + step, "template_key": "activation_" + step + "_" + r.Stage},
	}
	// Log bisa dibaca di panel: link masuk sekali pakai tidak ikut dicatat.
	logged := req
	safe := platformenv.PlatformURL(loginPath)
	logged.HTML = strings.ReplaceAll(htmlBody, link, safe)
	logged.Text = strings.ReplaceAll(text, link, safe)
	logID, err := s.d.Emails.CreateEmailLog(ctx, platformadmin.CreateEmailLogInput{
		Provider: "resend", Source: "activation", EventKey: req.Tags["event_key"], TemplateKey: req.Tags["template_key"],
		Recipient: r.Email, Subject: m.Subject, Status: "queued", RequestPayload: logged, Tags: req.Tags,
	})
	if err != nil {
		log.Printf("[activation] log email %s: %v", r.Slug, err)
		return false, pushed
	}
	resp, err := s.d.Mailer.Send(ctx, req)
	if err != nil {
		log.Printf("[activation] kirim %s: %v", r.Slug, err)
		_ = s.d.Emails.UpdateEmailLogDispatch(ctx, logID, "", "failed", err.Error())
		return false, pushed
	}
	if err := s.d.Emails.UpdateEmailLogDispatch(ctx, logID, resp.ID, "accepted", ""); err != nil {
		log.Printf("[activation] status email: %v", err)
	}
	return true, pushed
}

func (r Row) bizName() string {
	if n := strings.Join(strings.Fields(r.Name), " "); n != "" {
		return n
	}
	return r.Slug
}

// waText dikenali sourcePhrases di whatsapp/bot.go sebagai chat dari email.
func waText(biz string) string {
	return "Halo Bookinaja, saya butuh bantuan menyiapkan " + biz + "."
}

// refreshEmailStatus mengambil status akhir (delivered/bounced/…) dari Resend
// untuk semua email yang baru dikirim, supaya yang mental terlihat di panel.
func (s *Service) refreshEmailStatus(ctx context.Context) {
	if s.d.Mailer == nil || !s.d.Mailer.Enabled() {
		return
	}
	var logs []struct {
		ID         string `db:"id"`
		ProviderID string `db:"provider_message_id"`
		Status     string `db:"status"`
	}
	if err := s.db.SelectContext(ctx, &logs, `
		SELECT id::text AS id, provider_message_id, status FROM platform_email_logs
		WHERE status IN ('accepted','sent','delivery_delayed') AND provider_message_id <> ''
		  AND created_at > now() - interval '3 days' AND created_at < now() - interval '1 minute'
		ORDER BY updated_at LIMIT 10`); err != nil {
		log.Printf("[activation] baca status email: %v", err)
		return
	}
	for _, l := range logs {
		e, err := s.d.Mailer.GetSent(ctx, l.ProviderID)
		if err != nil {
			log.Printf("[activation] status email dari Resend: %v", err)
			return
		}
		status := e.LastEvent
		if status == "" {
			status = l.Status
		}
		if _, err := s.db.ExecContext(ctx, `UPDATE platform_email_logs SET status=$2::varchar, updated_at=now() WHERE id::text=$1`, l.ID, status); err != nil {
			log.Printf("[activation] simpan status email: %v", err)
		}
		time.Sleep(600 * time.Millisecond) // batas Resend 2 permintaan/detik
	}
}

// --- berhenti berlangganan ---

func stopToken(accountID uuid.UUID) string {
	h := hmac.New(sha256.New, []byte("email-stop:"+os.Getenv("JWT_SECRET")))
	h.Write([]byte(accountID.String()))
	return hex.EncodeToString(h.Sum(nil))
}

// StopURL = link berhenti berlangganan bertanda tangan, tanpa login.
func StopURL(accountID uuid.UUID) string {
	return platformenv.PlatformURL("/api/v1/platform/email-stop?a=" + accountID.String() + "&t=" + stopToken(accountID))
}

func (s *Service) optOut(ctx context.Context, accountID uuid.UUID) error {
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO account_email_opt_outs (account_id) SELECT id FROM accounts WHERE id=$1 ON CONFLICT DO NOTHING`, accountID)
	return err
}

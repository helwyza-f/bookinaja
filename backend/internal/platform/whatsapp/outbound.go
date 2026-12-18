package whatsapp

// Chat yang DIMULAI oleh Bookinaja (orangnya belum pernah chat ke WABA):
//   - "Chat duluan" dari panel: membuka percakapan, admin memilih template.
//   - Sapaan pendaftar baru: template dikirim otomatis sekali per nomor.
// Pesan pertama selalu template (aturan Meta); teks bebas baru bisa setelah
// orangnya membalas.

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// DefaultWelcomeTemplate = nama template bawaan sapaan pendaftar baru.
// {{1}} = nama owner, {{2}} = nama bisnis.
const DefaultWelcomeTemplate = "sapaan_daftar"

const (
	welcomeDelay    = 10 * time.Minute // beri waktu bila ia chat duluan
	welcomeMaxAge   = 24 * time.Hour   // lewat dari ini tak lagi relevan
	welcomeDailyCap = 50               // pengaman bila ada pendaftaran palsu massal
)

// toWAPhone mengubah 08…/8…/+62… menjadi format WhatsApp 62…; "" bila tak valid.
func toWAPhone(raw string) string {
	d := strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, raw)
	switch {
	case strings.HasPrefix(d, "620"):
		d = "62" + d[3:]
	case strings.HasPrefix(d, "0"):
		d = "62" + d[1:]
	case strings.HasPrefix(d, "8"):
		d = "62" + d
	}
	if len(d) < 10 || len(d) > 15 {
		return ""
	}
	return d
}

var errBadPhone = errors.New("nomor WhatsApp tidak valid")

// OpenContact memastikan nomor punya kontak di akun tsb tanpa menandainya
// sebagai chat masuk. created=false bila kontaknya sudah ada.
func (r *Repository) OpenContact(ctx context.Context, accountID uuid.UUID, phone, name, source string) (*Contact, bool, error) {
	phone = toWAPhone(phone)
	if phone == "" {
		return nil, false, errBadPhone
	}
	var id uuid.UUID
	err := r.db.GetContext(ctx, &id, `
		INSERT INTO whatsapp_contacts (account_id, wa_phone, profile_name, source, status, updated_at)
		VALUES ($1,$2,$3,$4,'open',now())
		ON CONFLICT (account_id, wa_phone) DO NOTHING
		RETURNING id`, accountID, phone, truncateStr(strings.TrimSpace(name), 128), source)
	created := err == nil
	if errors.Is(err, sql.ErrNoRows) {
		err = r.db.GetContext(ctx, &id, `SELECT id FROM whatsapp_contacts WHERE account_id=$1 AND wa_phone=$2`, accountID, phone)
	}
	if err != nil {
		return nil, false, err
	}
	c, err := r.ContactByID(ctx, id)
	return c, created, err
}

// OpenThread membuka percakapan ke nomor yang belum pernah chat (tanpa mengirim).
func (s *Service) OpenThread(ctx context.Context, phone, name, source string) (*Contact, bool, error) {
	acc, err := s.platformAccount(ctx)
	if err != nil {
		return nil, false, err
	}
	if acc.OwnerType != "platform" {
		return nil, false, ErrNotFound
	}
	c, created, err := s.repo.OpenContact(ctx, acc.ID, phone, name, source)
	if err == nil && created && s.onNewCont != nil {
		s.onNewCont(ctx, c) // ikut jadi lead & tertaut ke tenant-nya
	}
	return c, created, err
}

// OpenThread - POST /platform/wa/threads/open {phone,name}.
func (h *AdminHandler) OpenThread(c *gin.Context) {
	var req struct {
		Phone string `json:"phone"`
		Name  string `json:"name"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	ct, created, err := h.svc.OpenThread(c.Request.Context(), req.Phone, req.Name, "outbound")
	if errors.Is(err, errBadPhone) {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if err != nil {
		respondRepoErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"contact_id": ct.ID, "created": created})
}

// --- Sapaan pendaftar baru ---

type welcomeTarget struct {
	Phone    string `db:"phone"`
	Name     string `db:"name"`
	Business string `db:"business"`
}

// welcomeTargets = owner tenant baru (bukan demo) yang nomornya belum punya
// percakapan apa pun di WABA platform.
func (r *Repository) welcomeTargets(ctx context.Context, accountID uuid.UUID, since, until time.Time, limit int) ([]welcomeTarget, error) {
	var out []welcomeTarget
	err := r.db.SelectContext(ctx, &out, `
		SELECT DISTINCT ON (p.phone) p.phone, a.name, t.name AS business
		FROM tenants t
		JOIN workspaces w ON w.tenant_id = t.id AND w.archived_at IS NULL
		JOIN workspace_memberships m ON m.workspace_id = w.id AND m.role = 'owner' AND m.status = 'active'
		JOIN accounts a ON a.id = m.account_id
		CROSS JOIN LATERAL (SELECT regexp_replace(regexp_replace(a.phone,'[^0-9]','','g'),'^(0|620|(?=8))','62') AS phone) p
		WHERE NOT COALESCE(t.is_demo,false) AND t.created_at > $2 AND t.created_at <= $3
		  AND length(p.phone) >= 9
		  AND NOT EXISTS (SELECT 1 FROM whatsapp_contacts c WHERE c.account_id = $1 AND c.wa_phone = p.phone)
		ORDER BY p.phone, t.created_at
		LIMIT $4`, accountID, since, until, limit)
	return out, err
}

func (r *Repository) welcomeSentToday(ctx context.Context) (int, error) {
	var n int
	err := r.db.GetContext(ctx, &n, `
		SELECT count(*) FROM whatsapp_messages WHERE auto_reply='welcome'
		  AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'`)
	return n, err
}

// welcomeHour: hanya kirim 08.00–20.00 WIB; yang daftar malam disapa paginya.
func welcomeHour(t time.Time) bool {
	h := t.In(time.FixedZone("WIB", 7*3600)).Hour()
	return h >= 8 && h < 20
}

// welcomeParam merapikan nilai variabel template (Meta menolak baris baru & kosong).
func welcomeParam(v, fallback string) string {
	v = strings.Join(strings.Fields(v), " ")
	if rs := []rune(v); len(rs) > 60 {
		v = strings.TrimSpace(string(rs[:60]))
	}
	return orDefault(v, fallback)
}

func renderTemplate(body string, params []string) string {
	for i, p := range params {
		body = strings.ReplaceAll(body, "{{"+strconv.Itoa(i+1)+"}}", p)
	}
	return body
}

// StartWelcome menjalankan sapaan pendaftar baru (bila dinyalakan di panel).
func (s *Service) StartWelcome(ctx context.Context) {
	go func() {
		t := time.NewTicker(time.Minute)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				if err := s.runWelcome(ctx, time.Now()); err != nil {
					log.Printf("[whatsapp] sapaan pendaftar baru: %v", err)
				}
			}
		}
	}()
}

func (s *Service) runWelcome(ctx context.Context, now time.Time) error {
	b, ok := s.botSettings(ctx)
	if !ok || !b.WelcomeEnabled || b.WelcomeSince == nil || !welcomeHour(now) {
		return nil
	}
	acc, err := s.platformAccount(ctx)
	if err != nil {
		return err
	}
	if acc.OwnerType != "platform" {
		return nil
	}
	// Yang sudah daftar sebelum fitur dinyalakan tidak disapa.
	since := now.Add(-welcomeMaxAge)
	if b.WelcomeSince.After(since) {
		since = *b.WelcomeSince
	}
	sent, err := s.repo.welcomeSentToday(ctx)
	if err != nil {
		return err
	}
	left := welcomeDailyCap - sent
	if left <= 0 {
		return nil
	}
	targets, err := s.repo.welcomeTargets(ctx, acc.ID, since, now.Add(-welcomeDelay), min(left, 20))
	if err != nil || len(targets) == 0 {
		return err
	}

	// Template dicek dulu: bila belum disetujui, pendaftar tetap menunggu giliran.
	tpls, err := s.ListTemplates(ctx, acc.ID)
	if err != nil {
		return err
	}
	var tpl *Template
	for i := range tpls {
		if tpls[i].Name == b.WelcomeTemplate && tpls[i].Status == "APPROVED" {
			tpl = &tpls[i]
			break
		}
	}
	if tpl == nil {
		return errors.New("template " + b.WelcomeTemplate + " belum disetujui Meta")
	}
	if tpl.ParamCount > 2 {
		return errors.New("template " + tpl.Name + " punya lebih dari 2 variabel")
	}

	for _, w := range targets {
		// Kontak baru = klaim: satu nomor hanya sekali, walau dua instance jalan.
		c, created, err := s.OpenThread(ctx, w.Phone, w.Name, "signup")
		if err != nil {
			log.Printf("[whatsapp] gagal membuka kontak pendaftar: %v", err)
			continue
		}
		if !created {
			continue
		}
		params := []string{welcomeParam(w.Name, "Kak"), welcomeParam(w.Business, "bisnismu")}[:tpl.ParamCount]
		if _, err := s.sendTemplateTagged(ctx, c.ID, tpl.Name, tpl.Language, bodyComponents(params),
			strings.ToLower(tpl.Category), renderTemplate(tpl.BodyText, params), "welcome"); err != nil {
			log.Printf("[whatsapp] gagal menyapa pendaftar %s: %v", c.ID, err)
		}
	}
	return nil
}

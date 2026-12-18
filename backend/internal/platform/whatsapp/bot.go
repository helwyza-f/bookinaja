package whatsapp

// Bot balasan otomatis untuk nomor WABA platform: setiap orang yang menyapa
// (traffic website/iklan/langsung) langsung dibalas pesan yang menggali
// kebutuhan & niatnya. Teks bisa beda per sumber chat. Kontak lama yang lama
// tidak chat disapa lagi saat kembali.
// Setelan disimpan di platform_feature_settings (key wa_bot) & diatur dari panel.

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"log"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/jmoiron/sqlx"
)

const botSettingKey = "wa_bot"

// BotRule = teks balasan untuk satu kunci (sumber chat / nama template).
type BotRule struct {
	Key  string `json:"key"`
	Text string `json:"text"`
}

// BotSettings = setelan bot. Placeholder {nama} = nama profil WA customer.
type BotSettings struct {
	GreetingEnabled  bool      `json:"greeting_enabled"`
	GreetingDefault  string    `json:"greeting_default"`
	GreetingBySource []BotRule `json:"greeting_by_source"` // key: website|website:<ref>|ads|direct
	// Sapa ulang kontak lama bila chat terakhirnya >= N hari lalu (0 = tidak).
	ReturningAfterDays int `json:"returning_after_days"`
	// Setelah sapaan, kirim tombol "izinkan ditelepon" (WhatsApp Calling) agar
	// tim bisa langsung menelepon lead dari inbox. Pointer: nil = default mati
	// (kartu izin dirender WhatsApp, tak bisa diatur; dikirim manual dari inbox).
	CallPermissionEnabled *bool  `json:"call_permission_enabled"`
	CallPermissionText    string `json:"call_permission_text"`
	CallPermissionMode    string `json:"call_permission_mode"`
	// Balasan otomatis saat telepon lead tidak terangkat (nil = aktif).
	MissedCallEnabled *bool  `json:"missed_call_enabled"`
	MissedCallText    string `json:"missed_call_text"`
	// Sapaan template untuk pendaftar baru yang belum pernah chat (bawaan mati).
	WelcomeEnabled  bool       `json:"welcome_enabled"`
	WelcomeTemplate string     `json:"welcome_template"`
	WelcomeSince    *time.Time `json:"welcome_since,omitempty"` // kapan dinyalakan
}

// Kapan tombol "📞 Telepon Bookinaja" dikirim otomatis:
//
//	after_reply (bawaan): saat lead membalas sapaan bot pertama kali
//	greeting: langsung setelah sapaan
//	off: tidak otomatis (tetap bisa manual lewat tombol Telepon di inbox)
func (b BotSettings) callPermissionMode() string {
	switch b.CallPermissionMode {
	case "off", "greeting", "after_reply":
		return b.CallPermissionMode
	}
	if b.CallPermissionEnabled != nil && !*b.CallPermissionEnabled {
		return "off"
	}
	return "after_reply"
}

// DefaultMissedCallText = balasan bawaan saat telepon lead tak terangkat.
const DefaultMissedCallText = `Maaf kak {nama}, tim kami sedang tidak bisa mengangkat telepon 🙏
Kami telepon balik sebentar lagi ya 😊`

// missedCallReply mengirim balasan otomatis utk telepon masuk yg terlewat.
// Telepon tak membuka 24 jam window: bila window tertutup, Meta menolak dan
// kita cukup mencatat log (tim tetap bisa telepon balik dgn izin callback).
func (s *Service) missedCallReply(ctx context.Context, c *Contact) {
	b, _ := s.botSettings(ctx)
	if b.MissedCallEnabled != nil && !*b.MissedCallEnabled {
		return
	}
	text := b.MissedCallText
	if text == "" {
		text = DefaultMissedCallText
	}
	s.sendAuto(ctx, c, "missed_call", text)
}

// DefaultGreeting = sapaan bawaan: menggali jenis bisnis, skala & kebutuhan.
const DefaultGreeting = `Halo kak {nama}, terima kasih sudah menghubungi Bookinaja 🙏

Biar kami bisa bantu dengan tepat, boleh diceritakan sedikit:
1. Jenis bisnisnya apa? (mis. rental PS/PC, studio, lapangan olahraga, kafe/F&B, lainnya)
2. Ada berapa cabang / unit?
3. Yang paling ingin dibantu: booking online, kasir (POS), laporan keuangan, atau semuanya?

Kalau lebih nyaman ngobrol langsung, kakak juga bisa langsung telepon nomor ini ya 📞

Tim kami akan segera membalas 😊`

func defaultBotSettings() BotSettings {
	g := strings.TrimSpace(os.Getenv("WHATSAPP_GREETING_TEXT"))
	if g == "" {
		g = DefaultGreeting
	}
	return BotSettings{GreetingEnabled: true, GreetingDefault: g, ReturningAfterDays: 7}
}

func (b *BotSettings) normalize() {
	b.GreetingDefault = strings.TrimSpace(b.GreetingDefault)
	b.CallPermissionText = strings.TrimSpace(b.CallPermissionText)
	b.CallPermissionMode = b.callPermissionMode()
	b.MissedCallText = strings.TrimSpace(b.MissedCallText)
	if b.MissedCallEnabled == nil {
		on := true
		b.MissedCallEnabled = &on
	}
	b.WelcomeTemplate = orDefault(strings.TrimSpace(b.WelcomeTemplate), DefaultWelcomeTemplate)
	if !b.WelcomeEnabled {
		b.WelcomeSince = nil
	} else if b.WelcomeSince == nil {
		now := time.Now()
		b.WelcomeSince = &now
	}
	if b.ReturningAfterDays < 0 {
		b.ReturningAfterDays = 0
	}
	if b.ReturningAfterDays > 365 {
		b.ReturningAfterDays = 365
	}
	clean := func(in []BotRule) []BotRule {
		out := make([]BotRule, 0, len(in))
		for _, r := range in {
			r.Key = strings.ToLower(strings.TrimSpace(r.Key))
			r.Text = strings.TrimSpace(r.Text)
			if r.Key != "" && r.Text != "" {
				out = append(out, r)
			}
		}
		return out
	}
	b.GreetingBySource = clean(b.GreetingBySource)
}

// greetingFor memilih teks: website:<ref> → website → default.
func (b BotSettings) greetingFor(source, detail string) string {
	keys := []string{}
	if detail != "" {
		keys = append(keys, source+":"+strings.ToLower(detail))
	}
	keys = append(keys, source)
	for _, k := range keys {
		for _, r := range b.GreetingBySource {
			if r.Key == k {
				return r.Text
			}
		}
	}
	return b.GreetingDefault
}

// --- penyimpanan (cache 1 menit) ---

type botStore struct {
	db       *sqlx.DB
	mu       sync.Mutex
	cached   *BotSettings
	cachedAt time.Time
}

func (s *Service) SetBotDB(db *sqlx.DB) { s.bot = &botStore{db: db} }

func (s *Service) LoadBotSettings(ctx context.Context) (BotSettings, error) {
	b := defaultBotSettings()
	if s.bot == nil || s.bot.db == nil {
		return b, errors.New("bot belum diinisialisasi")
	}
	var raw json.RawMessage
	err := s.bot.db.GetContext(ctx, &raw, `SELECT value_json FROM platform_feature_settings WHERE key=$1 LIMIT 1`, botSettingKey)
	if errors.Is(err, sql.ErrNoRows) {
		return b, nil
	}
	if err != nil {
		return b, err
	}
	_ = json.Unmarshal(raw, &b)
	b.normalize()
	return b, nil
}

func (s *Service) SaveBotSettings(ctx context.Context, b BotSettings) (BotSettings, error) {
	b.normalize()
	if s.bot == nil || s.bot.db == nil {
		return b, errors.New("bot belum diinisialisasi")
	}
	raw, _ := json.Marshal(b)
	if _, err := s.bot.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ($1, $2::jsonb, NOW())
		ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
		botSettingKey, string(raw)); err != nil {
		return b, err
	}
	s.bot.mu.Lock()
	cp := b
	s.bot.cached, s.bot.cachedAt = &cp, time.Now()
	s.bot.mu.Unlock()
	return b, nil
}

func (s *Service) botSettings(ctx context.Context) (BotSettings, bool) {
	if s.bot == nil {
		// Tanpa DB: perilaku lama (sapaan dari env/SetGreeting).
		return BotSettings{GreetingEnabled: s.greetingText != "", GreetingDefault: s.greetingText}, true
	}
	s.bot.mu.Lock()
	if s.bot.cached != nil && time.Since(s.bot.cachedAt) < time.Minute {
		b := *s.bot.cached
		s.bot.mu.Unlock()
		return b, true
	}
	s.bot.mu.Unlock()
	b, err := s.LoadBotSettings(ctx)
	if err != nil {
		log.Printf("[whatsapp] gagal memuat setelan bot: %v", err)
		return b, false
	}
	s.bot.mu.Lock()
	cp := b
	s.bot.cached, s.bot.cachedAt = &cp, time.Now()
	s.bot.mu.Unlock()
	return b, true
}

// --- sumber chat ---

// refTag = penanda halaman di teks awal link wa.me website, mis. "[ref:pricing]".
var refTag = regexp.MustCompile(`\[ref:([a-z0-9_\-/]{1,60})\]`)

// referral = blok referral Meta untuk chat dari iklan Click-to-WhatsApp.
type referral struct {
	SourceURL  string `json:"source_url"`
	SourceID   string `json:"source_id"`
	SourceType string `json:"source_type"` // ad|post
	Headline   string `json:"headline"`
	CtwaClid   string `json:"ctwa_clid"`
}

// detectSource menentukan sumber chat dari referral iklan / tag ref / teks.
func detectSource(ref *referral, body string) (source, detail string) {
	if ref != nil && (ref.SourceID != "" || ref.SourceURL != "" || ref.CtwaClid != "") {
		detail = ref.Headline
		if detail == "" {
			detail = ref.SourceURL
		}
		if detail == "" {
			detail = ref.SourceID
		}
		if ref.SourceType == "post" {
			return "post", detail
		}
		return "ads", detail
	}
	low := strings.ToLower(body)
	if m := refTag.FindStringSubmatch(low); m != nil {
		return "website", m[1] // link lama yg masih bertag [ref:...]
	}
	for _, p := range sourcePhrases {
		if strings.Contains(low, p.phrase) {
			return "website", p.ref
		}
	}
	// Link website lain selalu dibuka "Halo Bookinaja,".
	if strings.HasPrefix(strings.TrimSpace(low), "halo bookinaja") {
		return "website", ""
	}
	return "direct", ""
}

// sourcePhrases = kalimat pembuka link wa.me per halaman website (frontend
// lib/brand.ts & pemanggilnya). Dicek berurutan: yang lebih spesifik di atas.
var sourcePhrases = []struct{ phrase, ref string }{
	{"butuh bantuan menyiapkan", "email-pengingat"},
	{"baru daftar dan butuh bantuan", "email-sambutan"},
	{"lifetime deal untuk bisnis saya", "dashboard-billing"},
	{"daftar harga", "pricing"},
	{"sebelum pilih paket", "pricing"},
	{"lifetime deal", "home"},
	{"baru hitung hpp", "kalkulator-hpp"},
	{"jadwalkan demo dashboard", "demo"},
	{"jadwalkan demo kasir", "demo"},
	{"jadwalkan demo untuk bisnis saya", "home"},
	{"soal produk", "footer"},
	{"aplikasi booking & kasir", "tombol-wa"},
	{"saya tertarik dengan", "use-case"},
}

// renderBotText mengganti placeholder {nama}.
func renderBotText(text, name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		name = "kak"
		text = strings.ReplaceAll(text, "kak {nama}", "{nama}")
	}
	return strings.TrimSpace(strings.ReplaceAll(text, "{nama}", name))
}

// sendAuto mengirim teks bot & menandainya auto_reply.
func (s *Service) sendAuto(ctx context.Context, c *Contact, kind, text string) {
	text = renderBotText(text, c.ProfileName)
	if text == "" {
		return
	}
	if _, err := s.sendTextTagged(ctx, c.ID, text, kind); err != nil {
		log.Printf("[whatsapp] gagal kirim balasan otomatis %s ke %s: %v", kind, c.WAPhone, err)
	}
}

// autoReply menjalankan sapaan untuk satu pesan masuk BARU: kontak baru, atau
// kontak lama yang pesan masuk sebelumnya sudah >= ReturningAfterDays hari.
func (s *Service) autoReply(ctx context.Context, c *Contact, m *Message, isNew bool, source, detail string) {
	if matched, _ := matchOptKeyword(m.Body); matched {
		return // BERHENTI/MULAI: jangan dibalas bot
	}
	if m.MsgType == "call_permission_reply" {
		return // jawaban izin telepon: bukan sapaan baru
	}
	if !isNew && s.onGreetAns != nil && strings.TrimSpace(m.Body) != "" {
		if ok, err := s.repo.IsFirstAfterGreeting(ctx, c.ID, m.WAMessageID); err == nil && ok {
			s.onGreetAns(ctx, c.ID, m.Body)
		}
	}
	b, _ := s.botSettings(ctx)
	if !b.GreetingEnabled {
		return
	}
	if !isNew {
		if b.callPermissionMode() == "after_reply" {
			if ok, err := s.repo.IsFirstReplyToGreeting(ctx, c.ID, m.WAMessageID); err == nil && ok {
				s.sendCallPermission(ctx, c, b)
				return
			}
		}
		if b.ReturningAfterDays <= 0 {
			return
		}
		prev, err := s.repo.PrevInboundAt(ctx, c.ID, m.WAMessageID)
		if err != nil || prev == nil || time.Since(*prev) < time.Duration(b.ReturningAfterDays)*24*time.Hour {
			return
		}
	}
	s.sendAuto(ctx, c, "greeting", b.greetingFor(source, detail))
	if b.callPermissionMode() == "greeting" {
		s.sendCallPermission(ctx, c, b)
	}
}

func (s *Service) sendCallPermission(ctx context.Context, c *Contact, b BotSettings) {
	// Tombol "Telepon Bookinaja" (bahasa Indonesia, tanpa kartu izin WhatsApp).
	if _, err := s.SendCallButton(ctx, c.ID, b.CallPermissionText, "callbtn"); err != nil {
		log.Printf("[whatsapp] gagal kirim tombol telepon ke %s: %v", c.WAPhone, err)
	}
}

// IsFirstAfterGreeting: pesan ini pesan masuk pertama setelah sapaan bot
// (≤24 jam lalu).
func (r *Repository) IsFirstAfterGreeting(ctx context.Context, contactID uuid.UUID, curWAID string) (bool, error) {
	var ok bool
	err := r.db.GetContext(ctx, &ok, `
		WITH g AS (
			SELECT max(created_at) AS at FROM whatsapp_messages
			WHERE contact_id=$1 AND direction='out' AND auto_reply='greeting' AND msg_type='text'
				AND created_at > now() - interval '24 hours')
		SELECT g.at IS NOT NULL
			AND NOT EXISTS (SELECT 1 FROM whatsapp_messages m WHERE m.contact_id=$1 AND m.direction='in'
				AND m.wa_message_id <> $2 AND m.created_at > g.at)
		FROM g`, contactID, curWAID)
	return ok, err
}

// IsFirstReplyToGreeting: pesan ini balasan pertama lead setelah sapaan bot
// (≤24 jam lalu) dan belum dikirimi tombol telepon / kartu izin dalam 7 hari.
func (r *Repository) IsFirstReplyToGreeting(ctx context.Context, contactID uuid.UUID, curWAID string) (bool, error) {
	var ok bool
	err := r.db.GetContext(ctx, &ok, `
		WITH g AS (
			SELECT max(created_at) AS at FROM whatsapp_messages
			WHERE contact_id=$1 AND direction='out' AND auto_reply='greeting' AND msg_type='text'
				AND created_at > now() - interval '24 hours')
		SELECT g.at IS NOT NULL
			AND NOT EXISTS (SELECT 1 FROM whatsapp_messages m WHERE m.contact_id=$1 AND m.direction='in'
				AND m.wa_message_id <> $2 AND m.created_at > g.at)
			AND NOT EXISTS (SELECT 1 FROM whatsapp_messages m WHERE m.contact_id=$1 AND m.msg_type IN ('call_permission','call_button')
				AND m.created_at > now() - interval '7 days')
		FROM g`, contactID, curWAID)
	return ok, err
}

// Package opsnotify mengirim notifikasi operasional (registrasi baru, tenant
// baru, chat WABA masuk) ke grup WhatsApp tim Bookinaja lewat Fonnte.
// Setelan (ID grup + saklar per event) disimpan di platform_feature_settings
// key 'ops_group_notify' dan diatur dari panel platform admin.
//
// Semua pengiriman best-effort & asinkron: tak pernah memperlambat atau
// menggagalkan request pemicunya.
package opsnotify

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/helwiza/backend/internal/platform/fonnte"
	"github.com/jmoiron/sqlx"
)

const settingKey = "ops_group_notify"

// Jenis event.
const (
	EventRegister     = "register"      // akun owner baru daftar
	EventTenant       = "tenant"        // tenant/workspace baru dibuat
	EventWABAInbound  = "waba_inbound"  // chat masuk ke WABA platform
	EventServer       = "server_alert"  // ambang pemantauan VPS terlewati (servermon)
	EventReferral     = "referral"      // referral berhasil (yang diajak bayar langganan pertama)
	EventBookinajaPay = "bookinaja_pay" // verifikasi tujuan cair & pengingat pencairan harian
)

// Settings - disimpan sebagai JSON.
type Settings struct {
	Enabled bool            `json:"enabled"`
	GroupID string          `json:"group_id"`
	Events  map[string]bool `json:"events"`
	// Jeda minimal (menit) notif chat WABA per kontak, agar grup tak banjir.
	WABACooldownMinutes int `json:"waba_cooldown_minutes"`
}

func defaults() Settings {
	return Settings{
		Events:              map[string]bool{EventRegister: true, EventTenant: true, EventWABAInbound: true, EventServer: true, EventReferral: true, EventBookinajaPay: true},
		WABACooldownMinutes: 30,
	}
}

func (s *Settings) normalize() {
	s.GroupID = strings.TrimSpace(s.GroupID)
	d := defaults()
	if s.Events == nil {
		s.Events = d.Events
	}
	for k, v := range d.Events {
		if _, ok := s.Events[k]; !ok {
			s.Events[k] = v
		}
	}
	if s.WABACooldownMinutes < 0 {
		s.WABACooldownMinutes = 0
	}
	if s.WABACooldownMinutes > 1440 {
		s.WABACooldownMinutes = 1440
	}
}

var (
	mu       sync.Mutex
	db       *sqlx.DB
	cached   *Settings
	cachedAt time.Time
	lastWABA = map[string]time.Time{}
	sender   = fonnte.SendMessage
)

// Init memasang koneksi DB. Dipanggil sekali di main.
func Init(d *sqlx.DB) {
	mu.Lock()
	db = d
	mu.Unlock()
}

// Load membaca setelan dari DB (tanpa cache).
func Load(ctx context.Context) (Settings, error) {
	s := defaults()
	mu.Lock()
	d := db
	mu.Unlock()
	if d == nil {
		return s, errors.New("opsnotify belum diinisialisasi")
	}
	var raw json.RawMessage
	err := d.GetContext(ctx, &raw, `SELECT value_json FROM platform_feature_settings WHERE key = $1 LIMIT 1`, settingKey)
	if errors.Is(err, sql.ErrNoRows) {
		return s, nil
	}
	if err != nil {
		return s, err
	}
	_ = json.Unmarshal(raw, &s)
	s.normalize()
	return s, nil
}

// Save menyimpan setelan & menyegarkan cache.
func Save(ctx context.Context, s Settings) (Settings, error) {
	s.normalize()
	mu.Lock()
	d := db
	mu.Unlock()
	if d == nil {
		return s, errors.New("opsnotify belum diinisialisasi")
	}
	b, _ := json.Marshal(s)
	if _, err := d.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ($1, $2::jsonb, NOW())
		ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
		settingKey, string(b)); err != nil {
		return s, err
	}
	mu.Lock()
	cp := s
	cached, cachedAt = &cp, time.Now()
	mu.Unlock()
	return s, nil
}

func current() (Settings, bool) {
	mu.Lock()
	if cached != nil && time.Since(cachedAt) < time.Minute {
		s := *cached
		mu.Unlock()
		return s, true
	}
	mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	s, err := Load(ctx)
	if err != nil {
		log.Printf("[opsnotify] gagal memuat setelan: %v", err)
		return s, false
	}
	mu.Lock()
	cp := s
	cached, cachedAt = &cp, time.Now()
	mu.Unlock()
	return s, true
}

// SendTest mengirim pesan tes sinkron ke grup yang diberikan (atau yang
// tersimpan bila kosong). Mengembalikan error Fonnte agar tampil di panel.
func SendTest(ctx context.Context, groupID string) error {
	groupID = strings.TrimSpace(groupID)
	if groupID == "" {
		s, err := Load(ctx)
		if err != nil {
			return err
		}
		groupID = s.GroupID
	}
	if groupID == "" {
		return errors.New("ID grup belum diisi")
	}
	_, err := sender(groupID, "✅ *Tes notifikasi Bookinaja*\nGrup ini akan menerima notif registrasi, tenant baru & chat WABA.\n"+stamp())
	return err
}

// Notify mengirim pesan untuk event tertentu (asinkron, best-effort).
func Notify(event, message string) {
	go func() {
		defer func() {
			if r := recover(); r != nil {
				log.Printf("[opsnotify] panic: %v", r)
			}
		}()
		s, ok := current()
		if !ok || !s.Enabled || s.GroupID == "" || !s.Events[event] {
			return
		}
		if _, err := sender(s.GroupID, message+"\n"+stamp()); err != nil {
			log.Printf("[opsnotify] kirim %s gagal: %v", event, err)
		}
	}()
}

// NotifyMany mengirim beberapa pesan berurutan (jeda 1,5 dtk) - utk data
// yang harus terbaca runtut, mis. ringkasan lalu data transfer per tenant.
func NotifyMany(event string, messages []string) {
	go func() {
		defer func() {
			if r := recover(); r != nil {
				log.Printf("[opsnotify] panic: %v", r)
			}
		}()
		s, ok := current()
		if !ok || !s.Enabled || s.GroupID == "" || !s.Events[event] {
			return
		}
		for i, m := range messages {
			if i > 0 {
				time.Sleep(1500 * time.Millisecond)
			}
			if _, err := sender(s.GroupID, m); err != nil {
				log.Printf("[opsnotify] kirim %s gagal: %v", event, err)
			}
		}
	}()
}

// Isi notif WABA sengaja tanpa nama, nomor, atau isi chat: data itu berasal
// dari WhatsApp Business Platform (Meta) dan tidak boleh diteruskan ke Fonnte.
const (
	wabaChatMessage = "💬 *Ada chat WhatsApp baru*\n\nBuka admin panel → WA Inbox untuk melihat dan membalas."
	wabaCallMessage = "📞 *Ada panggilan WhatsApp masuk*\n\nBuka admin panel → WA Inbox untuk melihat dan menelepon balik."
)

// NotifyWABAInbound - notif chat WABA masuk, dibatasi per kontak sesuai cooldown.
// contactKey hanya dipakai untuk membatasi frekuensi, tidak ikut dikirim.
func NotifyWABAInbound(contactKey string) { notifyWABA(contactKey, wabaChatMessage) }

// NotifyWABACall - notif panggilan WABA masuk; cooldown-nya sama dengan chat.
func NotifyWABACall(contactKey string) { notifyWABA(contactKey, wabaCallMessage) }

func notifyWABA(contactKey, message string) {
	s, ok := current()
	if !ok || !s.Enabled || s.GroupID == "" || !s.Events[EventWABAInbound] {
		return
	}
	cool := time.Duration(s.WABACooldownMinutes) * time.Minute
	mu.Lock()
	now := time.Now()
	if t, seen := lastWABA[contactKey]; seen && now.Sub(t) < cool {
		mu.Unlock()
		return
	}
	lastWABA[contactKey] = now
	if len(lastWABA) > 5000 { // buang entri kedaluwarsa
		for k, t := range lastWABA {
			if now.Sub(t) >= cool {
				delete(lastWABA, k)
			}
		}
	}
	mu.Unlock()

	Notify(EventWABAInbound, message)
}

func stamp() string {
	loc, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		loc = time.FixedZone("WIB", 7*3600)
	}
	return "_" + time.Now().In(loc).Format("02 Jan 2006 15:04") + " WIB_"
}

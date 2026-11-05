// Package platformmidtrans menyimpan kredensial Midtrans AKUN PLATFORM
// (dipakai menagih langganan tenant→Bookinaja) di platform_feature_settings
// key 'platform_midtrans', diatur dari admin panel: key Sandbox & Production
// terpisah + mode aktif. Server key disimpan terenkripsi (PAYMENT_SECRET_KEY)
// dan tak pernah dikembalikan utuh ke klien.
//
// Fallback: bila belum ada key untuk mode aktif di DB, pakai env lama
// MIDTRANS_SERVER_KEY / MIDTRANS_IS_PRODUCTION (kompatibel deploy lama).
package platformmidtrans

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/helwiza/backend/internal/paymentgateway"
	"github.com/jmoiron/sqlx"
)

const settingKey = "platform_midtrans"

const (
	ModeSandbox    = "sandbox"
	ModeProduction = "production"
)

type envKeys struct {
	ServerKeyEnc string `json:"server_key_enc,omitempty"` // base64(nonce||ct)
	ClientKey    string `json:"client_key,omitempty"`
}

type stored struct {
	Mode       string  `json:"mode"`
	Sandbox    envKeys `json:"sandbox"`
	Production envKeys `json:"production"`
}

// Creds: kredensial efektif untuk dipakai menagih.
type Creds struct {
	ServerKey   string
	ClientKey   string
	Environment string // sandbox | production
	Source      string // db | env
}

// EnvView: ringkasan aman (tanpa secret) untuk admin panel.
type EnvView struct {
	Configured      bool   `json:"configured"`
	ServerKeyMasked string `json:"server_key_masked"`
	ClientKey       string `json:"client_key"`
}

type View struct {
	Mode           string  `json:"mode"`
	Sandbox        EnvView `json:"sandbox"`
	Production     EnvView `json:"production"`
	ActiveSource   string  `json:"active_source"` // db | env | none
	EnvFallbackSet bool    `json:"env_fallback_set"`
	EncryptionOK   bool    `json:"encryption_ready"`
}

var (
	cacheMu  sync.Mutex
	cacheVal *stored
	cacheAt  time.Time
)

const cacheTTL = 15 * time.Second

// Invalidate membuang cache (setelah admin menyimpan).
func Invalidate() {
	cacheMu.Lock()
	cacheVal = nil
	cacheMu.Unlock()
}

func load(ctx context.Context, db *sqlx.DB) stored {
	cacheMu.Lock()
	defer cacheMu.Unlock()
	if cacheVal != nil && time.Since(cacheAt) < cacheTTL {
		return *cacheVal
	}
	out := stored{Mode: envMode()}
	if db != nil {
		var raw json.RawMessage
		err := db.GetContext(ctx, &raw, `SELECT value_json FROM platform_feature_settings WHERE key = $1 LIMIT 1`, settingKey)
		if err == nil && len(raw) > 0 {
			_ = json.Unmarshal(raw, &out)
		}
	}
	if out.Mode != ModeProduction {
		out.Mode = ModeSandbox
	}
	cacheVal, cacheAt = &out, time.Now()
	return out
}

func envMode() string {
	if strings.EqualFold(strings.TrimSpace(os.Getenv("MIDTRANS_IS_PRODUCTION")), "true") {
		return ModeProduction
	}
	return ModeSandbox
}

func (k envKeys) serverKey() string {
	if k.ServerKeyEnc == "" {
		return ""
	}
	enc, err := base64.StdEncoding.DecodeString(k.ServerKeyEnc)
	if err != nil {
		return ""
	}
	plain, err := paymentgateway.DecryptSecret(enc)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(plain)
}

func (s stored) keysFor(mode string) envKeys {
	if mode == ModeProduction {
		return s.Production
	}
	return s.Sandbox
}

// Resolve: kredensial untuk mode aktif (DB), fallback env.
func Resolve(ctx context.Context, db *sqlx.DB) Creds {
	s := load(ctx, db)
	k := s.keysFor(s.Mode)
	if sk := k.serverKey(); sk != "" {
		return Creds{ServerKey: sk, ClientKey: k.ClientKey, Environment: s.Mode, Source: "db"}
	}
	return Creds{
		ServerKey:   strings.TrimSpace(os.Getenv("MIDTRANS_SERVER_KEY")),
		ClientKey:   strings.TrimSpace(os.Getenv("MIDTRANS_CLIENT_KEY")),
		Environment: envMode(),
		Source:      "env",
	}
}

// Configured: ada server key yang bisa dipakai untuk mode aktif.
func Configured(ctx context.Context, db *sqlx.DB) bool {
	return Resolve(ctx, db).ServerKey != ""
}

// VerificationKeys: semua server key platform yang dikenal (sandbox, prod,
// env) — webhook langganan diverifikasi dengan salah satunya, supaya order
// yang dibuat sebelum ganti mode tetap bisa lunas.
func VerificationKeys(ctx context.Context, db *sqlx.DB) []string {
	s := load(ctx, db)
	seen := map[string]bool{}
	var out []string
	for _, k := range []string{
		s.keysFor(s.Mode).serverKey(),
		s.Sandbox.serverKey(),
		s.Production.serverKey(),
		strings.TrimSpace(os.Getenv("MIDTRANS_SERVER_KEY")),
	} {
		if k != "" && !seen[k] {
			seen[k] = true
			out = append(out, k)
		}
	}
	return out
}

func mask(k string) string {
	if k == "" {
		return ""
	}
	if len(k) <= 12 {
		return "••••"
	}
	return k[:11] + "••••" + k[len(k)-4:]
}

// GetView: ringkasan untuk admin panel.
func GetView(ctx context.Context, db *sqlx.DB) View {
	Invalidate()
	s := load(ctx, db)
	sb, pr := s.Sandbox.serverKey(), s.Production.serverKey()
	active := "none"
	if s.keysFor(s.Mode).serverKey() != "" {
		active = "db"
	} else if strings.TrimSpace(os.Getenv("MIDTRANS_SERVER_KEY")) != "" {
		active = "env"
	}
	return View{
		Mode:           s.Mode,
		Sandbox:        EnvView{Configured: sb != "", ServerKeyMasked: mask(sb), ClientKey: s.Sandbox.ClientKey},
		Production:     EnvView{Configured: pr != "", ServerKeyMasked: mask(pr), ClientKey: s.Production.ClientKey},
		ActiveSource:   active,
		EnvFallbackSet: strings.TrimSpace(os.Getenv("MIDTRANS_SERVER_KEY")) != "",
		EncryptionOK:   paymentgateway.MasterKeyReady(),
	}
}

// KeyInput: nil = biarkan; string kosong pada ServerKey = biarkan (tak
// menghapus); Clear = hapus key environment itu.
type KeyInput struct {
	ServerKey *string `json:"server_key"`
	ClientKey *string `json:"client_key"`
	Clear     bool    `json:"clear"`
}

type UpdateInput struct {
	Mode       *string   `json:"mode"`
	Sandbox    *KeyInput `json:"sandbox"`
	Production *KeyInput `json:"production"`
}

var (
	ErrNoEncryption    = errors.New("PAYMENT_SECRET_KEY belum diset di server — key tak bisa disimpan aman")
	ErrModeNotReady    = errors.New("key untuk mode itu belum diisi")
	ErrInvalidMode     = errors.New("mode harus sandbox atau production")
	ErrInvalidKeyShape = errors.New("format key tidak dikenali (server key diawali 'Mid-server-' / 'SB-Mid-server-')")
)

func applyKey(dst *envKeys, in *KeyInput) error {
	if in == nil {
		return nil
	}
	if in.Clear {
		*dst = envKeys{}
		return nil
	}
	if in.ServerKey != nil {
		sk := strings.TrimSpace(*in.ServerKey)
		if sk != "" {
			if !strings.Contains(sk, "Mid-server-") {
				return ErrInvalidKeyShape
			}
			if !paymentgateway.MasterKeyReady() {
				return ErrNoEncryption
			}
			enc, err := paymentgateway.EncryptSecret(sk)
			if err != nil {
				return err
			}
			dst.ServerKeyEnc = base64.StdEncoding.EncodeToString(enc)
		}
	}
	if in.ClientKey != nil {
		dst.ClientKey = strings.TrimSpace(*in.ClientKey)
	}
	return nil
}

// Update menyimpan perubahan (upsert) dan memvalidasi mode siap pakai.
func Update(ctx context.Context, db *sqlx.DB, in UpdateInput) (View, error) {
	Invalidate()
	s := load(ctx, db)
	if err := applyKey(&s.Sandbox, in.Sandbox); err != nil {
		return View{}, err
	}
	if err := applyKey(&s.Production, in.Production); err != nil {
		return View{}, err
	}
	if in.Mode != nil {
		m := strings.ToLower(strings.TrimSpace(*in.Mode))
		if m != ModeSandbox && m != ModeProduction {
			return View{}, ErrInvalidMode
		}
		if s.keysFor(m).serverKey() == "" {
			return View{}, ErrModeNotReady
		}
		s.Mode = m
	}
	payload, err := json.Marshal(s)
	if err != nil {
		return View{}, err
	}
	if _, err := db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ($1, $2, NOW())
		ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
		settingKey, payload); err != nil {
		return View{}, err
	}
	Invalidate()
	return GetView(ctx, db), nil
}

// ServerKeyFor: server key tersimpan untuk environment tertentu (untuk tes).
func ServerKeyFor(ctx context.Context, db *sqlx.DB, mode string) string {
	return load(ctx, db).keysFor(mode).serverKey()
}

// AllCreds = semua pasangan key+environment platform yg terkonfigurasi
// (sandbox & production dari admin panel, lalu fallback env). Dipakai
// rekonsiliasi/refund yg harus mencoba akun tempat transaksi dibuat.
func AllCreds(ctx context.Context, db *sqlx.DB) []Creds {
	s := load(ctx, db)
	seen := map[string]bool{}
	var out []Creds
	add := func(key, env string) {
		key = strings.TrimSpace(key)
		if key == "" || seen[key] {
			return
		}
		seen[key] = true
		out = append(out, Creds{ServerKey: key, Environment: env})
	}
	cur := Resolve(ctx, db)
	add(cur.ServerKey, cur.Environment)
	add(s.Sandbox.serverKey(), "sandbox")
	add(s.Production.serverKey(), "production")
	return out
}

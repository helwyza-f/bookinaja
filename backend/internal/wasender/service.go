// Package wasender: nomor WhatsApp pengirim per tenant. Notifikasi booking ke
// pelanggan dikirim dari nomor tenant bila terhubung (Fonnte device per tenant,
// dibuat di akun Fonnte platform → tenant cukup scan QR). Tidak terhubung /
// gagal → fallback nomor platform (lihat fonnte.SendForTenant).
package wasender

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/paymentgateway"
	"github.com/helwiza/backend/internal/platform/fonnte"
	"github.com/jmoiron/sqlx"
)

type Sender struct {
	TenantID      uuid.UUID  `db:"tenant_id" json:"-"`
	Provider      string     `db:"provider" json:"provider"`
	DeviceNumber  string     `db:"device_number" json:"device_number"`
	TokenEnc      []byte     `db:"token_enc" json:"-"`
	Status        string     `db:"status" json:"status"`
	Enabled       bool       `db:"enabled" json:"enabled"`
	LastError     string     `db:"last_error" json:"last_error"`
	ConnectedAt   *time.Time `db:"connected_at" json:"connected_at"`
	LastCheckedAt *time.Time `db:"last_checked_at" json:"last_checked_at"`
	WABAAccountID *uuid.UUID `db:"waba_account_id" json:"-"`
	TemplateStat  string     `db:"template_status" json:"template_status"`
	Coexist       bool       `db:"coexist" json:"coexist"`
}

type cached struct {
	token string
	at    time.Time
}

type Service struct {
	db    *sqlx.DB
	mu    sync.Mutex
	cache map[string]cached
}

func NewService(db *sqlx.DB) *Service {
	s := &Service{db: db, cache: map[string]cached{}}
	fonnte.TenantTokenResolver = s.resolve
	fonnte.TenantSendFailed = s.onSendFailed
	fonnte.TenantPreSend = s.sendViaWABA
	return s
}

var ErrNotFound = errors.New("nomor pengirim belum diatur")

func (s *Service) Get(ctx context.Context, tid uuid.UUID) (*Sender, error) {
	var x Sender
	err := s.db.GetContext(ctx, &x, `SELECT tenant_id, provider, device_number, token_enc, status, enabled, last_error, connected_at, last_checked_at, waba_account_id, template_status, coexist FROM tenant_wa_sender WHERE tenant_id=$1`, tid)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &x, err
}

func (x *Sender) token() string {
	if len(x.TokenEnc) == 0 {
		return ""
	}
	t, err := paymentgateway.DecryptSecret(x.TokenEnc)
	if err != nil {
		return ""
	}
	return t
}

func (s *Service) invalidate(tid uuid.UUID) {
	s.mu.Lock()
	delete(s.cache, tid.String())
	s.mu.Unlock()
}

// resolve: token device tenant yg aktif ("" = nomor platform). Cache 60 dtk.
func (s *Service) resolve(ctx context.Context, tenantID string) string {
	s.mu.Lock()
	if c, ok := s.cache[tenantID]; ok && time.Since(c.at) < time.Minute {
		s.mu.Unlock()
		return c.token
	}
	s.mu.Unlock()
	tok := ""
	if tid, err := uuid.Parse(tenantID); err == nil {
		if x, err := s.Get(ctx, tid); err == nil && x.Provider == "fonnte" && x.Enabled && x.Status == "connected" {
			tok = x.token()
		}
	}
	s.mu.Lock()
	s.cache[tenantID] = cached{token: tok, at: time.Now()}
	s.mu.Unlock()
	return tok
}

// onSendFailed: cek status device; bila terputus tandai agar berhenti dicoba.
func (s *Service) onSendFailed(tenantID string, sendErr error) {
	tid, err := uuid.Parse(tenantID)
	if err != nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		_, _ = s.Refresh(ctx, tid)
		if sendErr != nil {
			_, _ = s.db.ExecContext(ctx, `UPDATE tenant_wa_sender SET last_error=$2, updated_at=NOW() WHERE tenant_id=$1`, tid, truncate(sendErr.Error(), 300))
		}
	}()
}

func truncate(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

// Refresh: tarik status device dari Fonnte & simpan.
func (s *Service) Refresh(ctx context.Context, tid uuid.UUID) (*fonnte.DeviceInfo, error) {
	x, err := s.Get(ctx, tid)
	if err != nil {
		return nil, err
	}
	if x.Provider == "waba" {
		return nil, s.refreshWABA(ctx, x)
	}
	tok := x.token()
	if tok == "" {
		return nil, errors.New("token device kosong")
	}
	info, err := fonnte.Device(tok)
	if err != nil {
		return nil, err
	}
	status := "disconnected"
	if info.Connected {
		status = "connected"
	} else if x.Status == "pending" {
		status = "pending"
	}
	_, err = s.db.ExecContext(ctx, `UPDATE tenant_wa_sender SET status=$2, last_checked_at=NOW(), updated_at=NOW(),
		connected_at = CASE WHEN $2='connected' AND (status<>'connected' OR connected_at IS NULL) THEN NOW() ELSE connected_at END,
		last_error = CASE WHEN $2='connected' THEN '' ELSE last_error END
		WHERE tenant_id=$1`, tid, status)
	s.invalidate(tid)
	return info, err
}

// Connect: siapkan device utk nomor ini (buat di akun platform bila perlu,
// atau pakai token manual) lalu kembalikan QR.
func (s *Service) Connect(ctx context.Context, tid uuid.UUID, number, manualToken string) (qr string, connected bool, err error) {
	number = fonnte.NormalizeNumber(number)
	if len(number) < 9 || len(number) > 15 {
		return "", false, errors.New("nomor WhatsApp tidak valid")
	}
	x, gerr := s.Get(ctx, tid)
	tok := strings.TrimSpace(manualToken)
	if tok == "" && gerr == nil && x.DeviceNumber == number {
		tok = x.token()
	}
	if tok == "" {
		var name string
		_ = s.db.GetContext(ctx, &name, `SELECT name FROM tenants WHERE id=$1`, tid)
		tok, err = fonnte.AddDevice(strings.TrimSpace(name), number)
		if err != nil {
			if strings.Contains(err.Error(), "already exist") {
				return "", false, errors.New("nomor ini sudah terdaftar di sistem pengirim. Hubungi tim Bookinaja untuk menyambungkannya")
			}
			return "", false, err
		}
	}
	enc, err := paymentgateway.EncryptSecret(tok)
	if err != nil {
		return "", false, err
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO tenant_wa_sender (tenant_id, provider, device_number, token_enc, status, enabled, last_error)
		VALUES ($1,'fonnte',$2,$3,'pending',true,'')
		ON CONFLICT (tenant_id) DO UPDATE SET provider='fonnte', device_number=$2, token_enc=$3, status='pending', enabled=true, last_error='', waba_account_id=NULL, template_status='', coexist=false, updated_at=NOW()`,
		tid, number, enc)
	s.invalidate(tid)
	if err != nil {
		return "", false, err
	}
	return s.QR(ctx, tid)
}

func (s *Service) QR(ctx context.Context, tid uuid.UUID) (string, bool, error) {
	x, err := s.Get(ctx, tid)
	if err != nil {
		return "", false, err
	}
	qr, connected, err := fonnte.QR(x.token())
	if err != nil {
		return "", false, err
	}
	if connected {
		_, _ = s.Refresh(ctx, tid)
	}
	return qr, connected, nil
}

func (s *Service) SetEnabled(ctx context.Context, tid uuid.UUID, on bool) error {
	r, err := s.db.ExecContext(ctx, `UPDATE tenant_wa_sender SET enabled=$2, updated_at=NOW() WHERE tenant_id=$1`, tid, on)
	s.invalidate(tid)
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) Test(ctx context.Context, tid uuid.UUID, target string) error {
	x, err := s.Get(ctx, tid)
	if err != nil {
		return err
	}
	if strings.TrimSpace(target) == "" {
		target = x.DeviceNumber
	}
	const testMsg = "✅ Tes dari Bookinaja: nomor ini sudah tersambung. Notifikasi booking pelanggan akan dikirim dari nomor ini."
	if x.Provider == "waba" {
		return s.testWABA(ctx, x, target, testMsg)
	}
	_, err = fonnte.SendMessageWithToken(x.token(), target, testMsg)
	return err
}

// Disconnect: putuskan sesi WA di device (token disimpan agar bisa scan ulang).
func (s *Service) Disconnect(ctx context.Context, tid uuid.UUID) error {
	x, err := s.Get(ctx, tid)
	if err != nil {
		return err
	}
	if tok := x.token(); tok != "" && x.Provider == "fonnte" {
		_ = fonnte.Disconnect(tok)
	}
	_, err = s.db.ExecContext(ctx, `UPDATE tenant_wa_sender SET status='disconnected', updated_at=NOW() WHERE tenant_id=$1`, tid)
	s.invalidate(tid)
	return err
}

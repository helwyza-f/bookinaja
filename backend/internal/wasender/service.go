// Package wasender: nomor WhatsApp pengirim per tenant lewat WhatsApp Business
// resmi (WABA, Embedded Signup - Bookinaja = Tech Provider). Notifikasi booking
// ke pelanggan dikirim dari nomor tenant bila tersambung & template disetujui;
// selain itu fallback ke nomor platform (lihat fonnte.SendForTenant).
package wasender

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/fonnte"
	"github.com/helwiza/backend/internal/platform/whatsapp"
	"github.com/jmoiron/sqlx"
)

type Sender struct {
	TenantID      uuid.UUID  `db:"tenant_id" json:"-"`
	Provider      string     `db:"provider" json:"provider"`
	DeviceNumber  string     `db:"device_number" json:"device_number"`
	Status        string     `db:"status" json:"status"`
	Enabled       bool       `db:"enabled" json:"enabled"`
	LastError     string     `db:"last_error" json:"last_error"`
	ConnectedAt   *time.Time `db:"connected_at" json:"connected_at"`
	LastCheckedAt *time.Time `db:"last_checked_at" json:"last_checked_at"`
	WABAAccountID *uuid.UUID `db:"waba_account_id" json:"-"`
	TemplateStat  string     `db:"template_status" json:"template_status"`
	Coexist       bool       `db:"coexist" json:"coexist"`
}

type Service struct{ db *sqlx.DB }

func NewService(db *sqlx.DB) *Service {
	s := &Service{db: db}
	fonnte.TenantPreSend = s.sendViaWABA
	fonnte.TenantAutoMuted = s.autoMuted
	fonnte.TenantHasOwnSender = s.hasOwnSender
	fonnte.TenantIsDemo = s.isDemo
	return s
}

var ErrNotFound = errors.New("nomor pengirim belum diatur")

// Get: hanya baris WABA (sisa uji coba Fonnte diabaikan).
func (s *Service) Get(ctx context.Context, tid uuid.UUID) (*Sender, error) {
	var x Sender
	err := s.db.GetContext(ctx, &x, `SELECT tenant_id, provider, device_number, status, enabled, last_error, connected_at, last_checked_at, waba_account_id, template_status, coexist
		FROM tenant_wa_sender WHERE tenant_id=$1 AND provider='waba'`, tid)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &x, err
}

func truncate(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

// Refresh: perbarui status template WABA.
func (s *Service) Refresh(ctx context.Context, tid uuid.UUID) error {
	x, err := s.Get(ctx, tid)
	if err != nil {
		return err
	}
	return s.refreshWABA(ctx, x)
}

func (s *Service) SetEnabled(ctx context.Context, tid uuid.UUID, on bool) error {
	r, err := s.db.ExecContext(ctx, `UPDATE tenant_wa_sender SET enabled=$2, updated_at=NOW() WHERE tenant_id=$1 AND provider='waba'`, tid, on)
	s.invalidateWABA(tid)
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
	target = fonnte.NormalizeNumber(target)
	if target == "" { // aplikasi versi lama belum mengirim nomor tujuan
		return errors.New("isi nomor tujuan lewat dashboard web, atau perbarui aplikasi")
	}
	if len(target) < 10 || len(target) > 15 {
		return errors.New("isi nomor WhatsApp tujuan yang benar, contoh 08123456789")
	}
	if target == x.DeviceNumber { // Meta tak bisa mengirim ke nomor pengirim sendiri
		return errors.New("nomor tujuan harus berbeda dari nomor pengirim")
	}
	return s.testWABA(ctx, x, target, "✅ Tes dari Bookinaja: nomor ini sudah tersambung. Notifikasi booking pelanggan akan dikirim dari nomor ini.")
}

// unsubscribeApp: bisa diganti di test.
var unsubscribeApp = whatsapp.UnsubscribeApp

// Disconnect: berhenti memakai WABA tenant - lepas webhook di Meta dan hapus
// token yang tersimpan (akun & nomor di Meta tidak dihapus). Baris akun disimpan
// tanpa token supaya catatan pelanggan yang BERHENTI menerima promosi tetap ada.
func (s *Service) Disconnect(ctx context.Context, tid uuid.UUID) error {
	s.releaseWebhook(ctx, tid)
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM tenant_wa_sender WHERE tenant_id=$1`, tid); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE whatsapp_accounts SET access_token_enc=NULL, status='disabled', updated_at=NOW()
		WHERE owner_type='tenant' AND owner_id=$1`, tid); err != nil {
		return err
	}
	err = tx.Commit()
	tplDrop(tid)
	s.invalidateWABA(tid)
	return err
}

// releaseWebhook: best-effort - izin mungkin sudah dicabut tenant di Meta, dan
// itu tak boleh menahan penghapusan token. Dilewati bila WABA yang sama masih
// dipakai nomor lain yang tersambung.
func (s *Service) releaseWebhook(ctx context.Context, tid uuid.UUID) {
	x, err := s.Get(ctx, tid)
	if err != nil {
		return
	}
	wabaID, _, tok, err := s.accountToken(ctx, x)
	if err != nil || tok == "" {
		return
	}
	var shared bool
	if err := s.db.GetContext(ctx, &shared, `SELECT EXISTS (SELECT 1 FROM whatsapp_accounts
		WHERE waba_id=$1 AND id<>$2 AND status='active')`, wabaID, *x.WABAAccountID); err != nil || shared {
		return
	}
	mctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := unsubscribeApp(mctx, wabaID, tok); err != nil {
		log.Printf("[wasender] lepas webhook tenant=%s gagal: %v", tid, err)
	}
}

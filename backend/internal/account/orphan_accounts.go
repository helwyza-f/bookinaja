package account

import (
	"context"
	"log"
	"strings"
	"time"

	"github.com/google/uuid"
)

// Akun tanpa bisnis: daftar email/Google/Apple membuat akun lebih dulu, bisnis
// menyusul di layar "Buat bisnis". Yang berhenti di situ dibersihkan di sini.

const (
	orphanAccountTTL          = 7 * 24 * time.Hour
	verificationSendCooldown  = 60 * time.Second
	orphanCleanupInterval     = 6 * time.Hour
	verificationCooldownRedis = "account:verify_email:cooldown:"
)

// CountAccountMemberships = jumlah bisnis (milik sendiri maupun sbg staff).
func (r *Repository) CountAccountMemberships(ctx context.Context, accountID uuid.UUID) (int, error) {
	var n int
	err := r.db.GetContext(ctx, &n, `SELECT COUNT(*) FROM workspace_memberships WHERE account_id = $1`, accountID)
	return n, err
}

func (r *Repository) touchAccount(ctx context.Context, accountID uuid.UUID) (time.Time, error) {
	var updatedAt time.Time
	err := r.db.GetContext(ctx, &updatedAt, `
		UPDATE accounts SET updated_at = NOW() WHERE id = $1
		RETURNING updated_at`, accountID)
	return updatedAt, err
}

// issueAccountLogin records activity before returning a usable session. If cleanup
// deleted the account concurrently, the UPDATE returns no row and login fails.
func (s *Service) issueAccountLogin(ctx context.Context, account *Account) (string, error) {
	token, err := s.authSvc.GenerateAccountToken(account.ID)
	if err != nil {
		return "", err
	}
	updatedAt, err := s.repo.touchAccount(ctx, account.ID)
	if err != nil {
		return "", err
	}
	account.UpdatedAt = updatedAt
	return token, nil
}

// DeleteOrphanAccounts menghapus akun yg tak punya keanggotaan bisnis apa pun
// (termasuk staff) dan tak berubah sejak `olderThan`. FK ke accounts CASCADE.
func (r *Repository) DeleteOrphanAccounts(ctx context.Context, olderThan time.Time) ([]string, error) {
	var emails []string
	err := r.db.SelectContext(ctx, &emails, `
		DELETE FROM accounts a
		WHERE a.created_at < $1
		  AND a.updated_at < $1
		  AND NOT EXISTS (SELECT 1 FROM workspace_memberships wm WHERE wm.account_id = a.id)
		RETURNING a.email`, olderThan)
	return emails, err
}

// allowVerificationSend: jeda kirim ulang link verifikasi per email. Tanpa
// Redis = diizinkan (best-effort, sama spt cache lain di service ini).
func (s *Service) allowVerificationSend(ctx context.Context, email string) bool {
	if s.redis == nil {
		return true
	}
	ok, err := s.redis.SetNX(ctx, verificationCooldownRedis+strings.ToLower(email), "1", verificationSendCooldown).Result()
	if err != nil {
		return true
	}
	return ok
}

// StartOrphanAccountCleanup menghapus akun tanpa bisnis yg tak aktif > 7 hari,
// dicek tiap 6 jam.
func (s *Service) StartOrphanAccountCleanup(ctx context.Context) {
	go func() {
		t := time.NewTicker(orphanCleanupInterval)
		defer t.Stop()
		s.runOrphanAccountCleanup(ctx)
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				s.runOrphanAccountCleanup(ctx)
			}
		}
	}()
}

func (s *Service) runOrphanAccountCleanup(ctx context.Context) {
	emails, err := s.repo.DeleteOrphanAccounts(ctx, time.Now().Add(-orphanAccountTTL))
	if err != nil {
		log.Printf("[account] cleanup akun tanpa bisnis gagal: %v", err)
		return
	}
	if len(emails) > 0 {
		log.Printf("[account] %d akun tanpa bisnis (>7 hari) dihapus", len(emails))
	}
}

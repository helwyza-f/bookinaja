package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// Kesalahan refresh — semua dipetakan ke 401 di handler (klien force-logout).
var (
	ErrRefreshInvalid = errors.New("refresh token tidak valid")
	ErrRefreshExpired = errors.New("refresh token kedaluwarsa")
	// ErrRefreshReused: token yang sudah dirotasi dipakai lagi → indikasi
	// pencurian. Seluruh family dicabut; subjek harus login ulang.
	ErrRefreshReused      = errors.New("refresh token sudah dipakai (family dicabut)")
	ErrSubjectUnsupported = errors.New("tipe subjek refresh tidak didukung")
)

// SubjectType membedakan sumber sesi. 'user' (token tenant web) belum diterbitkan
// refresh-nya, tapi kolomnya sudah disiapkan.
type SubjectType string

const (
	SubjectAccount  SubjectType = "account"
	SubjectCustomer SubjectType = "customer"
	SubjectUser     SubjectType = "user"
)

// RefreshSubject = identitas minimal untuk mencetak ulang access token tanpa
// login. Disimpan per-baris agar rotasi mandiri dari service login.
type RefreshSubject struct {
	Type       SubjectType
	SubjectID  uuid.UUID
	TenantID   uuid.UUID
	TenantSlug string
	Role       string
}

// AccessMinter mencetak access token baru untuk subjek saat refresh. Di-inject
// per tipe supaya paket auth tak bergantung pada service tenant/customer.
type AccessMinter func(ctx context.Context, sub RefreshSubject) (accessToken string, err error)

// DefaultRefreshTTL: masa hidup refresh token (sliding — diperbarui tiap rotasi).
const DefaultRefreshTTL = 60 * 24 * time.Hour // 60 hari

// RefreshService mengelola siklus hidup refresh token: terbit, rotasi (dengan
// deteksi reuse), dan pencabutan.
type RefreshService struct {
	db      *sqlx.DB
	ttl     time.Duration
	minters map[SubjectType]AccessMinter
}

func NewRefreshService(db *sqlx.DB, minters map[SubjectType]AccessMinter) *RefreshService {
	return &RefreshService{db: db, ttl: DefaultRefreshTTL, minters: minters}
}

type refreshRow struct {
	ID         uuid.UUID      `db:"id"`
	SubjectTp  string         `db:"subject_type"`
	SubjectID  uuid.UUID      `db:"subject_id"`
	TenantID   uuid.NullUUID  `db:"tenant_id"`
	TenantSlug string         `db:"tenant_slug"`
	Role       string         `db:"role"`
	FamilyID   uuid.UUID      `db:"family_id"`
	ExpiresAt  time.Time      `db:"expires_at"`
	RevokedAt  sql.NullTime   `db:"revoked_at"`
}

// TenantIDString mengembalikan "" bila tenant kosong (mis. subjek account /
// customer tanpa konteks tenant), jadi pemanggil minter tak perlu impor uuid.
func (s RefreshSubject) TenantIDString() string {
	if s.TenantID == uuid.Nil {
		return ""
	}
	return s.TenantID.String()
}

func (r refreshRow) subject() RefreshSubject {
	return RefreshSubject{
		Type:       SubjectType(r.SubjectTp),
		SubjectID:  r.SubjectID,
		TenantID:   r.TenantID.UUID,
		TenantSlug: r.TenantSlug,
		Role:       r.Role,
	}
}

// Issue menerbitkan refresh token baru (family baru) untuk subjek. Mengembalikan
// token mentah (hanya sekali ini) untuk disimpan klien.
func (s *RefreshService) Issue(ctx context.Context, sub RefreshSubject, ua, ip string) (string, error) {
	raw, hash, err := newToken()
	if err != nil {
		return "", err
	}
	var tenantID *uuid.UUID
	if sub.TenantID != uuid.Nil {
		tenantID = &sub.TenantID
	}
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO refresh_tokens
			(subject_type, subject_id, tenant_id, tenant_slug, role, token_hash, family_id, expires_at, user_agent, ip)
		VALUES ($1,$2,$3,$4,$5,$6,gen_random_uuid(),$7,$8,$9)`,
		string(sub.Type), sub.SubjectID, tenantID, sub.TenantSlug, sub.Role,
		hash, time.Now().Add(s.ttl), trunc(ua, 400), trunc(ip, 64),
	)
	if err != nil {
		return "", err
	}
	return raw, nil
}

// Rotate menukar refresh token lama dengan access token baru + refresh token
// baru dalam family yang sama. Menerapkan deteksi reuse.
func (s *RefreshService) Rotate(ctx context.Context, raw, ua, ip string) (accessToken, newRefresh string, sub RefreshSubject, err error) {
	hash := hashToken(raw)
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return "", "", sub, err
	}
	defer func() { _ = tx.Rollback() }()

	var row refreshRow
	getErr := tx.GetContext(ctx, &row, `
		SELECT id, subject_type, subject_id, tenant_id, tenant_slug, role, family_id, expires_at, revoked_at
		FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`, hash)
	if errors.Is(getErr, sql.ErrNoRows) {
		return "", "", sub, ErrRefreshInvalid
	}
	if getErr != nil {
		return "", "", sub, getErr
	}

	// Reuse: token sudah dicabut/dirotasi tapi dipakai lagi → cabut family.
	if row.RevokedAt.Valid {
		_, _ = tx.ExecContext(ctx, `
			UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'reuse_detected'
			WHERE family_id = $1 AND revoked_at IS NULL`, row.FamilyID)
		if cErr := tx.Commit(); cErr != nil {
			return "", "", sub, cErr
		}
		return "", "", row.subject(), ErrRefreshReused
	}
	if time.Now().After(row.ExpiresAt) {
		return "", "", row.subject(), ErrRefreshExpired
	}

	sub = row.subject()
	minter := s.minters[sub.Type]
	if minter == nil {
		return "", "", sub, ErrSubjectUnsupported
	}
	accessToken, err = minter(ctx, sub)
	if err != nil {
		return "", "", sub, err
	}

	newRaw, newHash, err := newToken()
	if err != nil {
		return "", "", sub, err
	}
	newRefresh = newRaw
	var tenantID *uuid.UUID
	if sub.TenantID != uuid.Nil {
		tenantID = &sub.TenantID
	}
	if _, err = tx.ExecContext(ctx, `
		INSERT INTO refresh_tokens
			(subject_type, subject_id, tenant_id, tenant_slug, role, token_hash, family_id, parent_id, expires_at, user_agent, ip)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
		sub.Type, sub.SubjectID, tenantID, sub.TenantSlug, sub.Role,
		newHash, row.FamilyID, row.ID, time.Now().Add(s.ttl), trunc(ua, 400), trunc(ip, 64),
	); err != nil {
		return "", "", sub, err
	}
	if _, err = tx.ExecContext(ctx, `
		UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'rotated', last_used_at = now()
		WHERE id = $1`, row.ID); err != nil {
		return "", "", sub, err
	}
	if err = tx.Commit(); err != nil {
		return "", "", sub, err
	}
	return accessToken, newRefresh, sub, nil
}

// Revoke mencabut satu refresh token (logout perangkat ini). Tak error bila
// token tak ditemukan — logout harus selalu "berhasil" dari sisi klien.
func (s *RefreshService) Revoke(ctx context.Context, raw, reason string) error {
	if raw == "" {
		return nil
	}
	_, err := s.db.ExecContext(ctx, `
		UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = $2
		WHERE token_hash = $1 AND revoked_at IS NULL`, hashToken(raw), reason)
	return err
}

// RevokeAllForSubject mencabut seluruh sesi aktif satu subjek. Dipakai saat
// ganti password / hapus akun agar sesi lama tak bisa di-refresh lagi.
func (s *RefreshService) RevokeAllForSubject(ctx context.Context, t SubjectType, subjectID uuid.UUID, reason string) error {
	_, err := s.db.ExecContext(ctx, `
		UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = $3
		WHERE subject_type = $1 AND subject_id = $2 AND revoked_at IS NULL`,
		string(t), subjectID, reason)
	return err
}

// --- util ---

func newToken() (raw, hash string, err error) {
	b := make([]byte, 32)
	if _, err = rand.Read(b); err != nil {
		return "", "", err
	}
	raw = base64.RawURLEncoding.EncodeToString(b)
	return raw, hashToken(raw), nil
}

func hashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func trunc(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max]
}

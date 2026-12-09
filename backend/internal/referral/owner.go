package referral

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"
)

// Kode per OWNER: satu akun owner = satu kode, hadiah masuk ke bisnis pilihan
// owner (RewardTenantID). Tenant lama tanpa akun owner (alur /register lama)
// tetap memakai kode per bisnis.

// ErrNotOwnedTenant: bisnis tujuan hadiah bukan milik owner ini.
var ErrNotOwnedTenant = errors.New("bisnis itu bukan milikmu")

type OwnerInfo struct {
	AccountID      uuid.UUID     `db:"account_id"`
	Code           string        `db:"code"`
	RewardTenantID uuid.NullUUID `db:"reward_tenant_id"`
	CodeChanged    bool          `db:"code_changed"`
}

// OwnedTenant - opsi bisnis penerima hadiah.
type OwnedTenant struct {
	ID   uuid.UUID `db:"id" json:"id"`
	Name string    `db:"name" json:"name"`
	Slug string    `db:"slug" json:"slug"`
}

// ownerAccount: akun owner sebuah tenant (false bila tenant lama tanpa membership).
func ownerAccount(ctx context.Context, q sqlx.QueryerContext, tenantID uuid.UUID) (uuid.UUID, bool, error) {
	var id uuid.UUID
	err := sqlx.GetContext(ctx, q, &id, `
		SELECT m.account_id
		FROM workspace_memberships m JOIN workspaces w ON w.id = m.workspace_id
		WHERE w.tenant_id = $1 AND m.role = 'owner'
		ORDER BY m.created_at, m.account_id
		LIMIT 1`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return uuid.Nil, false, nil
	}
	if err != nil {
		return uuid.Nil, false, err
	}
	return id, true, nil
}

// ownedTenants: semua bisnis milik akun owner (urut paling lama dulu).
func ownedTenants(ctx context.Context, q sqlx.QueryerContext, accountID uuid.UUID) ([]OwnedTenant, error) {
	out := []OwnedTenant{}
	err := sqlx.SelectContext(ctx, q, &out, `
		SELECT DISTINCT ON (t.id) t.id, COALESCE(t.name, '') AS name, COALESCE(t.slug, '') AS slug
		FROM workspace_memberships m
		JOIN workspaces w ON w.id = m.workspace_id
		JOIN tenants t ON t.id = w.tenant_id
		WHERE m.account_id = $1 AND m.role = 'owner'
		ORDER BY t.id`, accountID)
	return out, err
}

func tenantIDs(ts []OwnedTenant) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(ts))
	for _, t := range ts {
		ids = append(ids, t.ID)
	}
	return ids
}

func containsTenant(ts []OwnedTenant, id uuid.UUID) bool {
	for _, t := range ts {
		if t.ID == id {
			return true
		}
	}
	return false
}

// scopeTenants: bisnis yang "satu pemilik" dengan tenant (untuk kuota & daftar).
func scopeTenants(ctx context.Context, q sqlx.QueryerContext, tenantID uuid.UUID) ([]uuid.UUID, error) {
	acct, ok, err := ownerAccount(ctx, q, tenantID)
	if err != nil {
		return nil, err
	}
	if !ok {
		return []uuid.UUID{tenantID}, nil
	}
	ts, err := ownedTenants(ctx, q, acct)
	if err != nil {
		return nil, err
	}
	ids := tenantIDs(ts)
	if len(ids) == 0 {
		ids = []uuid.UUID{tenantID}
	}
	return ids, nil
}

func loadOwner(ctx context.Context, q sqlx.QueryerContext, accountID uuid.UUID) (*OwnerInfo, error) {
	var o OwnerInfo
	err := sqlx.GetContext(ctx, q, &o, `SELECT account_id, code, reward_tenant_id, code_changed FROM referral_owners WHERE account_id = $1`, accountID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &o, nil
}

// EnsureOwner memastikan owner tenant punya kode per-owner. Saat pertama dibuat,
// kode diambil dari kode bisnis ini (link lama tak berubah) & bisnis ini jadi
// penerima hadiah bawaan. ok=false → tenant lama tanpa akun owner.
func EnsureOwner(ctx context.Context, db *sqlx.DB, tenantID uuid.UUID) (*OwnerInfo, bool, error) {
	acct, ok, err := ownerAccount(ctx, db, tenantID)
	if err != nil || !ok {
		return nil, ok, err
	}
	o, err := loadOwner(ctx, db, acct)
	if err != nil {
		return nil, true, err
	}
	if o == nil {
		// Sumber kode = bisnis yang kodenya paling "dipakai": pernah diubah owner
		// (sudah dibagikan) > punya ajakan > bisnis yang sedang dibuka.
		source := tenantID
		var picked uuid.NullUUID
		if err := db.GetContext(ctx, &picked, `
			SELECT t.id
			FROM workspace_memberships m
			JOIN workspaces w ON w.id = m.workspace_id
			JOIN tenants t ON t.id = w.tenant_id
			WHERE m.account_id = $1 AND m.role = 'owner'
			ORDER BY EXISTS (SELECT 1 FROM referral_code_aliases a WHERE a.tenant_id = t.id AND a.reason = 'owner_change') DESC,
			         (SELECT COUNT(*) FROM referral_attributions ra WHERE ra.referrer_tenant_id = t.id) DESC,
			         (t.id = $2) DESC
			LIMIT 1`, acct, tenantID); err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, true, err
		}
		if picked.Valid {
			source = picked.UUID
		}
		code, err := EnsureCode(ctx, db, source)
		if err != nil {
			return nil, true, err
		}
		code = strings.ToUpper(code)
		for i := 1; i <= 50; i++ {
			cand := code
			if i > 1 {
				cand = fmt.Sprintf("%s%d", code, i)
			}
			_, err = db.ExecContext(ctx, `
				INSERT INTO referral_owners (account_id, code, reward_tenant_id, code_changed)
				VALUES ($1, $2, $3, EXISTS (SELECT 1 FROM referral_code_aliases WHERE tenant_id = $4 AND reason = 'owner_change'))
				ON CONFLICT (account_id) DO NOTHING`, acct, cand, tenantID, source)
			if isUniqueViolation(err) && strings.Contains(err.Error(), "code") {
				continue
			}
			if err != nil {
				return nil, true, err
			}
			break
		}
		if o, err = loadOwner(ctx, db, acct); err != nil || o == nil {
			if err == nil {
				err = errNoCodeCandidates
			}
			return nil, true, err
		}
	}
	// Penerima hadiah hilang / bukan milik owner lagi → pindah ke bisnis ini.
	owned, err := ownedTenants(ctx, db, acct)
	if err != nil {
		return nil, true, err
	}
	if !o.RewardTenantID.Valid || !containsTenant(owned, o.RewardTenantID.UUID) {
		if _, err := db.ExecContext(ctx, `UPDATE referral_owners SET reward_tenant_id = $2, updated_at = NOW() WHERE account_id = $1`, acct, tenantID); err != nil {
			return nil, true, err
		}
		o.RewardTenantID = uuid.NullUUID{UUID: tenantID, Valid: true}
	}
	return o, true, nil
}

// CodeFor: kode yang dibagikan untuk tenant ini (kode owner, atau kode bisnis
// untuk tenant lama tanpa akun owner).
func CodeFor(ctx context.Context, db *sqlx.DB, tenantID uuid.UUID) (string, error) {
	o, ok, err := EnsureOwner(ctx, db, tenantID)
	if err != nil {
		return "", err
	}
	if ok {
		return o.Code, nil
	}
	return EnsureCode(ctx, db, tenantID)
}

// ownerCodeTaken: kode dipakai owner lain / bisnis milik orang lain.
func ownerCodeTaken(ctx context.Context, q sqlx.QueryerContext, code string, accountID uuid.UUID, owned []uuid.UUID) (bool, error) {
	var taken bool
	err := sqlx.GetContext(ctx, q, &taken, `
		SELECT EXISTS (SELECT 1 FROM referral_owners WHERE code = $1 AND account_id <> $2)
		    OR EXISTS (SELECT 1 FROM tenants WHERE UPPER(TRIM(referral_code)) = $1 AND NOT (id = ANY($3)))
		    OR EXISTS (SELECT 1 FROM referral_code_aliases WHERE code = $1 AND NOT (tenant_id = ANY($3)))`,
		code, accountID, pq.Array(owned))
	return taken, err
}

// ChangeOwnerCode: ganti kode owner SATU kali; kode lama tetap berlaku (alias).
func ChangeOwnerCode(ctx context.Context, db *sqlx.DB, tenantID uuid.UUID, newCode string) error {
	code := NormalizeCode(newCode)
	if !validCode(code) {
		return ErrCodeFormat
	}
	o, ok, err := EnsureOwner(ctx, db, tenantID)
	if err != nil {
		return err
	}
	if !ok {
		_, err := ChangeCode(ctx, db, tenantID, code)
		return err
	}
	if o.Code == code {
		return nil
	}
	if o.CodeChanged {
		return ErrCodeChangeUsed
	}
	owned, err := ownedTenants(ctx, db, o.AccountID)
	if err != nil {
		return err
	}
	ids := tenantIDs(owned)
	taken, err := ownerCodeTaken(ctx, db, code, o.AccountID, ids)
	if err != nil {
		return err
	}
	if taken {
		return ErrCodeTaken
	}
	tx, err := db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Kode lama tetap bisa dipakai → alias ke bisnis penerima saat ini.
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO referral_code_aliases (code, tenant_id, reason) VALUES ($1, $2, 'owner_change')
		ON CONFLICT (code) DO NOTHING`, o.Code, o.RewardTenantID.UUID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE referral_owners SET code = $2, code_changed = TRUE, updated_at = NOW() WHERE account_id = $1`, o.AccountID, code); err != nil {
		if isUniqueViolation(err) {
			return ErrCodeTaken
		}
		return err
	}
	return tx.Commit()
}

// SetRewardTenant memilih bisnis penerima hadiah; kredit yang masih 'pending'
// milik bisnis-bisnis owner ikut dipindah ke bisnis baru.
func SetRewardTenant(ctx context.Context, db *sqlx.DB, tenantID, target uuid.UUID) error {
	o, ok, err := EnsureOwner(ctx, db, tenantID)
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotOwnedTenant
	}
	owned, err := ownedTenants(ctx, db, o.AccountID)
	if err != nil {
		return err
	}
	if !containsTenant(owned, target) {
		return ErrNotOwnedTenant
	}
	tx, err := db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `UPDATE referral_owners SET reward_tenant_id = $2, updated_at = NOW() WHERE account_id = $1`, o.AccountID, target); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE referral_credits SET referrer_tenant_id = $1
		WHERE status = 'pending' AND referrer_tenant_id = ANY($2)`, target, pq.Array(tenantIDs(owned))); err != nil {
		return err
	}
	return tx.Commit()
}

// rewardTarget: bisnis yang menerima hadiah pengajak + cakupan kuota (semua
// bisnis owner). Dibaca saat teman membayar.
func rewardTarget(ctx context.Context, q sqlx.QueryerContext, referrerTenant uuid.UUID) (uuid.UUID, []uuid.UUID, error) {
	acct, ok, err := ownerAccount(ctx, q, referrerTenant)
	if err != nil {
		return uuid.Nil, nil, err
	}
	if !ok {
		return referrerTenant, []uuid.UUID{referrerTenant}, nil
	}
	owned, err := ownedTenants(ctx, q, acct)
	if err != nil {
		return uuid.Nil, nil, err
	}
	scope := tenantIDs(owned)
	if len(scope) == 0 {
		scope = []uuid.UUID{referrerTenant}
	}
	target := referrerTenant
	o, err := loadOwner(ctx, q, acct)
	if err != nil {
		return uuid.Nil, nil, err
	}
	if o != nil && o.RewardTenantID.Valid && containsTenant(owned, o.RewardTenantID.UUID) {
		target = o.RewardTenantID.UUID
	}
	return target, scope, nil
}

// isRepeatOwner: owner bisnis yang diajak sudah pernah tercatat sebagai "yang
// diajak" lewat bisnis lain → bisnis tambahan, pengajak tak dapat bonus lagi.
func isRepeatOwner(ctx context.Context, q sqlx.QueryerContext, referredTenant uuid.UUID) (bool, error) {
	acct, ok, err := ownerAccount(ctx, q, referredTenant)
	if err != nil || !ok {
		return false, err
	}
	owned, err := ownedTenants(ctx, q, acct)
	if err != nil {
		return false, err
	}
	var repeat bool
	err = sqlx.GetContext(ctx, q, &repeat, `
		SELECT EXISTS (SELECT 1 FROM referral_credits WHERE referred_tenant_id = ANY($1) AND referred_tenant_id <> $2)`,
		pq.Array(tenantIDs(owned)), referredTenant)
	return repeat, err
}

// Package referral - program "Ajak teman" v2: hadiah berupa perpanjangan
// langganan dua arah (tanpa pencairan tunai). Rancangan: docs/referral-v2-plan.md.
//
// Alur singkat:
//   - Setiap tenant punya kode dari nama bisnis (EnsureCode); kode lama = alias.
//   - Atribusi (Attribute) lewat daftar, klaim belakangan dari app, atau dipasangkan admin.
//   - Saat yang diajak membayar langganan PERTAMA setelah atribusi (OnPaidSubscription,
//     di dalam transaksi aktivasi): yang diajak +N bulan, pengajak +M bulan bila
//     langganannya aktif, selain itu kredit 'pending' yang diterapkan saat ia bayar
//     (ApplyPendingCredits). Batas per pengajak per 12 bulan → 'capped'.
package referral

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"
)

const settingKey = "referral_program"

var (
	ErrInvalidCode      = errors.New("kode undangan tidak ditemukan")
	ErrSelfReferral     = errors.New("tidak bisa memakai kode undangan sendiri")
	ErrAlreadyReferred  = errors.New("bisnis ini sudah memakai kode undangan")
	ErrAlreadyRewarded  = errors.New("hadiah referral bisnis ini sudah diberikan, pengajak tidak bisa diganti")
	ErrMutualReferral   = errors.New("bisnis ini adalah yang kamu ajak, tidak bisa saling mengajak")
	ErrCodeFormat       = errors.New("kode harus 4-16 huruf/angka")
	ErrCodeTaken        = errors.New("kode sudah dipakai bisnis lain")
	ErrCodeChangeUsed   = errors.New("kode hanya bisa diubah satu kali")
	ErrProgramInactive  = errors.New("program referral sedang tidak aktif")
	ErrTenantNotFound   = errors.New("bisnis tidak ditemukan")
	errNoCodeCandidates = errors.New("gagal membuat kode referral")
)

// Settings disimpan di platform_feature_settings key 'referral_program'.
type Settings struct {
	Enabled        bool `json:"enabled"`
	ReferrerMonths int  `json:"referrer_months"`
	ReferredMonths int  `json:"referred_months"`
	YearlyCap      int  `json:"yearly_cap"` // maks bulan hadiah per pengajak per 12 bulan
}

func DefaultSettings() Settings {
	return Settings{Enabled: true, ReferrerMonths: 1, ReferredMonths: 1, YearlyCap: 12}
}

func (s *Settings) normalize() {
	clamp := func(v, lo, hi int) int {
		if v < lo {
			return lo
		}
		if v > hi {
			return hi
		}
		return v
	}
	s.ReferrerMonths = clamp(s.ReferrerMonths, 0, 12)
	s.ReferredMonths = clamp(s.ReferredMonths, 0, 12)
	s.YearlyCap = clamp(s.YearlyCap, 0, 120)
}

func LoadSettings(ctx context.Context, q sqlx.QueryerContext) (Settings, error) {
	out := DefaultSettings()
	var raw []byte
	err := sqlx.GetContext(ctx, q, &raw, `SELECT value_json FROM platform_feature_settings WHERE key = $1 LIMIT 1`, settingKey)
	if errors.Is(err, sql.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &out)
	}
	out.normalize()
	return out, nil
}

func SaveSettings(ctx context.Context, db sqlx.ExtContext, s Settings) (Settings, error) {
	s.normalize()
	raw, _ := json.Marshal(s)
	_, err := db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ($1, $2::jsonb, NOW())
		ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
		settingKey, string(raw))
	return s, err
}

// ---------------------------------------------------------------- kode

// NormalizeCode: huruf besar, hanya A-Z dan 0-9.
func NormalizeCode(s string) string {
	var b strings.Builder
	for _, r := range strings.ToUpper(s) {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// baseFromName: kode dasar dari nama bisnis (maks 12 karakter, min 4).
func baseFromName(name string) string {
	base := NormalizeCode(name)
	if len(base) > 12 {
		base = base[:12]
	}
	if len(base) < 4 {
		base += "BOOK"
	}
	return base
}

func validCode(code string) bool {
	return len(code) >= 4 && len(code) <= 16 && code == NormalizeCode(code)
}

func codeTaken(ctx context.Context, q sqlx.QueryerContext, code string, except uuid.UUID) (bool, error) {
	var taken bool
	err := sqlx.GetContext(ctx, q, &taken, `
		SELECT EXISTS (SELECT 1 FROM tenants WHERE UPPER(TRIM(referral_code)) = $1 AND id <> $2)
		    OR EXISTS (SELECT 1 FROM referral_code_aliases WHERE code = $1 AND tenant_id <> $2)
		    OR EXISTS (
		        SELECT 1 FROM referral_owners o
		        WHERE o.code = $1 AND NOT EXISTS (
		            SELECT 1 FROM workspace_memberships m JOIN workspaces w ON w.id = m.workspace_id
		            WHERE m.account_id = o.account_id AND m.role = 'owner' AND w.tenant_id = $2))`,
		code, except)
	return taken, err
}

// EnsureCode mengembalikan kode referral tenant, membuatnya dari nama bisnis bila kosong.
func EnsureCode(ctx context.Context, db sqlx.ExtContext, tenantID uuid.UUID) (string, error) {
	var t struct {
		Code string `db:"referral_code"`
		Name string `db:"name"`
	}
	err := sqlx.GetContext(ctx, db, &t, `SELECT COALESCE(referral_code, '') AS referral_code, COALESCE(name, '') AS name FROM tenants WHERE id = $1`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrTenantNotFound
	}
	if err != nil {
		return "", err
	}
	if c := strings.TrimSpace(t.Code); c != "" {
		return c, nil
	}
	base := baseFromName(t.Name)
	for i := 1; i <= 200; i++ {
		cand := base
		if i > 1 {
			cand = fmt.Sprintf("%s%d", base, i)
		}
		taken, err := codeTaken(ctx, db, cand, tenantID)
		if err != nil {
			return "", err
		}
		if taken {
			continue
		}
		res, err := db.ExecContext(ctx, `UPDATE tenants SET referral_code = $2 WHERE id = $1 AND COALESCE(referral_code, '') = ''`, tenantID, cand)
		if isUniqueViolation(err) {
			continue
		}
		if err != nil {
			return "", err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			// Diisi proses lain bersamaan - pakai yang sudah ada.
			var cur string
			if err := sqlx.GetContext(ctx, db, &cur, `SELECT COALESCE(referral_code, '') FROM tenants WHERE id = $1`, tenantID); err != nil {
				return "", err
			}
			return cur, nil
		}
		return cand, nil
	}
	return "", errNoCodeCandidates
}

// ChangeCode: owner boleh mengganti kode SATU kali; kode lama tetap berlaku sebagai alias.
func ChangeCode(ctx context.Context, db *sqlx.DB, tenantID uuid.UUID, newCode string) (string, error) {
	code := NormalizeCode(newCode)
	if !validCode(code) {
		return "", ErrCodeFormat
	}
	current, err := EnsureCode(ctx, db, tenantID)
	if err != nil {
		return "", err
	}
	if strings.EqualFold(current, code) {
		return current, nil
	}
	tx, err := db.BeginTxx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	var used bool
	if err := tx.GetContext(ctx, &used, `SELECT EXISTS (SELECT 1 FROM referral_code_aliases WHERE tenant_id = $1 AND reason = 'owner_change')`, tenantID); err != nil {
		return "", err
	}
	if used {
		return "", ErrCodeChangeUsed
	}
	// Alias milik sendiri (mis. kode lama) boleh dipakai kembali.
	taken, err := codeTaken(ctx, tx, code, tenantID)
	if err != nil {
		return "", err
	}
	if taken {
		return "", ErrCodeTaken
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM referral_code_aliases WHERE code = $1 AND tenant_id = $2`, code, tenantID); err != nil {
		return "", err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO referral_code_aliases (code, tenant_id, reason) VALUES ($1, $2, 'owner_change')
		ON CONFLICT (code) DO UPDATE SET reason = 'owner_change'`, strings.ToUpper(current), tenantID); err != nil {
		return "", err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE tenants SET referral_code = $2, updated_at = NOW() WHERE id = $1`, tenantID, code); err != nil {
		if isUniqueViolation(err) {
			return "", ErrCodeTaken
		}
		return "", err
	}
	if err := tx.Commit(); err != nil {
		return "", err
	}
	return code, nil
}

// Referrer - ringkasan publik pengajak.
type Referrer struct {
	TenantID uuid.UUID `db:"id" json:"-"`
	Name     string    `db:"name" json:"name"`
	Slug     string    `db:"slug" json:"slug"`
	LogoURL  string    `db:"logo_url" json:"logo_url"`
	Code     string    `db:"code" json:"code"`
}

// Resolve mencari pengajak dari kode (case-insensitive, termasuk alias lama).
func Resolve(ctx context.Context, q sqlx.QueryerContext, code string) (*Referrer, error) {
	code = NormalizeCode(code)
	if code == "" {
		return nil, ErrInvalidCode
	}
	var r Referrer
	// 1) Kode owner → bisnis penerima hadiah (atau bisnis owner mana pun).
	err := sqlx.GetContext(ctx, q, &r, `
		SELECT t.id, COALESCE(t.name, '') AS name, COALESCE(t.slug, '') AS slug,
		       COALESCE(t.logo_url, '') AS logo_url, o.code
		FROM referral_owners o
		JOIN tenants t ON t.id = COALESCE(o.reward_tenant_id, (
		    SELECT w.tenant_id FROM workspace_memberships m JOIN workspaces w ON w.id = m.workspace_id
		    WHERE m.account_id = o.account_id AND m.role = 'owner' ORDER BY m.created_at LIMIT 1))
		WHERE o.code = $1
		LIMIT 1`, code)
	if err == nil {
		return &r, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	// 2) Kode bisnis (lama) / alias.
	err = sqlx.GetContext(ctx, q, &r, `
		SELECT t.id, COALESCE(t.name, '') AS name, COALESCE(t.slug, '') AS slug,
		       COALESCE(t.logo_url, '') AS logo_url, COALESCE(NULLIF(t.referral_code, ''), $1) AS code
		FROM tenants t
		WHERE UPPER(TRIM(t.referral_code)) = $1
		   OR t.id = (SELECT tenant_id FROM referral_code_aliases WHERE code = $1)
		LIMIT 1`, code)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrInvalidCode
	}
	if err != nil {
		return nil, err
	}
	return &r, nil
}

// ---------------------------------------------------------------- atribusi

const (
	SourceSignup = "signup"
	SourceClaim  = "claim"
	SourceAdmin  = "admin"
)

// sameOwner: dua tenant punya owner account yang sama (self-referral).
func sameOwner(ctx context.Context, q sqlx.QueryerContext, a, b uuid.UUID) (bool, error) {
	var same bool
	err := sqlx.GetContext(ctx, q, &same, `
		SELECT EXISTS (
			SELECT 1
			FROM workspace_memberships m1
			JOIN workspaces w1 ON w1.id = m1.workspace_id
			JOIN workspace_memberships m2 ON m2.account_id = m1.account_id
			JOIN workspaces w2 ON w2.id = m2.workspace_id
			WHERE w1.tenant_id = $1 AND w2.tenant_id = $2
			  AND m1.role = 'owner' AND m2.role = 'owner'
		)`, a, b)
	return same, err
}

// Attribute memasang pengajak untuk tenant `referredID`.
// signup/claim: hanya bila belum punya pengajak. admin: boleh mengganti selama
// hadiah belum diberikan.
func Attribute(ctx context.Context, db *sqlx.DB, referredID uuid.UUID, code, source, assignedBy string) (*Referrer, error) {
	ref, err := Resolve(ctx, db, code)
	if err != nil {
		return nil, err
	}
	if ref.TenantID == referredID {
		return nil, ErrSelfReferral
	}
	tx, err := db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// Kunci baris tenant agar klaim ganda bersamaan tak saling timpa.
	var exists bool
	if err := tx.GetContext(ctx, &exists, `SELECT TRUE FROM tenants WHERE id = $1 FOR UPDATE`, referredID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrTenantNotFound
		}
		return nil, err
	}
	if same, err := sameOwner(ctx, tx, referredID, ref.TenantID); err != nil {
		return nil, err
	} else if same {
		return nil, ErrSelfReferral
	}
	var mutual bool
	if err := tx.GetContext(ctx, &mutual, `SELECT EXISTS (SELECT 1 FROM referral_attributions WHERE referred_tenant_id = $1 AND referrer_tenant_id = $2)`, ref.TenantID, referredID); err != nil {
		return nil, err
	}
	if mutual {
		return nil, ErrMutualReferral
	}
	var current sql.NullString
	if err := tx.GetContext(ctx, &current, `SELECT referrer_tenant_id::text FROM referral_attributions WHERE referred_tenant_id = $1`, referredID); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if current.Valid {
		if source != SourceAdmin {
			return nil, ErrAlreadyReferred
		}
		var rewarded bool
		if err := tx.GetContext(ctx, &rewarded, `SELECT EXISTS (SELECT 1 FROM referral_credits WHERE referred_tenant_id = $1)`, referredID); err != nil {
			return nil, err
		}
		if rewarded {
			return nil, ErrAlreadyRewarded
		}
	}
	var assigned *string
	if s := strings.TrimSpace(assignedBy); s != "" {
		assigned = &s
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO referral_attributions (referred_tenant_id, referrer_tenant_id, source, assigned_by)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (referred_tenant_id) DO UPDATE
		SET referrer_tenant_id = EXCLUDED.referrer_tenant_id, source = EXCLUDED.source,
		    assigned_by = EXCLUDED.assigned_by, updated_at = NOW()`,
		referredID, ref.TenantID, source, assigned); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE tenants SET referred_by_tenant_id = $2 WHERE id = $1`, referredID, ref.TenantID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return ref, nil
}

// ---------------------------------------------------------------- hadiah

// Reward - hasil OnPaidSubscription (untuk notifikasi pasca-commit).
type Reward struct {
	ReferredMonths   int       // bonus yang ditambahkan ke periode yang diajak
	ReferrerID       uuid.UUID // uuid.Nil bila tak ada hadiah baru
	ReferrerName     string
	ReferredName     string
	ReferrerMonths   int
	ReferrerStatus   string // applied | pending | capped | repeat
	ReferrerExtended bool   // periode pengajak sudah diperpanjang di transaksi ini
}

// OnPaidSubscription dipanggil DI DALAM transaksi aktivasi langganan berbayar
// (sebelum periode yang diajak ditulis). Idempoten: satu baris kredit per tenant
// yang diajak (UNIQUE), webhook ganda tak memberi hadiah dobel.
func OnPaidSubscription(ctx context.Context, tx *sqlx.Tx, tenantID uuid.UUID, orderID string) (Reward, error) {
	var out Reward
	var att struct {
		Referrer     uuid.UUID `db:"referrer_tenant_id"`
		ReferrerName string    `db:"referrer_name"`
		ReferredName string    `db:"referred_name"`
	}
	err := tx.GetContext(ctx, &att, `
		SELECT a.referrer_tenant_id, COALESCE(r.name, '') AS referrer_name, COALESCE(t.name, '') AS referred_name
		FROM referral_attributions a
		JOIN tenants r ON r.id = a.referrer_tenant_id
		JOIN tenants t ON t.id = a.referred_tenant_id
		WHERE a.referred_tenant_id = $1`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	// Perpanjangan rutin: hadiah sudah pernah diberikan → tak perlu kunci pengajak.
	var rewarded bool
	if err := tx.GetContext(ctx, &rewarded, `SELECT EXISTS (SELECT 1 FROM referral_credits WHERE referred_tenant_id = $1)`, tenantID); err != nil {
		return out, err
	}
	if rewarded {
		return out, nil
	}
	cfg, err := LoadSettings(ctx, tx)
	if err != nil {
		return out, err
	}
	if !cfg.Enabled {
		return out, nil
	}

	// Bisnis penerima hadiah = pilihan owner pengajak (dibaca SEKARANG, bukan
	// saat daftar); kuota dihitung atas semua bisnis owner tsb.
	target, scope, err := rewardTarget(ctx, tx, att.Referrer)
	if err != nil {
		return out, err
	}
	if target != att.Referrer {
		if err := tx.GetContext(ctx, &att.ReferrerName, `SELECT COALESCE(name, '') FROM tenants WHERE id = $1`, target); err != nil {
			return out, err
		}
		att.Referrer = target
	}
	repeat, err := isRepeatOwner(ctx, tx, tenantID)
	if err != nil {
		return out, err
	}

	// Kunci baris pengajak: serialisasi hitung kuota & perpanjangan.
	var ref struct {
		Status string       `db:"status"`
		End    sql.NullTime `db:"end"`
	}
	if err := tx.GetContext(ctx, &ref, `
		SELECT LOWER(COALESCE(subscription_status, '')) AS status, subscription_current_period_end AS "end"
		FROM tenants WHERE id = $1 FOR UPDATE`, att.Referrer); err != nil {
		return out, err
	}
	var used int
	if err := tx.GetContext(ctx, &used, `
		SELECT COALESCE(SUM(months), 0) FROM referral_credits
		WHERE referrer_tenant_id = ANY($1) AND status IN ('applied', 'pending')
		  AND created_at > NOW() - INTERVAL '12 months'`, pq.Array(scope)); err != nil {
		return out, err
	}
	now := time.Now().UTC()
	status := decideStatus(cfg, used, ref.Status, ref.End, now)
	referrerMonths := cfg.ReferrerMonths
	if repeat {
		// Owner yang sama sudah pernah diajak lewat bisnis lain: bisnis tambahan.
		status, referrerMonths = "repeat", 0
	}

	var creditID uuid.UUID
	err = tx.GetContext(ctx, &creditID, `
		INSERT INTO referral_credits (referrer_tenant_id, referred_tenant_id, months, referred_months, status, source_order_id, applied_at, applied_order_id)
		VALUES ($1, $2, $3, $4, $5, $6,
		        CASE WHEN $5 = 'applied' THEN NOW() END,
		        CASE WHEN $5 = 'applied' THEN $6 END)
		ON CONFLICT (referred_tenant_id) DO NOTHING
		RETURNING id`,
		att.Referrer, tenantID, referrerMonths, cfg.ReferredMonths, status, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		return out, nil // hadiah sudah pernah diberikan
	}
	if err != nil {
		return out, err
	}
	if status == "applied" && referrerMonths > 0 {
		newEnd := ref.End.Time.AddDate(0, referrerMonths, 0)
		if _, err := tx.ExecContext(ctx, `UPDATE tenants SET subscription_current_period_end = $2 WHERE id = $1`, att.Referrer, newEnd); err != nil {
			return out, err
		}
		out.ReferrerExtended = true
	}
	out.ReferredMonths = cfg.ReferredMonths
	out.ReferrerID = att.Referrer
	out.ReferrerName = att.ReferrerName
	out.ReferredName = att.ReferredName
	out.ReferrerMonths = referrerMonths
	out.ReferrerStatus = status
	return out, nil
}

// decideStatus: capped bila kuota 12 bulan habis; applied bila langganan pengajak
// aktif berbayar & belum lewat; selain itu pending (diterapkan saat ia bayar).
func decideStatus(cfg Settings, usedMonths int, subStatus string, end sql.NullTime, now time.Time) string {
	if cfg.ReferrerMonths <= 0 || usedMonths+cfg.ReferrerMonths > cfg.YearlyCap {
		return "capped"
	}
	if subStatus == "active" && end.Valid && end.Time.After(now) {
		return "applied"
	}
	return "pending"
}

// ApplyPendingCredits menerapkan kredit 'pending' milik tenant (sebagai pengajak)
// saat ia membayar langganan. Mengembalikan jumlah bulan yang ditambahkan.
func ApplyPendingCredits(ctx context.Context, tx *sqlx.Tx, tenantID uuid.UUID, orderID string) (int, error) {
	var months []int
	err := tx.SelectContext(ctx, &months, `
		UPDATE referral_credits
		SET status = 'applied', applied_at = NOW(), applied_order_id = $2
		WHERE referrer_tenant_id = $1 AND status = 'pending'
		RETURNING months`, tenantID, orderID)
	if err != nil {
		return 0, err
	}
	total := 0
	for _, m := range months {
		total += m
	}
	return total, nil
}

func isUniqueViolation(err error) bool {
	var pqErr *pq.Error
	return errors.As(err, &pqErr) && pqErr.Code == "23505"
}

// MonthPriceRange = harga bulanan termurah & termahal dari plan_pricing
// (diatur admin, fallback default). Dipakai untuk nilai rupiah bonus.
func MonthPriceRange(ctx context.Context, db sqlx.QueryerContext) (int64, int64) {
	var raw []byte
	plans := map[string]struct {
		Monthly int64 `json:"monthly"`
	}{}
	if err := sqlx.GetContext(ctx, db, &raw, `SELECT value_json FROM platform_feature_settings WHERE key = 'plan_pricing' LIMIT 1`); err == nil {
		var payload struct {
			Plans map[string]struct {
				Monthly int64 `json:"monthly"`
			} `json:"plans"`
		}
		if json.Unmarshal(raw, &payload) == nil {
			plans = payload.Plans
		}
	}
	// Fallback = harga yang BENAR-BENAR ditagih billing.priceFor bila admin
	// belum mengatur plan_pricing (starter 99rb, pro 199rb).
	defaults := map[string]int64{"starter": 99000, "pro": 199000}
	var lo, hi int64
	for name, fallback := range defaults {
		v := fallback
		if p, ok := plans[name]; ok && p.Monthly > 0 {
			v = p.Monthly
		}
		if lo == 0 || v < lo {
			lo = v
		}
		if v > hi {
			hi = v
		}
	}
	return lo, hi
}

package customer

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/helwiza/backend/internal/platform/phonenum"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"
	"github.com/redis/go-redis/v9"
)

type Repository struct {
	db  *sqlx.DB
	rdb *redis.Client
}

func NewRepository(db *sqlx.DB, rdb ...*redis.Client) *Repository {
	var client *redis.Client
	if len(rdb) > 0 {
		client = rdb[0]
	}
	return &Repository{db: db, rdb: client}
}

func (r *Repository) cacheGet(ctx context.Context, key string, dest any) bool {
	if r.rdb == nil {
		return false
	}
	val, err := r.rdb.Get(ctx, key).Result()
	if err != nil {
		return false
	}
	return json.Unmarshal([]byte(val), dest) == nil
}

func (r *Repository) cacheSet(ctx context.Context, key string, value any, ttl time.Duration) {
	if r.rdb == nil {
		return
	}
	if raw, err := json.Marshal(value); err == nil {
		_ = r.rdb.Set(ctx, key, raw, ttl).Err()
	}
}

func (r *Repository) InvalidateTenantCache(ctx context.Context, tenantID uuid.UUID) {
	if r.rdb == nil {
		return
	}
	patterns := []string{
		fmt.Sprintf("customer:tenant:%s", tenantID.String()),
		fmt.Sprintf("customer:legacy:%s", tenantID.String()),
		fmt.Sprintf("customer:broadcast:%s:*", tenantID.String()),
	}
	for _, pattern := range patterns {
		if strings.Contains(pattern, "*") {
			keys, err := r.rdb.Keys(ctx, pattern).Result()
			if err == nil && len(keys) > 0 {
				_ = r.rdb.Del(ctx, keys...).Err()
			}
			continue
		}
		_ = r.rdb.Del(ctx, pattern).Err()
	}
}

func (r *Repository) InvalidateCustomerMembershipCache(ctx context.Context, customerID uuid.UUID) {
	if r.rdb == nil {
		return
	}
	var tenantIDs []uuid.UUID
	err := r.db.SelectContext(ctx, &tenantIDs, `
		SELECT tenant_id FROM bookings WHERE customer_id = $1
		UNION
		SELECT tenant_id FROM sales_orders WHERE customer_id = $1`, customerID)
	if err != nil {
		return
	}
	for _, tenantID := range tenantIDs {
		r.InvalidateTenantCache(ctx, tenantID)
	}
}

// Upsert menangani Silent Register: Insert jika HP baru, Update nama sesuai request.
func (r *Repository) Upsert(ctx context.Context, c Customer) (uuid.UUID, error) {
	query := `
		INSERT INTO customers (
			id, name, phone, email, password,
			total_visits, total_spent,
			account_status, account_stage, registration_source, phone_verified_at,
			email_verified_at,
			silent_registered_at, profile_completed_at, marketing_opt_in,
			birth_date, gender, city, province, country_code, google_subject,
			last_login_method, last_login_at,
			created_at, updated_at
		)
		VALUES (
			$1, $2, $3, $4, $5,
			0, 0,
			$6, $7, $8, $9, $10,
			$11, $12, $13,
			$14, $15, $16, $17, $18, $19,
			$20, $21,
			NOW(), NOW()
		)
		ON CONFLICT (phone)
		DO UPDATE SET
			name = CASE
				WHEN COALESCE(BTRIM(customers.name), '') = '' THEN EXCLUDED.name
				ELSE customers.name
			END,
			email = COALESCE(EXCLUDED.email, customers.email),
			password = COALESCE(EXCLUDED.password, customers.password),
			account_status = COALESCE(EXCLUDED.account_status, customers.account_status),
			account_stage = CASE
				WHEN customers.account_stage = 'suspended' THEN customers.account_stage
				ELSE COALESCE(EXCLUDED.account_stage, customers.account_stage)
			END,
			registration_source = COALESCE(NULLIF(customers.registration_source, ''), EXCLUDED.registration_source),
			phone_verified_at = COALESCE(EXCLUDED.phone_verified_at, customers.phone_verified_at),
			email_verified_at = COALESCE(EXCLUDED.email_verified_at, customers.email_verified_at),
			silent_registered_at = COALESCE(customers.silent_registered_at, EXCLUDED.silent_registered_at),
			profile_completed_at = COALESCE(EXCLUDED.profile_completed_at, customers.profile_completed_at),
			marketing_opt_in = customers.marketing_opt_in OR EXCLUDED.marketing_opt_in,
			birth_date = COALESCE(EXCLUDED.birth_date, customers.birth_date),
			gender = COALESCE(EXCLUDED.gender, customers.gender),
			city = COALESCE(EXCLUDED.city, customers.city),
			province = COALESCE(EXCLUDED.province, customers.province),
			country_code = COALESCE(NULLIF(EXCLUDED.country_code, ''), customers.country_code),
			google_subject = COALESCE(EXCLUDED.google_subject, customers.google_subject),
			last_login_method = COALESCE(EXCLUDED.last_login_method, customers.last_login_method),
			last_login_at = COALESCE(EXCLUDED.last_login_at, customers.last_login_at),
			updated_at = NOW()
		RETURNING id`

	var id uuid.UUID
	err := r.db.QueryRowContext(ctx, query,
		c.ID, c.Name, c.Phone, c.Email, c.Password,
		c.AccountStatus, c.AccountStage, c.RegistrationSource, c.PhoneVerifiedAt, c.EmailVerifiedAt,
		c.SilentRegisteredAt, c.ProfileCompletedAt, c.MarketingOptIn,
		c.BirthDate, c.Gender, c.City, c.Province, c.CountryCode, c.GoogleSubject,
		c.LastLoginMethod, c.LastLoginAt,
	).Scan(&id)

	if err != nil {
		return uuid.Nil, wrapCustomerRepoErr("repo: gagal upsert customer", err)
	}
	if c.TenantID != nil {
		r.InvalidateTenantCache(ctx, *c.TenantID)
	}
	return id, nil
}

func (r *Repository) UpsertPendingRegistration(ctx context.Context, c Customer) (uuid.UUID, error) {
	query := `
		INSERT INTO customers (
			id, name, phone, email, password, avatar_url,
			total_visits, total_spent,
			account_status, account_stage, registration_source, phone_verified_at,
			email_verified_at, marketing_opt_in, birth_date, gender, city, province, country_code,
			google_subject,
			created_at, updated_at
		)
		VALUES (
			$1, $2, $3, $4, $5, $6,
			0, 0,
			'unverified', 'provisioned', $7, NULL, $8,
			$9, $10, $11, $12, $13, $14, $15,
			NOW(), NOW()
		)
		ON CONFLICT (phone)
		DO UPDATE SET
			name = EXCLUDED.name,
			email = COALESCE(EXCLUDED.email, customers.email),
			password = COALESCE(EXCLUDED.password, customers.password),
			avatar_url = COALESCE(customers.avatar_url, EXCLUDED.avatar_url),
			account_status = 'unverified',
			account_stage = CASE
				WHEN customers.account_stage = 'suspended' THEN customers.account_stage
				ELSE 'provisioned'
			END,
			registration_source = CASE
				WHEN COALESCE(customers.registration_source, '') = '' THEN EXCLUDED.registration_source
				ELSE customers.registration_source
			END,
			phone_verified_at = NULL,
			email_verified_at = COALESCE(EXCLUDED.email_verified_at, customers.email_verified_at),
			marketing_opt_in = customers.marketing_opt_in OR EXCLUDED.marketing_opt_in,
			birth_date = COALESCE(EXCLUDED.birth_date, customers.birth_date),
			gender = COALESCE(EXCLUDED.gender, customers.gender),
			city = COALESCE(EXCLUDED.city, customers.city),
			province = COALESCE(EXCLUDED.province, customers.province),
			country_code = COALESCE(NULLIF(EXCLUDED.country_code, ''), customers.country_code),
			google_subject = COALESCE(EXCLUDED.google_subject, customers.google_subject),
			updated_at = NOW()
		WHERE COALESCE(customers.account_status, 'verified') != 'verified'
		   OR COALESCE(customers.account_stage, 'provisioned') = 'provisioned'
		RETURNING id`

	var id uuid.UUID
	err := r.db.QueryRowContext(
		ctx,
		query,
		c.ID,
		c.Name,
		c.Phone,
		c.Email,
		c.Password,
		c.AvatarURL,
		c.RegistrationSource,
		c.EmailVerifiedAt,
		c.MarketingOptIn,
		c.BirthDate,
		c.Gender,
		c.City,
		c.Province,
		c.CountryCode,
		c.GoogleSubject,
	).Scan(&id)
	if err != nil {
		return uuid.Nil, wrapCustomerRepoErr("repo: gagal simpan registrasi pending", err)
	}
	return id, nil
}

func (r *Repository) UpsertImportedCustomer(ctx context.Context, c Customer) (bool, error) {
	query := `
		INSERT INTO customers (
			id, name, phone, email, password,
			total_visits, total_spent,
			account_status, phone_verified_at, email_verified_at,
			created_at, updated_at
		)
		VALUES (
			$1, $2, $3, $4, $5,
			0, 0,
			'verified', NOW(), $6,
			NOW(), NOW()
		)
		ON CONFLICT (phone)
		DO UPDATE SET
			name = EXCLUDED.name,
			email = COALESCE(EXCLUDED.email, customers.email),
			password = COALESCE(EXCLUDED.password, customers.password),
			account_status = 'verified',
			phone_verified_at = COALESCE(customers.phone_verified_at, NOW()),
			email_verified_at = COALESCE(EXCLUDED.email_verified_at, customers.email_verified_at),
			updated_at = NOW()`

	result, err := r.db.ExecContext(ctx, query,
		c.ID, c.Name, c.Phone, c.Email, c.Password, c.EmailVerifiedAt,
	)
	if err != nil {
		return false, wrapCustomerRepoErr("repo: gagal import customer", err)
	}
	rows, _ := result.RowsAffected()
	return rows > 0, nil
}

func (r *Repository) UpsertLegacyContact(ctx context.Context, tenantID uuid.UUID, row CustomerImportRow) (bool, error) {
	query := `
		INSERT INTO legacy_customer_contacts (
			id, tenant_id, name, phone, source, created_at, updated_at
		) VALUES (
			$1, $2, $3, $4, 'migration', NOW(), NOW()
		)
		ON CONFLICT (tenant_id, phone)
		DO UPDATE SET
			name = EXCLUDED.name,
			source = EXCLUDED.source,
			updated_at = NOW()`
	result, err := r.db.ExecContext(ctx, query, uuid.New(), tenantID, row.Name, row.Phone)
	if err != nil {
		return false, wrapCustomerRepoErr("repo: gagal simpan pelanggan lama", err)
	}
	rows, _ := result.RowsAffected()
	r.InvalidateTenantCache(ctx, tenantID)
	return rows > 0, nil
}

func (r *Repository) ListLegacyContacts(ctx context.Context, tenantID uuid.UUID) ([]LegacyCustomerContact, error) {
	var contacts []LegacyCustomerContact
	if r.cacheGet(ctx, fmt.Sprintf("customer:legacy:%s", tenantID.String()), &contacts) {
		return contacts, nil
	}
	err := r.db.SelectContext(ctx, &contacts, `
		SELECT *
		FROM legacy_customer_contacts
		WHERE tenant_id = $1
		ORDER BY updated_at DESC, created_at DESC`, tenantID)
	if err == nil {
		r.cacheSet(ctx, fmt.Sprintf("customer:legacy:%s", tenantID.String()), contacts, 10*time.Minute)
	}
	return contacts, err
}

func (r *Repository) ListLegacyBroadcastTargets(ctx context.Context, tenantID uuid.UUID) ([]BroadcastTarget, error) {
	var targets []BroadcastTarget
	cacheKey := fmt.Sprintf("customer:broadcast:%s:legacy", tenantID.String())
	if r.cacheGet(ctx, cacheKey, &targets) {
		return targets, nil
	}
	err := r.db.SelectContext(ctx, &targets, `
		SELECT id, name, phone
		FROM legacy_customer_contacts
		WHERE tenant_id = $1 AND COALESCE(phone, '') <> ''
		ORDER BY updated_at DESC, created_at DESC`, tenantID)
	if err == nil {
		r.cacheSet(ctx, cacheKey, targets, 10*time.Minute)
	}
	return targets, err
}

func (r *Repository) MarkLegacyBlastSent(ctx context.Context, tenantID uuid.UUID, phone string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE legacy_customer_contacts
		SET last_blast_at = NOW(),
			blast_count = blast_count + 1,
			updated_at = NOW()
		WHERE tenant_id = $1 AND phone = $2`, tenantID, phone)
	if err == nil {
		r.InvalidateTenantCache(ctx, tenantID)
	}
	return err
}

// SoftDeleteAccount menandai akun customer sebagai terhapus DAN membebaskan
// identitas uniknya (phone/email/google) agar bisa dipakai mendaftar akun baru.
// Baris tetap disimpan supaya FK ke booking/order/poin tidak rusak.
//   - phone: VARCHAR(20) NOT NULL + UNIQUE → diganti sentinel dari id (nomor
//     asli lepas dari index, jadi bisa didaftarkan ulang).
//   - email/google_subject/password: NULL → bebaskan index unik + matikan login.
func (r *Repository) SoftDeleteAccount(ctx context.Context, id uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE customers
		SET
			account_status   = 'deleted',
			account_stage    = 'deleted',
			phone            = LEFT('del-' || REPLACE(id::text, '-', ''), 20),
			email            = NULL,
			password         = NULL,
			google_subject   = NULL,
			avatar_url       = NULL,
			name             = 'Akun Terhapus',
			marketing_opt_in = FALSE,
			updated_at       = NOW()
		WHERE id = $1`, id)
	return err
}

func (r *Repository) MarkPhoneVerified(ctx context.Context, id uuid.UUID) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE customers
		SET
			account_status = 'verified',
			account_stage = CASE
				WHEN account_stage = 'suspended' THEN account_stage
				ELSE 'active'
			END,
			phone_verified_at = COALESCE(phone_verified_at, NOW()),
			profile_completed_at = CASE
				WHEN profile_completed_at IS NULL AND COALESCE(BTRIM(name), '') <> '' THEN NOW()
				ELSE profile_completed_at
			END,
			updated_at = NOW()
		WHERE id = $1
	`, id)
	if err != nil {
		return wrapCustomerRepoErr("repo: gagal update verifikasi customer", err)
	}
	r.InvalidateCustomerMembershipCache(ctx, id)
	return nil
}

func (r *Repository) CountByTenant(ctx context.Context, tenantID uuid.UUID) (int, error) {
	var total int
	// Pelanggan tenant = punya booking ATAU self-order (mendukung tenant pos_only
	// yang tak punya booking sama sekali).
	err := r.db.GetContext(ctx, &total, `
		SELECT COUNT(*) FROM customers c
		WHERE EXISTS (
			SELECT 1 FROM bookings b WHERE b.customer_id = c.id AND b.tenant_id = $1
		) OR EXISTS (
			SELECT 1 FROM sales_orders so WHERE so.customer_id = c.id AND so.tenant_id = $1
		)`, tenantID)
	return total, err
}

func (r *Repository) GetTenantBillingState(ctx context.Context, tenantID uuid.UUID) (string, string, *time.Time, *time.Time, error) {
	type row struct {
		Plan   string     `db:"plan"`
		Status string     `db:"subscription_status"`
		Start  *time.Time `db:"subscription_current_period_start"`
		End    *time.Time `db:"subscription_current_period_end"`
	}

	var rrow row
	if err := r.db.GetContext(ctx, &rrow, `
		SELECT plan, subscription_status, subscription_current_period_start, subscription_current_period_end
		FROM tenants
		WHERE id = $1
		LIMIT 1`, tenantID); err != nil {
		return "", "", nil, nil, err
	}
	return rrow.Plan, rrow.Status, rrow.Start, rrow.End, nil
}

func (r *Repository) GetTenantName(ctx context.Context, tenantID uuid.UUID) (string, error) {
	var name string
	err := r.db.GetContext(ctx, &name, `SELECT name FROM tenants WHERE id = $1 LIMIT 1`, tenantID)
	return name, err
}

func (r *Repository) ListBroadcastTargets(ctx context.Context, tenantID uuid.UUID) ([]BroadcastTarget, error) {
	var targets []BroadcastTarget
	cacheKey := fmt.Sprintf("customer:broadcast:%s:active", tenantID.String())
	if r.cacheGet(ctx, cacheKey, &targets) {
		return targets, nil
	}
	err := r.db.SelectContext(ctx, &targets, `
		SELECT id, name, phone
		FROM customers c
		WHERE COALESCE(c.phone, '') <> ''
		AND (
			EXISTS (
				SELECT 1 FROM bookings b
				WHERE b.customer_id = c.id AND b.tenant_id = $1
			) OR EXISTS (
				SELECT 1 FROM sales_orders so
				WHERE so.customer_id = c.id AND so.tenant_id = $1
			)
		)
		ORDER BY c.updated_at DESC, c.created_at DESC`, tenantID)
	if err == nil {
		r.cacheSet(ctx, cacheKey, targets, 10*time.Minute)
	}
	return targets, err
}

func (r *Repository) CreateAuditLog(ctx context.Context, tenantID uuid.UUID, actorUserID *uuid.UUID, action, resourceType string, resourceID *uuid.UUID, metadata map[string]any) error {
	rawMetadata, _ := json.Marshal(metadata)
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO tenant_audit_logs (
			id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata, created_at
		) VALUES (
			$1, $2, $3, $4, $5, $6, $7, NOW()
		)`,
		uuid.New(), tenantID, actorUserID, action, resourceType, resourceID, rawMetadata,
	)
	return err
}

// FindByPhone digunakan untuk validasi awal sebelum booking & login OTP.
func (r *Repository) FindByPhone(ctx context.Context, phone string) (*Customer, error) {
	var c Customer
	query := `SELECT * FROM customers WHERE phone = $1 LIMIT 1`
	err := r.db.GetContext(ctx, &c, query, phonenum.Canonical(phone))
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, wrapCustomerRepoErr("repo: gagal cari customer by phone", err)
	}
	return &c, nil
}

// GetOrCreateGuest mengidentifikasi/menyiapkan customer dari nomor HP (silent
// registration) untuk self-order dine-in tanpa OTP - pola sama dengan booking
// (reservation.GetOrCreateCustomer). Nomor yang sudah punya akun terpakai apa
// adanya; nomor baru dibuat sebagai 'provisioned' (bisa di-aktifkan penuh nanti).
func (r *Repository) GetOrCreateGuest(ctx context.Context, name, phone string) (*Customer, error) {
	var id uuid.UUID
	query := `
		INSERT INTO customers (
			id, name, phone, total_visits, total_spent,
			account_status, account_stage, registration_source, silent_registered_at,
			phone_verified_at, country_code, created_at, updated_at
		) VALUES (
			$1, $2, $3, 0, 0,
			'verified', 'provisioned', 'self_order', NOW(),
			NOW(), 'ID', NOW(), NOW()
		)
		ON CONFLICT (phone)
		DO UPDATE SET
			name = CASE
				WHEN COALESCE(BTRIM(customers.name), '') = '' THEN EXCLUDED.name
				ELSE customers.name
			END,
			silent_registered_at = COALESCE(customers.silent_registered_at, NOW()),
			registration_source = COALESCE(NULLIF(customers.registration_source, ''), 'self_order'),
			account_stage = CASE
				WHEN COALESCE(customers.account_stage, '') = '' THEN 'provisioned'
				ELSE customers.account_stage
			END,
			updated_at = NOW()
		RETURNING id`
	if err := r.db.GetContext(ctx, &id, query, uuid.New(), strings.TrimSpace(name), phone); err != nil {
		return nil, wrapCustomerRepoErr("repo: gagal siapkan customer tamu", err)
	}
	return r.FindByID(ctx, id)
}

func (r *Repository) FindByEmail(ctx context.Context, email string) (*Customer, error) {
	var c Customer
	query := `SELECT * FROM customers WHERE LOWER(email) = LOWER($1) LIMIT 1`
	err := r.db.GetContext(ctx, &c, query, strings.TrimSpace(email))
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, wrapCustomerRepoErr("repo: gagal cari customer by email", err)
	}
	return &c, nil
}

func (r *Repository) FindByGoogleSubject(ctx context.Context, subject string) (*Customer, error) {
	var c Customer
	query := `SELECT * FROM customers WHERE google_subject = $1 LIMIT 1`
	err := r.db.GetContext(ctx, &c, query, strings.TrimSpace(subject))
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, wrapCustomerRepoErr("repo: gagal cari customer by google subject", err)
	}
	return &c, nil
}

func (r *Repository) UpdateProfile(ctx context.Context, id uuid.UUID, req UpdateProfileReq) (*Customer, error) {
	setClauses := []string{"updated_at = NOW()"}
	args := []any{}
	argIdx := 1

	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		setClauses = append(setClauses, fmt.Sprintf("name = $%d", argIdx))
		args = append(args, strings.TrimSpace(*req.Name))
		argIdx++
	}
	if req.Email != nil {
		email := strings.TrimSpace(*req.Email)
		setClauses = append(setClauses, fmt.Sprintf("email = $%d", argIdx))
		args = append(args, email)
		argIdx++
		args = append(args, email)
		emailCompareIdx := argIdx
		argIdx++
		setClauses = append(setClauses, fmt.Sprintf(`email_verified_at = CASE
			WHEN COALESCE(LOWER(email), '') = COALESCE(LOWER($%d::text), '') THEN email_verified_at
			WHEN COALESCE(NULLIF(BTRIM($%d::text), ''), '') = '' THEN NULL
			ELSE NULL
		END`, emailCompareIdx, emailCompareIdx))
	}
	if req.AvatarURL != nil {
		avatarURL := strings.TrimSpace(*req.AvatarURL)
		if avatarURL == "" {
			setClauses = append(setClauses, fmt.Sprintf("avatar_url = NULL"))
		} else {
			setClauses = append(setClauses, fmt.Sprintf("avatar_url = $%d", argIdx))
			args = append(args, avatarURL)
			argIdx++
		}
	}
	if req.BirthDate != nil {
		setClauses = append(setClauses, fmt.Sprintf("birth_date = $%d", argIdx))
		args = append(args, *req.BirthDate)
		argIdx++
	}
	if req.Gender != nil {
		setClauses = append(setClauses, fmt.Sprintf("gender = $%d", argIdx))
		args = append(args, strings.TrimSpace(*req.Gender))
		argIdx++
	}
	if req.City != nil {
		setClauses = append(setClauses, fmt.Sprintf("city = $%d", argIdx))
		args = append(args, strings.TrimSpace(*req.City))
		argIdx++
	}
	if req.Province != nil {
		setClauses = append(setClauses, fmt.Sprintf("province = $%d", argIdx))
		args = append(args, strings.TrimSpace(*req.Province))
		argIdx++
	}
	if req.CountryCode != nil {
		setClauses = append(setClauses, fmt.Sprintf("country_code = $%d", argIdx))
		args = append(args, strings.ToUpper(strings.TrimSpace(*req.CountryCode)))
		argIdx++
	}
	if req.MarketingOptIn != nil {
		setClauses = append(setClauses, fmt.Sprintf("marketing_opt_in = $%d", argIdx))
		args = append(args, *req.MarketingOptIn)
		argIdx++
	}

	if len(args) == 0 && len(setClauses) == 1 {
		return r.FindByID(ctx, id)
	}

	setClauses = append(setClauses, `profile_completed_at = CASE
		WHEN profile_completed_at IS NULL AND COALESCE(BTRIM(name), '') <> '' THEN NOW()
		ELSE profile_completed_at
	END`)

	query := fmt.Sprintf(`
		UPDATE customers
		SET %s
		WHERE id = $%d
		RETURNING *`,
		strings.Join(setClauses, ", "),
		argIdx,
	)
	args = append(args, id)

	var c Customer
	if err := r.db.GetContext(ctx, &c, query, args...); err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, wrapCustomerRepoErr("repo: gagal update customer", err)
	}
	r.InvalidateCustomerMembershipCache(ctx, id)
	return &c, nil
}

// AdminUpdateCustomer - edit customer dari sisi owner (CRM). name & phone wajib;
// field lain di-update bila dikirim. Mengembalikan customer + stats per-tenant.
// SetTenantName menyimpan/menghapus nama alias pelanggan di tenant ini.
// notes != nil → catatan tenant ikut diperbarui; nil → catatan dibiarkan.
func (r *Repository) SetTenantName(ctx context.Context, customerID, tenantID uuid.UUID, name string, notes *string) error {
	name = strings.TrimSpace(name)
	var err error
	if name == "" {
		_, err = r.db.ExecContext(ctx, `DELETE FROM customer_tenant_names WHERE tenant_id = $1 AND customer_id = $2`, tenantID, customerID)
	} else {
		var n *string
		if notes != nil {
			t := strings.TrimSpace(*notes)
			n = &t
		}
		_, err = r.db.ExecContext(ctx, `
			INSERT INTO customer_tenant_names (tenant_id, customer_id, name, notes, updated_at)
			VALUES ($1, $2, $3, $4, NOW())
			ON CONFLICT (tenant_id, customer_id) DO UPDATE SET
				name = EXCLUDED.name,
				notes = CASE WHEN $5 THEN EXCLUDED.notes ELSE customer_tenant_names.notes END,
				updated_at = NOW()`,
			tenantID, customerID, name, n, notes != nil)
	}
	if err == nil {
		r.InvalidateTenantCache(ctx, tenantID)
	}
	return err
}

func (r *Repository) AdminUpdateCustomer(ctx context.Context, id, tenantID uuid.UUID, req AdminUpsertCustomerReq) (*Customer, error) {
	set := []string{"updated_at = NOW()", "name = $1", "phone = $2"}
	args := []any{strings.TrimSpace(req.Name), strings.TrimSpace(req.Phone)}
	idx := 3
	add := func(col string, val any) {
		set = append(set, fmt.Sprintf("%s = $%d", col, idx))
		args = append(args, val)
		idx++
	}
	if req.Email != nil {
		add("email", strings.TrimSpace(*req.Email))
	}
	if req.City != nil {
		add("city", strings.TrimSpace(*req.City))
	}
	if req.Province != nil {
		add("province", strings.TrimSpace(*req.Province))
	}
	if req.Gender != nil {
		add("gender", strings.TrimSpace(*req.Gender))
	}
	if req.BirthDate != nil {
		if bd := strings.TrimSpace(*req.BirthDate); bd == "" {
			set = append(set, "birth_date = NULL")
		} else {
			add("birth_date", bd)
		}
	}
	if req.MarketingOptIn != nil {
		add("marketing_opt_in", *req.MarketingOptIn)
	}
	if req.Notes != nil {
		add("notes", strings.TrimSpace(*req.Notes))
	}
	query := fmt.Sprintf(`UPDATE customers SET %s WHERE id = $%d`, strings.Join(set, ", "), idx)
	args = append(args, id)
	if _, err := r.db.ExecContext(ctx, query, args...); err != nil {
		return nil, wrapCustomerRepoErr("repo: gagal update customer (admin)", err)
	}
	r.InvalidateCustomerMembershipCache(ctx, id)
	return r.FindByIDForTenant(ctx, id, tenantID)
}

// AdminCreateCustomer - tambah customer manual dari owner. Upsert by phone
// (global unik); bila sudah ada, kaitkan ke tenant & perbarui field. Return
// customer + stats per-tenant.
func (r *Repository) AdminCreateCustomer(ctx context.Context, tenantID uuid.UUID, req AdminUpsertCustomerReq) (*Customer, error) {
	var email any
	if req.Email != nil && strings.TrimSpace(*req.Email) != "" {
		email = strings.TrimSpace(*req.Email)
	}
	notes := ""
	if req.Notes != nil {
		notes = strings.TrimSpace(*req.Notes)
	}
	var id uuid.UUID
	query := `
		INSERT INTO customers (
			id, tenant_id, name, phone, email, notes,
			total_visits, total_spent,
			account_status, account_stage, registration_source, created_at, updated_at
		) VALUES (
			gen_random_uuid(), $1, $2, $3, $4, $5,
			0, 0, 'verified', 'provisioned', 'manual', NOW(), NOW()
		)
		ON CONFLICT (phone) DO UPDATE SET
			tenant_id = COALESCE(customers.tenant_id, EXCLUDED.tenant_id),
			name = EXCLUDED.name,
			email = COALESCE(EXCLUDED.email, customers.email),
			notes = EXCLUDED.notes,
			updated_at = NOW()
		RETURNING id`
	if err := r.db.QueryRowxContext(ctx, query, tenantID, strings.TrimSpace(req.Name), strings.TrimSpace(req.Phone), email, notes).Scan(&id); err != nil {
		return nil, wrapCustomerRepoErr("repo: gagal tambah customer (admin)", err)
	}
	// Field opsional lain (city/province/gender/birth_date/marketing) via update.
	if req.City != nil || req.Province != nil || req.Gender != nil || req.BirthDate != nil || req.MarketingOptIn != nil {
		up := req
		up.Notes = nil
		if _, err := r.AdminUpdateCustomer(ctx, id, tenantID, up); err != nil {
			return nil, err
		}
	}
	return r.FindByIDForTenant(ctx, id, tenantID)
}

func (r *Repository) MarkEmailVerified(ctx context.Context, id uuid.UUID) (*Customer, error) {
	var c Customer
	if err := r.db.GetContext(ctx, &c, `
		UPDATE customers
		SET email_verified_at = NOW(),
			account_stage = CASE
				WHEN account_stage = 'suspended' THEN account_stage
				ELSE 'active'
			END,
			profile_completed_at = COALESCE(profile_completed_at, NOW()),
			updated_at = NOW()
		WHERE id = $1
		RETURNING *`, id); err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, wrapCustomerRepoErr("repo: gagal verifikasi email customer", err)
	}
	r.InvalidateCustomerMembershipCache(ctx, id)
	return &c, nil
}

func (r *Repository) UpdatePasswordHash(ctx context.Context, id uuid.UUID, hashedPassword string) (*Customer, error) {
	var c Customer
	if err := r.db.GetContext(ctx, &c, `
		UPDATE customers
		SET password = $1,
			account_stage = CASE
				WHEN account_stage = 'suspended' THEN account_stage
				ELSE 'active'
			END,
			profile_completed_at = COALESCE(profile_completed_at, NOW()),
			updated_at = NOW()
		WHERE id = $2
		RETURNING *`, hashedPassword, id); err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, wrapCustomerRepoErr("repo: gagal update password customer", err)
	}
	r.InvalidateCustomerMembershipCache(ctx, id)
	return &c, nil
}

func (r *Repository) UpdatePhone(ctx context.Context, id uuid.UUID, phone string) (*Customer, error) {
	var c Customer
	if err := r.db.GetContext(ctx, &c, `
		UPDATE customers
		SET phone = $1,
			account_status = 'verified',
			account_stage = CASE
				WHEN account_stage = 'suspended' THEN account_stage
				ELSE 'active'
			END,
			phone_verified_at = NOW(),
			profile_completed_at = COALESCE(profile_completed_at, NOW()),
			updated_at = NOW()
		WHERE id = $2
		RETURNING *`, phone, id); err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, wrapCustomerRepoErr("repo: gagal update nomor WhatsApp customer", err)
	}
	r.InvalidateCustomerMembershipCache(ctx, id)
	return &c, nil
}

func (r *Repository) LinkGoogleIdentity(ctx context.Context, id uuid.UUID, subject string, email, name, avatarURL *string, emailVerified bool) (*Customer, error) {
	var c Customer
	if err := r.db.GetContext(ctx, &c, `
		UPDATE customers
		SET google_subject = $1,
			email = COALESCE($2, email),
			email_verified_at = CASE
				WHEN $5::boolean = TRUE AND COALESCE(NULLIF(BTRIM(COALESCE($2, email)), ''), '') <> '' THEN COALESCE(email_verified_at, NOW())
				WHEN $5::boolean = FALSE THEN email_verified_at
				ELSE email_verified_at
			END,
			name = CASE
				WHEN COALESCE(BTRIM(name), '') = '' AND COALESCE(BTRIM($3), '') <> '' THEN $3
				ELSE name
			END,
			avatar_url = CASE
				WHEN COALESCE(BTRIM(avatar_url), '') = '' AND COALESCE(BTRIM($4), '') <> '' THEN $4
				ELSE avatar_url
			END,
			account_stage = CASE
				WHEN account_stage = 'suspended' THEN account_stage
				ELSE 'active'
			END,
			registration_source = CASE
				WHEN COALESCE(BTRIM(registration_source), '') = '' THEN 'google'
				WHEN registration_source = 'booking' THEN 'google'
				ELSE registration_source
			END,
			profile_completed_at = COALESCE(profile_completed_at, NOW()),
			updated_at = NOW()
		WHERE id = $6
		RETURNING *`,
		strings.TrimSpace(subject),
		email,
		name,
		avatarURL,
		emailVerified,
		id,
	); err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, wrapCustomerRepoErr("repo: gagal link google identity", err)
	}
	r.InvalidateCustomerMembershipCache(ctx, id)
	return &c, nil
}

func (r *Repository) TouchLogin(ctx context.Context, id uuid.UUID, method string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE customers
		SET last_login_method = $2,
			last_login_at = NOW(),
			account_stage = CASE
				WHEN account_stage = 'suspended' THEN account_stage
				ELSE 'active'
			END,
			updated_at = NOW()
		WHERE id = $1`,
		id, strings.TrimSpace(method),
	)
	if err == nil {
		r.InvalidateCustomerMembershipCache(ctx, id)
	}
	return err
}

// --- FUNGSI LAINNYA ---

func (r *Repository) IncrementStats(ctx context.Context, id uuid.UUID, amount int64) error {
	query := `
		UPDATE customers SET 
			total_visits = total_visits + 1,
			total_spent = total_spent + $2,
			last_visit = NOW(),
			updated_at = NOW()
		WHERE id = $1`

	_, err := r.db.ExecContext(ctx, query, id, amount)
	if err == nil {
		r.InvalidateCustomerMembershipCache(ctx, id)
	}
	return err
}

// ApplyOrderSaleTx meng-accrue statistik CRM (kunjungan/belanja/tier) pelanggan
// dari sebuah sales_order yang baru lunas - dijalankan di dalam tx settle POS
// (implementasi sales.LoyaltyHook). Idempoten: penanda sales_orders.loyalty_applied_at
// mencegah dobel-accrue saat retry/settle ulang. No-op bila order tanpa pelanggan.
func (r *Repository) ApplyOrderSaleTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	var row struct {
		CustomerID *uuid.UUID `db:"customer_id"`
		Amount     int64      `db:"amount"`
		Applied    *time.Time `db:"loyalty_applied_at"`
	}
	err := tx.GetContext(ctx, &row, `
		SELECT customer_id, COALESCE(grand_total, 0)::bigint AS amount, loyalty_applied_at
		FROM sales_orders WHERE id = $1 FOR UPDATE`, orderID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		return err
	}
	if row.CustomerID == nil || *row.CustomerID == uuid.Nil || row.Applied != nil {
		return nil // tanpa pelanggan atau sudah pernah accrue → lewati
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE customers SET
			total_visits = total_visits + 1,
			total_spent  = total_spent + $2,
			last_visit   = NOW(),
			updated_at = NOW()
		WHERE id = $1`, *row.CustomerID, row.Amount); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders SET loyalty_applied_at = NOW() WHERE id = $1`, orderID); err != nil {
		return err
	}
	r.InvalidateCustomerMembershipCache(ctx, *row.CustomerID)
	return nil
}

// ReturnOrderSaleTx membalik accrual CRM bila order yang sudah accrue dibatalkan/
// dihapus (implementasi sales.LoyaltyHook). Idempoten: hanya order yang benar-benar
// pernah accrue (loyalty_applied_at terisi) yang dibalik, lalu penanda dibersihkan.
func (r *Repository) ReturnOrderSaleTx(ctx context.Context, tx *sqlx.Tx, orderID uuid.UUID) error {
	var row struct {
		CustomerID *uuid.UUID `db:"customer_id"`
		Amount     int64      `db:"amount"`
		Applied    *time.Time `db:"loyalty_applied_at"`
	}
	err := tx.GetContext(ctx, &row, `
		SELECT customer_id, COALESCE(grand_total, 0)::bigint AS amount, loyalty_applied_at
		FROM sales_orders WHERE id = $1 FOR UPDATE`, orderID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		return err
	}
	if row.CustomerID == nil || *row.CustomerID == uuid.Nil || row.Applied == nil {
		return nil // belum pernah accrue → tak ada yang dibalik
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE customers SET
			total_visits = GREATEST(total_visits - 1, 0),
			total_spent  = GREATEST(total_spent - $2, 0),
			updated_at = NOW()
		WHERE id = $1`, *row.CustomerID, row.Amount); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders SET loyalty_applied_at = NULL WHERE id = $1`, orderID); err != nil {
		return err
	}
	r.InvalidateCustomerMembershipCache(ctx, *row.CustomerID)
	return nil
}

// Pelanggan tenant = punya booking ATAU self-order (sales_orders) di tenant ini,
// alias/notes per tenant, atau dibuat tenant ini. $1 = tenant_id.
// Dipecah SELECT / FROM karena c.* sudah punya kolom total_spent & last_visit
// → alias di subquery jadi ambigu; urut & filter pakai ekspresi lengkap.
const customerListSelectSQL = `
		SELECT
			c.*,
			(SELECT n.name FROM customer_tenant_names n WHERE n.customer_id = c.id AND n.tenant_id = $1) AS tenant_alias,
			(SELECT n.notes FROM customer_tenant_names n WHERE n.customer_id = c.id AND n.tenant_id = $1) AS tenant_notes,
			CASE WHEN c.last_login_at IS NULL AND COALESCE(c.password, '') = '' AND COALESCE(c.google_subject, '') = ''
				AND NOT EXISTS (SELECT 1 FROM bookings xb WHERE xb.customer_id = c.id AND xb.tenant_id <> $1)
				AND NOT EXISTS (SELECT 1 FROM sales_orders xs WHERE xs.customer_id = c.id AND xs.tenant_id <> $1)
			THEN 'global' ELSE 'tenant' END AS name_scope,
			COALESCE(bstats.total_visits, 0) + COALESCE(ostats.total_visits, 0) AS total_visits,
			(COALESCE(bstats.total_spent, 0) + COALESCE(ostats.total_spent, 0))::bigint AS total_spent,
			NULLIF(GREATEST(
				COALESCE(bstats.last_visit, 'epoch'::timestamptz),
				COALESCE(ostats.last_visit, 'epoch'::timestamptz)
			), 'epoch'::timestamptz) AS last_visit`

const customerListFromSQL = `		FROM customers c
		LEFT JOIN LATERAL (
			SELECT
				COUNT(*) FILTER (WHERE b.status IN ('confirmed', 'pending', 'active', 'ongoing', 'completed')) AS total_visits,
				COALESCE(SUM(CASE WHEN b.payment_status IN ('settled', 'partial_paid', 'paid') THEN b.grand_total ELSE 0 END), 0) AS total_spent,
				MAX(b.end_time) FILTER (WHERE b.status IN ('completed', 'active', 'ongoing', 'confirmed', 'pending')) AS last_visit
			FROM bookings b
			WHERE b.customer_id = c.id AND b.tenant_id = $1
		) bstats ON TRUE
		LEFT JOIN LATERAL (
			SELECT
				COUNT(*) FILTER (WHERE so.status <> 'cancelled') AS total_visits,
				COALESCE(SUM(CASE WHEN so.payment_status IN ('settled', 'partial_paid', 'paid') THEN so.grand_total ELSE 0 END), 0) AS total_spent,
				MAX(COALESCE(so.completed_at, so.created_at)) FILTER (WHERE so.status <> 'cancelled') AS last_visit
			FROM sales_orders so
			WHERE so.customer_id = c.id AND so.tenant_id = $1
		) ostats ON TRUE
		WHERE EXISTS (
			SELECT 1 FROM bookings b WHERE b.customer_id = c.id AND b.tenant_id = $1
		) OR EXISTS (
			SELECT 1 FROM sales_orders so WHERE so.customer_id = c.id AND so.tenant_id = $1
		) OR EXISTS (
			SELECT 1 FROM customer_tenant_names ctn WHERE ctn.customer_id = c.id AND ctn.tenant_id = $1
		) OR c.tenant_id = $1`

const (
	custSpentExpr     = `(COALESCE(bstats.total_spent, 0) + COALESCE(ostats.total_spent, 0))`
	custLastExpr      = `NULLIF(GREATEST(COALESCE(bstats.last_visit, 'epoch'::timestamptz), COALESCE(ostats.last_visit, 'epoch'::timestamptz)), 'epoch'::timestamptz)`
	customerListOrder = ` ORDER BY ` + custSpentExpr + ` DESC, c.updated_at DESC`
)

// CustomerListMaxRows - batas aman GET /customers tanpa pagination (klien lama).
const CustomerListMaxRows = 2000

func (r *Repository) FindByTenant(ctx context.Context, tenantID uuid.UUID) ([]Customer, error) {
	var customers []Customer
	cacheKey := fmt.Sprintf("customer:tenant:%s", tenantID.String())
	if r.cacheGet(ctx, cacheKey, &customers) {
		return customers, nil
	}
	query := customerListSelectSQL + customerListFromSQL + customerListOrder + fmt.Sprintf(` LIMIT %d`, CustomerListMaxRows)
	err := r.db.SelectContext(ctx, &customers, query, tenantID)
	for i := range customers {
		customers[i].ApplyTenantAlias()
	}
	if err == nil {
		r.cacheSet(ctx, cacheKey, customers, 5*time.Minute)
	}
	return customers, err
}

// CustomerPageSummary - ringkasan seluruh pelanggan tenant (bukan per halaman).
type CustomerPageSummary struct {
	Total      int   `db:"total" json:"total"`
	Active30d  int   `db:"active_30d" json:"active_30d"`
	TotalSpent int64 `db:"total_spent" json:"total_spent"`
}

// FindByTenantPage - satu halaman pelanggan + total hasil pencarian + ringkasan.
// [q] mencari nama (global/alias), telepon, email.
func (r *Repository) FindByTenantPage(ctx context.Context, tenantID uuid.UUID, q, sort string, limit, offset int) ([]Customer, int, CustomerPageSummary, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	// customerListFromSQL diakhiri WHERE (...) OR ... → bungkus agar AND aman.
	from := customerListFromSQL
	args := []any{tenantID}
	search := ""
	if t := strings.TrimSpace(q); t != "" {
		args = append(args, "%"+t+"%")
		search = ` AND (c.name ILIKE $2 OR c.phone ILIKE $2 OR COALESCE(c.email,'') ILIKE $2
			OR EXISTS (SELECT 1 FROM customer_tenant_names n WHERE n.customer_id = c.id AND n.tenant_id = $1 AND n.name ILIKE $2)`
		// Nomor: cocokkan digit saja, abaikan awalan 0/62 (0812… = 62812…).
		digits := strings.Map(func(r rune) rune {
			if r >= '0' && r <= '9' {
				return r
			}
			return -1
		}, t)
		digits = strings.TrimPrefix(digits, "62")
		digits = strings.TrimPrefix(digits, "0")
		if len(digits) >= 3 {
			args = append(args, "%"+digits+"%")
			search += ` OR regexp_replace(COALESCE(c.phone,''), '\D', '', 'g') LIKE $3`
		}
		search += `)`
	}
	order := customerListOrder
	switch sort {
	case "frequent":
		order = ` ORDER BY (COALESCE(bstats.total_visits, 0) + COALESCE(ostats.total_visits, 0)) DESC, ` + custLastExpr + ` DESC NULLS LAST, c.name ASC`
	case "recent":
		order = ` ORDER BY ` + custLastExpr + ` DESC NULLS LAST, c.name ASC`
	case "name":
		order = ` ORDER BY LOWER(COALESCE((SELECT n.name FROM customer_tenant_names n WHERE n.customer_id = c.id AND n.tenant_id = $1), c.name)) ASC`
	}
	var sum CustomerPageSummary
	if err := r.db.GetContext(ctx, &sum, `SELECT COUNT(*) AS total,
			COUNT(*) FILTER (WHERE lv >= NOW() - INTERVAL '30 days') AS active_30d,
			COALESCE(SUM(ts),0)::bigint AS total_spent
		FROM (SELECT `+custSpentExpr+` AS ts, `+custLastExpr+` AS lv `+from+`) x`, tenantID); err != nil {
		return nil, 0, sum, err
	}
	total := sum.Total
	if search != "" {
		if err := r.db.GetContext(ctx, &total, `SELECT COUNT(*) FROM (SELECT c.id `+wrapWhere(from)+search+`) x`, args...); err != nil {
			return nil, 0, sum, err
		}
	}
	var customers []Customer
	query := customerListSelectSQL + wrapWhere(from) + search + order + fmt.Sprintf(` LIMIT %d OFFSET %d`, limit, offset)
	if err := r.db.SelectContext(ctx, &customers, query, args...); err != nil {
		return nil, 0, sum, err
	}
	for i := range customers {
		customers[i].ApplyTenantAlias()
	}
	return customers, total, sum, nil
}

// wrapWhere mengurung kondisi WHERE terakhir (gabungan OR) agar bisa di-AND-kan.
// wrapWhere membungkus WHERE terluar (paling dangkal kedalaman kurung) dgn
// kurung agar "AND <cari>" berlaku ke SELURUH syarat. Dulu memakai LastIndex
// → kena WHERE di subquery terakhir sehingga pencarian bocor (OR precedence).
func wrapWhere(from string) string {
	depth, i := 0, -1
	for k := 0; k < len(from); k++ {
		switch from[k] {
		case '(':
			depth++
		case ')':
			depth--
		}
		if depth == 0 && strings.HasPrefix(from[k:], "WHERE ") {
			i = k
		}
	}
	if i < 0 {
		return from
	}
	return from[:i] + "WHERE (" + from[i+len("WHERE "):] + ")"
}

// SegmentCustomer = baris ringkas hasil segmentasi CRM (Fase 3).
type SegmentCustomer struct {
	ID        uuid.UUID  `db:"id" json:"id"`
	Name      string     `db:"name" json:"name"`
	Phone     string     `db:"phone" json:"phone"`
	BirthDate *time.Time `db:"birth_date" json:"birth_date,omitempty"`
	Visits    int        `db:"visits" json:"visits"`
	Spent     int64      `db:"spent" json:"spent"`
	LastVisit *time.Time `db:"last_visit" json:"last_visit,omitempty"`
}

// segmentFilter memetakan tipe segmen → klausa WHERE (RFM sederhana, per-tenant).
// $3 = lapsedDays (dipakai hanya oleh 'lapsed').
func segmentFilter(segType string) string {
	switch segType {
	case "lapsed": // pernah transaksi tapi tak kembali > N hari
		return "q.last_visit IS NOT NULL AND q.last_visit < NOW() - make_interval(days => $3)"
	case "vip": // pelanggan bernilai tinggi (banyak kunjungan di tenant ini)
		return "q.visits >= 10"
	case "loyal": // repeat aktif
		return "q.visits >= 3 AND (q.last_visit IS NULL OR q.last_visit >= NOW() - interval '60 days')"
	case "new": // baru sekali transaksi
		return "q.visits <= 1"
	case "birthday": // ulang tahun bulan ini
		return "q.birth_date IS NOT NULL AND EXTRACT(MONTH FROM q.birth_date) = EXTRACT(MONTH FROM NOW())"
	default:
		return "TRUE"
	}
}

// SegmentByTenant mengembalikan pelanggan tenant yang cocok segmen RFM. Visits/
// spent/last_visit dihitung per-tenant dari bookings + sales_orders (bukan angka
// global di customers). Gate plan diterapkan di route.
func (r *Repository) SegmentByTenant(ctx context.Context, tenantID uuid.UUID, segType string, lapsedDays, limit int) ([]SegmentCustomer, error) {
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	if lapsedDays <= 0 {
		lapsedDays = 30
	}
	rows := []SegmentCustomer{}
	query := `
		SELECT * FROM (
			SELECT c.id, c.name, c.phone, c.birth_date,
				COALESCE(b.visits, 0) + COALESCE(o.visits, 0) AS visits,
				(COALESCE(b.spent, 0) + COALESCE(o.spent, 0))::bigint AS spent,
				NULLIF(GREATEST(
					COALESCE(b.last_visit, 'epoch'::timestamptz),
					COALESCE(o.last_visit, 'epoch'::timestamptz)
				), 'epoch'::timestamptz) AS last_visit
			FROM customers c
			LEFT JOIN LATERAL (
				-- Visit = kunjungan nyata (hadir/berjalan/selesai), BUKAN booking
				-- 'pending'/'confirmed' yang belum terjadi. Selaras dgn spent (paid)
				-- agar recency/frequency tak tercemar aktivitas belum-terpakai.
				SELECT COUNT(*) FILTER (WHERE bk.status IN ('completed','active','ongoing')) AS visits,
					COALESCE(SUM(CASE WHEN bk.payment_status IN ('settled','partial_paid','paid') THEN bk.grand_total ELSE 0 END), 0) AS spent,
					MAX(bk.end_time) FILTER (WHERE bk.status IN ('completed','active','ongoing')) AS last_visit
				FROM bookings bk WHERE bk.customer_id = c.id AND bk.tenant_id = $1
			) b ON TRUE
			LEFT JOIN LATERAL (
				-- Visit = order yang benar-benar dibayar (bukan bon terbuka/belum
				-- bayar yang status<>cancelled), biar win-back/lapsed akurat.
				SELECT COUNT(*) FILTER (WHERE so.payment_status IN ('settled','partial_paid','paid')) AS visits,
					COALESCE(SUM(CASE WHEN so.payment_status IN ('settled','partial_paid','paid') THEN so.grand_total ELSE 0 END), 0) AS spent,
					MAX(COALESCE(so.completed_at, so.created_at)) FILTER (WHERE so.payment_status IN ('settled','partial_paid','paid')) AS last_visit
				FROM sales_orders so WHERE so.customer_id = c.id AND so.tenant_id = $1
			) o ON TRUE
			WHERE EXISTS (SELECT 1 FROM bookings bk WHERE bk.customer_id = c.id AND bk.tenant_id = $1)
			   OR EXISTS (SELECT 1 FROM sales_orders so WHERE so.customer_id = c.id AND so.tenant_id = $1)
		) q
		WHERE (` + segmentFilter(segType) + `)
		  -- Hormati opt-out marketing: jangan munculkan pelanggan yg sudah
		  -- berhenti berlangganan WA (via kontak WA tenant). Match nomor pada 9
		  -- digit terakhir agar tahan beda format (08.. vs 62..). NOT EXISTS aman
		  -- bila tenant belum punya akun/kontak WA.
		  AND NOT EXISTS (
		    SELECT 1 FROM whatsapp_contacts wc
		    JOIN whatsapp_accounts wacc ON wacc.id = wc.account_id
		    WHERE wacc.owner_type = 'tenant' AND wacc.owner_id = $1
		      AND wc.marketing_opt_out = TRUE
		      AND q.phone IS NOT NULL AND q.phone <> ''
		      AND right(regexp_replace(wc.wa_phone, '\D', '', 'g'), 9)
		          = right(regexp_replace(q.phone, '\D', '', 'g'), 9)
		  )
		ORDER BY q.last_visit DESC NULLS LAST
		LIMIT $2`
	args := []any{tenantID, limit}
	if segType == "lapsed" {
		args = append(args, lapsedDays) // $3
	}
	err := r.db.SelectContext(ctx, &rows, query, args...)
	return rows, err
}

func (r *Repository) FindByID(ctx context.Context, id uuid.UUID) (*Customer, error) {
	var c Customer
	query := `
		SELECT
			c.*,
			COALESCE(bstats.total_visits, 0) + COALESCE(ostats.total_visits, 0) AS total_visits,
			(COALESCE(bstats.total_spent, 0) + COALESCE(ostats.total_spent, 0))::bigint AS total_spent,
			NULLIF(GREATEST(
				COALESCE(bstats.last_visit, 'epoch'::timestamptz),
				COALESCE(ostats.last_visit, 'epoch'::timestamptz)
			), 'epoch'::timestamptz) AS last_visit
		FROM customers c
		LEFT JOIN LATERAL (
			SELECT
				COUNT(*) FILTER (WHERE b.status IN ('confirmed', 'pending', 'active', 'ongoing', 'completed')) AS total_visits,
				COALESCE(SUM(CASE WHEN b.payment_status IN ('settled', 'partial_paid', 'paid') THEN b.grand_total ELSE 0 END), 0) AS total_spent,
				MAX(b.end_time) FILTER (WHERE b.status IN ('completed', 'active', 'ongoing', 'confirmed', 'pending')) AS last_visit
			FROM bookings b
			WHERE b.customer_id = c.id
		) bstats ON TRUE
		LEFT JOIN LATERAL (
			SELECT
				COUNT(*) FILTER (WHERE so.status <> 'cancelled') AS total_visits,
				COALESCE(SUM(CASE WHEN so.payment_status IN ('settled', 'partial_paid', 'paid') THEN so.grand_total ELSE 0 END), 0) AS total_spent,
				MAX(COALESCE(so.completed_at, so.created_at)) FILTER (WHERE so.status <> 'cancelled') AS last_visit
			FROM sales_orders so
			WHERE so.customer_id = c.id
		) ostats ON TRUE
		WHERE c.id = $1
		LIMIT 1`
	err := r.db.GetContext(ctx, &c, query, id)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, wrapCustomerRepoErr("repo: gagal cari customer by id", err)
	}
	return &c, nil
}

func (r *Repository) FindByIDForTenant(ctx context.Context, id, tenantID uuid.UUID) (*Customer, error) {
	var c Customer
	query := `
		SELECT
			c.*,
			(SELECT n.name FROM customer_tenant_names n WHERE n.customer_id = c.id AND n.tenant_id = $2) AS tenant_alias,
			(SELECT n.notes FROM customer_tenant_names n WHERE n.customer_id = c.id AND n.tenant_id = $2) AS tenant_notes,
			CASE WHEN c.last_login_at IS NULL AND COALESCE(c.password, '') = '' AND COALESCE(c.google_subject, '') = ''
				AND NOT EXISTS (SELECT 1 FROM bookings xb WHERE xb.customer_id = c.id AND xb.tenant_id <> $2)
				AND NOT EXISTS (SELECT 1 FROM sales_orders xs WHERE xs.customer_id = c.id AND xs.tenant_id <> $2)
			THEN 'global' ELSE 'tenant' END AS name_scope,
			COALESCE(bstats.total_visits, 0) + COALESCE(ostats.total_visits, 0) AS total_visits,
			(COALESCE(bstats.total_spent, 0) + COALESCE(ostats.total_spent, 0))::bigint AS total_spent,
			NULLIF(GREATEST(
				COALESCE(bstats.last_visit, 'epoch'::timestamptz),
				COALESCE(ostats.last_visit, 'epoch'::timestamptz)
			), 'epoch'::timestamptz) AS last_visit
		FROM customers c
		LEFT JOIN LATERAL (
			SELECT
				COUNT(*) FILTER (WHERE b.status IN ('confirmed', 'pending', 'active', 'ongoing', 'completed')) AS total_visits,
				COALESCE(SUM(CASE WHEN b.payment_status IN ('settled', 'partial_paid', 'paid') THEN b.grand_total ELSE 0 END), 0) AS total_spent,
				MAX(b.end_time) FILTER (WHERE b.status IN ('completed', 'active', 'ongoing', 'confirmed', 'pending')) AS last_visit
			FROM bookings b
			WHERE b.customer_id = c.id AND b.tenant_id = $2
		) bstats ON TRUE
		LEFT JOIN LATERAL (
			SELECT
				COUNT(*) FILTER (WHERE so.status <> 'cancelled') AS total_visits,
				COALESCE(SUM(CASE WHEN so.payment_status IN ('settled', 'partial_paid', 'paid') THEN so.grand_total ELSE 0 END), 0) AS total_spent,
				MAX(COALESCE(so.completed_at, so.created_at)) FILTER (WHERE so.status <> 'cancelled') AS last_visit
			FROM sales_orders so
			WHERE so.customer_id = c.id AND so.tenant_id = $2
		) ostats ON TRUE
		WHERE c.id = $1
		LIMIT 1`
	err := r.db.GetContext(ctx, &c, query, id, tenantID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, wrapCustomerRepoErr("repo: gagal cari customer by id tenant", err)
	}
	c.ApplyTenantAlias()
	return &c, nil
}

func (r *Repository) GetActiveBookings(ctx context.Context, customerID uuid.UUID, limit int) ([]RecentHistoryDTO, error) {
	var bookings []RecentHistoryDTO
	query := `
		SELECT 
			'booking' as kind, b.id, b.tenant_id, t.name as tenant_name, t.slug as tenant_slug,
			res.name as resource, b.start_time as date, b.end_time as end_date,
			b.grand_total, b.deposit_amount, b.paid_amount,
			-- Sisa nyata utk customer = total − dibayar (balance_due kolom = total − max(dibayar, DP)).
			CASE WHEN COALESCE(b.payment_status, '') = 'settled' THEN 0 ELSE GREATEST(COALESCE(b.grand_total, 0) - COALESCE(b.paid_amount, 0), 0) END AS balance_due,
			b.status, b.payment_status, b.payment_method,
			COALESCE((SELECT SUM(price_at_booking) FROM booking_options WHERE booking_id = b.id), 0) +
			COALESCE((SELECT SUM(price_at_purchase * quantity) FROM order_items WHERE booking_id = b.id), 0) as total_spent
		FROM bookings b
		JOIN resources res ON b.resource_id = res.id
		JOIN tenants t ON t.id = b.tenant_id
		WHERE b.customer_id = $1
			AND (
				b.status IN ('confirmed', 'pending', 'active', 'ongoing')
				OR (
					b.status = 'completed'
					AND (
						COALESCE(b.balance_due, 0) > 0
						OR COALESCE(b.payment_status, '') IN ('pending', 'partial_paid', 'unpaid', 'failed', 'expired')
					)
				)
			)
		ORDER BY b.start_time ASC`
	args := []any{customerID}
	if limit > 0 {
		query += ` LIMIT $2`
		args = append(args, limit)
	}
	err := r.db.SelectContext(ctx, &bookings, query, args...)
	return bookings, err
}

func (r *Repository) GetPastHistory(ctx context.Context, customerID uuid.UUID, limit int) ([]RecentHistoryDTO, error) {
	var history []RecentHistoryDTO
	query := `
		SELECT 
			'booking' as kind, b.id, b.tenant_id, t.name as tenant_name, t.slug as tenant_slug,
			res.name as resource, b.start_time as date, b.end_time as end_date,
			b.grand_total, b.deposit_amount, b.paid_amount,
			-- Sisa nyata utk customer = total − dibayar (balance_due kolom = total − max(dibayar, DP)).
			CASE WHEN COALESCE(b.payment_status, '') = 'settled' THEN 0 ELSE GREATEST(COALESCE(b.grand_total, 0) - COALESCE(b.paid_amount, 0), 0) END AS balance_due,
			b.status, b.payment_status, b.payment_method,
			COALESCE((SELECT SUM(price_at_booking) FROM booking_options WHERE booking_id = b.id), 0) +
			COALESCE((SELECT SUM(price_at_purchase * quantity) FROM order_items WHERE booking_id = b.id), 0) as total_spent
		FROM bookings b
		JOIN resources res ON b.resource_id = res.id
		JOIN tenants t ON t.id = b.tenant_id
		WHERE b.customer_id = $1
			AND (
				b.status = 'cancelled'
				OR (
					b.status = 'completed'
					AND (
						COALESCE(b.balance_due, 0) <= 0
						OR COALESCE(b.payment_status, '') IN ('settled', 'paid')
					)
				)
			)
		ORDER BY b.start_time DESC LIMIT $2`
	err := r.db.SelectContext(ctx, &history, query, customerID, limit)
	return history, err
}

// GetTransactionHistory - riwayat booking customer DALAM SATU tenant (admin view).
// Wajib difilter tenant_id agar tidak bocor lintas-workspace.
func (r *Repository) GetTransactionHistory(ctx context.Context, customerID, tenantID uuid.UUID, limit int) ([]RecentHistoryDTO, error) {
	var history []RecentHistoryDTO
	// Riwayat gabungan booking + order kasir (sales_orders). Sebelumnya hanya
	// booking, sehingga di tenant kasir (pos_only) riwayat pelanggan tampak
	// kosong walau ada order. Kolom kedua cabang harus identik untuk UNION.
	query := `
		SELECT * FROM (
			SELECT
				'booking' AS kind, b.id, b.tenant_id, t.name AS tenant_name, t.slug AS tenant_slug,
				res.name AS resource, b.start_time AS date, b.end_time AS end_date,
				COALESCE(b.grand_total, 0)::bigint AS grand_total,
				COALESCE(b.deposit_amount, 0)::bigint AS deposit_amount,
				COALESCE(b.paid_amount, 0)::bigint AS paid_amount,
				(CASE WHEN COALESCE(b.payment_status, '') = 'settled' THEN 0 ELSE GREATEST(COALESCE(b.grand_total, 0) - COALESCE(b.paid_amount, 0), 0) END)::bigint AS balance_due,
				COALESCE(b.status, '') AS status,
				COALESCE(b.payment_status, '') AS payment_status,
				COALESCE(b.payment_method, '') AS payment_method,
				(COALESCE((SELECT SUM(price_at_booking) FROM booking_options WHERE booking_id = b.id), 0) +
				 COALESCE((SELECT SUM(price_at_purchase * quantity) FROM order_items WHERE booking_id = b.id), 0))::bigint AS total_spent,
				''::text AS channel, ''::text AS table_label, ''::text AS fulfillment_status
			FROM bookings b
			JOIN resources res ON b.resource_id = res.id
			JOIN tenants t ON t.id = b.tenant_id
			WHERE b.customer_id = $1 AND b.tenant_id = $2
			  AND LOWER(COALESCE(b.status, '')) NOT IN ('cancelled', 'canceled', 'void', 'batal')
			UNION ALL
			SELECT
				'order' AS kind, so.id, so.tenant_id, t.name AS tenant_name, t.slug AS tenant_slug,
				COALESCE(res.name, '') AS resource, so.created_at AS date, so.completed_at AS end_date,
				COALESCE(so.grand_total, 0)::bigint AS grand_total,
				0::bigint AS deposit_amount,
				COALESCE(so.paid_amount, 0)::bigint AS paid_amount,
				COALESCE(so.balance_due, 0)::bigint AS balance_due,
				COALESCE(so.status, '') AS status,
				COALESCE(so.payment_status, '') AS payment_status,
				COALESCE(so.payment_method, '') AS payment_method,
				COALESCE(so.grand_total, 0)::bigint AS total_spent,
				COALESCE(so.channel, '') AS channel,
				COALESCE(so.table_label, '') AS table_label,
				CASE
					WHEN COALESCE(so.channel, '') IN ('dinein', 'takeaway')
						AND COALESCE(NULLIF(BTRIM(t.self_order_payment_timing), ''), 'pay_first') = 'pay_first'
						AND COALESCE(so.fulfillment_status, 'placed') = 'placed'
						AND COALESCE(so.paid_amount, 0) <= 0
						AND COALESCE(so.payment_status, '') NOT IN ('settled', 'paid', 'partial_paid')
						THEN 'awaiting_payment'
					ELSE COALESCE(so.fulfillment_status, '')
				END AS fulfillment_status
			FROM sales_orders so
			LEFT JOIN resources res ON so.resource_id = res.id
			JOIN tenants t ON t.id = so.tenant_id
			WHERE so.customer_id = $1 AND so.tenant_id = $2
			  AND LOWER(COALESCE(so.status, '')) NOT IN ('cancelled', 'canceled', 'void', 'batal')
		) h
		ORDER BY h.date DESC
		LIMIT $3`
	err := r.db.SelectContext(ctx, &history, query, customerID, tenantID, limit)
	return history, err
}

func (r *Repository) GetActiveOrders(ctx context.Context, customerID uuid.UUID, limit int) ([]RecentHistoryDTO, error) {
	var orders []RecentHistoryDTO
	query := `
		SELECT
			'order' as kind, so.id, so.tenant_id, t.name as tenant_name, t.slug as tenant_slug,
			COALESCE(res.name, '') as resource, so.created_at as date, so.completed_at as end_date,
			COALESCE(so.grand_total, 0)::bigint as grand_total,
			0::bigint as deposit_amount,
			COALESCE(so.grand_total, 0)::bigint as total_spent,
			COALESCE(so.paid_amount, 0)::bigint as paid_amount,
			COALESCE(so.balance_due, 0)::bigint as balance_due,
			so.status, so.payment_status, so.payment_method,
			COALESCE(so.channel, '') as channel,
			COALESCE(so.table_label, '') as table_label,
			CASE
				WHEN COALESCE(so.channel, '') IN ('dinein', 'takeaway')
					AND COALESCE(NULLIF(BTRIM(t.self_order_payment_timing), ''), 'pay_first') = 'pay_first'
					AND COALESCE(so.fulfillment_status, 'placed') = 'placed'
					AND COALESCE(so.paid_amount, 0) <= 0
					AND COALESCE(so.payment_status, '') NOT IN ('settled', 'paid', 'partial_paid')
					THEN 'awaiting_payment'
				ELSE COALESCE(so.fulfillment_status, '')
			END as fulfillment_status
		FROM sales_orders so
		LEFT JOIN resources res ON so.resource_id = res.id
		JOIN tenants t ON t.id = so.tenant_id
		WHERE so.customer_id = $1
		  AND (
			COALESCE(so.status, '') IN ('open', 'pending_payment', 'paid')
			OR (
				COALESCE(so.status, '') = 'completed'
				AND (
					COALESCE(so.balance_due, 0) > 0
					OR COALESCE(so.payment_status, '') IN ('pending', 'partial_paid', 'unpaid', 'failed', 'expired', 'awaiting_verification')
				)
			)
		  )
		ORDER BY so.created_at DESC`
	args := []any{customerID}
	if limit > 0 {
		query += ` LIMIT $2`
		args = append(args, limit)
	}
	err := r.db.SelectContext(ctx, &orders, query, args...)
	return orders, err
}

func (r *Repository) GetPastOrders(ctx context.Context, customerID uuid.UUID, limit int) ([]RecentHistoryDTO, error) {
	var orders []RecentHistoryDTO
	query := `
		SELECT
			'order' as kind, so.id, so.tenant_id, t.name as tenant_name, t.slug as tenant_slug,
			COALESCE(res.name, '') as resource, so.created_at as date, so.completed_at as end_date,
			COALESCE(so.grand_total, 0)::bigint as grand_total,
			0::bigint as deposit_amount,
			COALESCE(so.grand_total, 0)::bigint as total_spent,
			COALESCE(so.paid_amount, 0)::bigint as paid_amount,
			COALESCE(so.balance_due, 0)::bigint as balance_due,
			so.status, so.payment_status, so.payment_method,
			COALESCE(so.channel, '') as channel,
			COALESCE(so.table_label, '') as table_label,
			CASE
				WHEN COALESCE(so.channel, '') IN ('dinein', 'takeaway')
					AND COALESCE(NULLIF(BTRIM(t.self_order_payment_timing), ''), 'pay_first') = 'pay_first'
					AND COALESCE(so.fulfillment_status, 'placed') = 'placed'
					AND COALESCE(so.paid_amount, 0) <= 0
					AND COALESCE(so.payment_status, '') NOT IN ('settled', 'paid', 'partial_paid')
					THEN 'awaiting_payment'
				ELSE COALESCE(so.fulfillment_status, '')
			END as fulfillment_status
		FROM sales_orders so
		LEFT JOIN resources res ON so.resource_id = res.id
		JOIN tenants t ON t.id = so.tenant_id
		WHERE so.customer_id = $1
		  AND (
			COALESCE(so.status, '') = 'cancelled'
			OR (
				COALESCE(so.status, '') = 'completed'
				AND (
					COALESCE(so.balance_due, 0) <= 0
					OR COALESCE(so.payment_status, '') IN ('settled', 'paid')
				)
			)
		  )
		ORDER BY so.created_at DESC
		LIMIT $2`
	err := r.db.SelectContext(ctx, &orders, query, customerID, limit)
	return orders, err
}

func wrapCustomerRepoErr(prefix string, err error) error {
	var pqErr *pq.Error
	if errors.As(err, &pqErr) && pqErr.Code == "42P01" {
		return fmt.Errorf("%s: tabel customers belum tersedia; jalankan migrasi database terlebih dahulu: %w", prefix, err)
	}
	return fmt.Errorf("%s: %w", prefix, err)
}

// HasBusiness: customer ini juga pemilik/staf bisnis di Bookinaja (dicocokkan
// lewat email ke users per-tenant). Dipakai utk menyembunyikan ajakan
// "coba Bookinaja untuk bisnismu" di profil customer.
func (r *Repository) HasBusiness(ctx context.Context, customerID string) bool {
	var ok bool
	_ = r.db.GetContext(ctx, &ok, `
		SELECT EXISTS (
			SELECT 1 FROM customers c
			JOIN users u ON lower(u.email) = lower(c.email)
			WHERE c.id = $1 AND COALESCE(c.email, '') <> ''
		)`, customerID)
	return ok
}

// MyPlace = bisnis yang pernah dibooking/dipesan customer ("Tempat langgananmu").
type MyPlace struct {
	TenantID         string  `db:"tenant_id" json:"tenant_id"`
	Slug             string  `db:"slug" json:"slug"`
	Name             string  `db:"name" json:"name"`
	LogoURL          *string `db:"logo_url" json:"logo_url,omitempty"`
	BannerURL        *string `db:"banner_url" json:"banner_url,omitempty"`
	BusinessCategory *string `db:"business_category" json:"business_category,omitempty"`
	City             *string `db:"city" json:"city,omitempty"`
	Tagline          *string `db:"tagline" json:"tagline,omitempty"`
	BrandColor       *string `db:"brand_color" json:"brand_color,omitempty"`
	Visits           int     `db:"visits" json:"visits"`
	LastAt           string  `db:"last_at" json:"last_at"`
}

// MyPlaces: tenant terbit yang pernah dibooking/dipesan customer, TERMASUK yang
// tidak tampil di Jelajah (unlisted) - customer sudah punya hubungan dengannya.
func (r *Repository) MyPlaces(ctx context.Context, customerID string) ([]MyPlace, error) {
	rows := []MyPlace{}
	err := r.db.SelectContext(ctx, &rows, `
		WITH v AS (
			SELECT tenant_id, created_at FROM bookings WHERE customer_id = $1
			UNION ALL
			SELECT tenant_id, created_at FROM sales_orders WHERE customer_id = $1
		)
		SELECT t.id::text AS tenant_id, t.slug, t.name, t.logo_url, t.banner_url,
		       t.business_category, t.city,
		       NULLIF(COALESCE(NULLIF(t.slogan, ''), t.tagline), '') AS tagline,
		       NULLIF(COALESCE(NULLIF(t.landing_theme_config->>'primary_color', ''), t.primary_color), '') AS brand_color,
		       COUNT(*)::int AS visits,
		       to_char(MAX(v.created_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_at
		FROM v JOIN tenants t ON t.id = v.tenant_id
		WHERE COALESCE(t.is_published, false)
		GROUP BY t.id
		ORDER BY MAX(v.created_at) DESC
		LIMIT 12`, customerID)
	return rows, err
}

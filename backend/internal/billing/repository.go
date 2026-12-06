package billing

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"github.com/helwiza/backend/internal/platform/paymethods"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/access"
	"github.com/helwiza/backend/internal/platform/bookingslot"
	"github.com/jmoiron/sqlx"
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

func reservationPublicBookingCacheKey(token uuid.UUID) string {
	return fmt.Sprintf("reservation:booking:public:%s", token.String())
}

func reservationCustomerBookingCacheKey(bookingID, customerID uuid.UUID) string {
	return fmt.Sprintf("reservation:booking:customer:%s:%s", bookingID.String(), customerID.String())
}

func reservationAdminBookingCacheKey(bookingID, tenantID uuid.UUID) string {
	return fmt.Sprintf("reservation:booking:admin:%s:%s", bookingID.String(), tenantID.String())
}

func reservationActiveSessionsCacheKey(tenantID uuid.UUID) string {
	return fmt.Sprintf("reservation:booking:active:%s", tenantID.String())
}

func reservationTenantBookingsCacheKey(tenantID uuid.UUID, status string) string {
	status = strings.ToLower(strings.TrimSpace(status))
	if status == "" {
		status = "all"
	}
	return fmt.Sprintf("reservation:booking:list:%s:%s", tenantID.String(), status)
}

func (r *Repository) getPlanFeatureMatrixCacheKey() string {
	return "platform:plan-features:v1"
}

func (r *Repository) InvalidateReservationBookingCache(ctx context.Context, bookingID uuid.UUID) {
	if r.rdb == nil {
		return
	}

	type bookingCacheRow struct {
		ID          uuid.UUID  `db:"id"`
		TenantID    uuid.UUID  `db:"tenant_id"`
		CustomerID  *uuid.UUID `db:"customer_id"`
		AccessToken uuid.UUID  `db:"access_token"`
		Status      string     `db:"status"`
	}

	var row bookingCacheRow
	if err := r.db.GetContext(ctx, &row, `
		SELECT id, tenant_id, customer_id, access_token, status
		FROM bookings
		WHERE id = $1
		LIMIT 1`, bookingID); err != nil {
		return
	}

	keys := []string{
		reservationAdminBookingCacheKey(row.ID, row.TenantID),
		reservationActiveSessionsCacheKey(row.TenantID),
		reservationTenantBookingsCacheKey(row.TenantID, ""),
		reservationTenantBookingsCacheKey(row.TenantID, row.Status),
	}
	if row.AccessToken != uuid.Nil {
		keys = append(keys, reservationPublicBookingCacheKey(row.AccessToken))
	}
	if row.CustomerID != nil && *row.CustomerID != uuid.Nil {
		keys = append(keys, reservationCustomerBookingCacheKey(row.ID, *row.CustomerID))
	}
	_ = r.rdb.Del(ctx, keys...).Err()
}

func (r *Repository) CreateOrder(ctx context.Context, exec sqlx.ExtContext, order BillingOrder) error {
	_, err := exec.ExecContext(ctx, `
		INSERT INTO billing_orders (
			tenant_id, order_id, plan, billing_interval, amount, currency, status, midtrans_raw, updated_at
		) VALUES (
			$1,$2,$3,$4,$5,$6,$7,$8,NOW()
		)`,
		order.TenantID, order.OrderID, order.Plan, order.BillingInterval, order.Amount, order.Currency, order.Status, order.MidtransRaw,
	)
	return err
}

func (r *Repository) GetOrderByOrderID(ctx context.Context, orderID string) (BillingOrder, error) {
	var o BillingOrder
	err := r.db.GetContext(ctx, &o, `SELECT * FROM billing_orders WHERE order_id = $1 LIMIT 1`, orderID)
	return o, err
}

// ExpireStalePendingOrders menandai order langganan 'pending' yang sudah lewat
// TTL sebagai 'expired' agar riwayat tak penuh tagihan menggantung.
func (r *Repository) ExpireStalePendingOrders(ctx context.Context, exec sqlx.ExtContext, tenantID uuid.UUID, olderThan time.Duration) error {
	cutoff := time.Now().UTC().Add(-olderThan)
	_, err := exec.ExecContext(ctx, `
		UPDATE billing_orders
		SET status = 'expired', updated_at = NOW()
		WHERE tenant_id = $1 AND status = 'pending' AND created_at < $2`, tenantID, cutoff)
	return err
}

// FindReusablePendingOrder mencari order langganan pending yang masih segar &
// identik (plan/interval/amount) agar checkout berulang memakai ulang invoice
// yang sama alih-alih membuat tagihan baru (cegah orphan menumpuk).
func (r *Repository) FindReusablePendingOrder(ctx context.Context, exec sqlx.ExtContext, tenantID uuid.UUID, plan, interval string, amount int64, freshWithin time.Duration) (*BillingOrder, error) {
	cutoff := time.Now().UTC().Add(-freshWithin)
	var o BillingOrder
	err := sqlx.GetContext(ctx, exec, &o, `
		SELECT *
		FROM billing_orders
		WHERE tenant_id = $1
		  AND status = 'pending'
		  AND plan = $2
		  AND billing_interval = $3
		  AND amount = $4
		  AND created_at >= $5
		ORDER BY created_at DESC
		LIMIT 1`, tenantID, plan, interval, amount, cutoff)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &o, nil
}

func (r *Repository) ListOrdersByTenant(ctx context.Context, tenantID uuid.UUID, limit int) ([]BillingOrder, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}

	var orders []BillingOrder
	err := r.db.SelectContext(ctx, &orders, `
		SELECT *
		FROM billing_orders
		WHERE tenant_id = $1
		ORDER BY created_at DESC
		LIMIT $2`,
		tenantID, limit,
	)
	return orders, err
}

func (r *Repository) GetSubscriptionInfo(ctx context.Context, tenantID uuid.UUID) (SubscriptionInfo, error) {
	var info SubscriptionInfo
	info.TenantID = tenantID

	type row struct {
		Plan   string     `db:"plan"`
		Status string     `db:"subscription_status"`
		Start  *time.Time `db:"subscription_current_period_start"`
		End    *time.Time `db:"subscription_current_period_end"`
		LTD    bool       `db:"lifetime_deal"`
	}
	var rrow row
	err := r.db.GetContext(ctx, &rrow, `
		SELECT plan, subscription_status, subscription_current_period_start, subscription_current_period_end,
		       COALESCE(lifetime_deal, false) AS lifetime_deal
		FROM tenants
		WHERE id = $1
		LIMIT 1`, tenantID,
	)
	if err != nil {
		return SubscriptionInfo{}, err
	}
	info.Plan = rrow.Plan
	info.Status = rrow.Status
	info.CurrentPeriodStart = rrow.Start
	info.CurrentPeriodEnd = rrow.End
	info.LifetimeDeal = rrow.LTD
	return info, nil
}

func (r *Repository) GetPlanFeatureMatrix(ctx context.Context) (map[string][]string, error) {
	if r.rdb != nil {
		if val, err := r.rdb.Get(ctx, r.getPlanFeatureMatrixCacheKey()).Result(); err == nil && strings.TrimSpace(val) != "" {
			var payload struct {
				Plans map[string][]string `json:"plans"`
			}
			if err := json.Unmarshal([]byte(val), &payload); err == nil {
				return access.NormalizePlanFeatureMatrix(payload.Plans), nil
			}
		}
	}

	var raw json.RawMessage
	err := r.db.GetContext(ctx, &raw, `
		SELECT value_json
		FROM platform_feature_settings
		WHERE key = 'plan_features'
		LIMIT 1`)
	if err == sql.ErrNoRows {
		return access.GetPlanFeatureMatrix(), nil
	}
	if err != nil {
		return nil, err
	}

	var payload struct {
		Plans map[string][]string `json:"plans"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, err
	}

	matrix := access.NormalizePlanFeatureMatrix(payload.Plans)
	if r.rdb != nil {
		if encoded, err := access.MarshalNormalizedPlanFeatureMatrix(matrix); err == nil {
			_ = r.rdb.Set(ctx, r.getPlanFeatureMatrixCacheKey(), encoded, 30*time.Minute).Err()
		}
	}
	return matrix, nil
}

func (r *Repository) ActivateSubscription(ctx context.Context, tenantID uuid.UUID, plan string, start time.Time, end time.Time) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE tenants
		SET plan = $2,
			subscription_status = 'active',
			subscription_current_period_start = $3,
			subscription_current_period_end = $4
		WHERE id = $1`,
		tenantID, plan, start, end,
	)
	return err
}

func (r *Repository) CreateReferralRewardIfEligible(ctx context.Context, exec sqlx.ExtContext, referredTenantID uuid.UUID, sourceOrderID string) error {
	var referrerID sql.NullString
	err := sqlx.GetContext(ctx, exec, &referrerID, `
		SELECT referred_by_tenant_id
		FROM tenants
		WHERE id = $1
		LIMIT 1`,
		referredTenantID,
	)
	if err != nil {
		return err
	}
	if !referrerID.Valid {
		return nil
	}
	referrerUUID, err := uuid.Parse(referrerID.String)
	if err != nil {
		return err
	}

	_, err = exec.ExecContext(ctx, `
		INSERT INTO referral_rewards (
			referrer_tenant_id, referred_tenant_id, source_order_id, reward_amount, status, available_at, metadata, created_at, updated_at
		) VALUES (
			$1, $2, $3, 100000, 'available', NOW(), jsonb_build_object('source', 'subscription_first_purchase'), NOW(), NOW()
		)
		ON CONFLICT (referred_tenant_id) DO NOTHING`,
		referrerUUID, referredTenantID, sourceOrderID,
	)
	return err
}

func (r *Repository) GetBookingForPayment(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID, tenantID uuid.UUID) (BookingPaymentSnapshot, error) {
	var booking BookingPaymentSnapshot
	err := sqlx.GetContext(ctx, exec, &booking, `
		SELECT id, tenant_id, grand_total, deposit_amount, paid_amount, balance_due, payment_status, status
		FROM bookings
		WHERE id = $1 AND tenant_id = $2
		LIMIT 1`,
		bookingID, tenantID,
	)
	return booking, err
}

func (r *Repository) GetTenantIDByBookingID(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID) (uuid.UUID, error) {
	var tenantID uuid.UUID
	err := sqlx.GetContext(ctx, exec, &tenantID, `
		SELECT tenant_id
		FROM bookings
		WHERE id = $1
		LIMIT 1`,
		bookingID,
	)
	return tenantID, err
}

func (r *Repository) ApplyManualDepositPayment(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID, methodCode string) error {
	if err := bookingslot.Lock(ctx, exec, bookingID); err != nil {
		return err
	}
	_, err := exec.ExecContext(ctx, `
		UPDATE bookings
		SET payment_status = CASE
				WHEN GREATEST(grand_total - GREATEST(paid_amount, deposit_amount), 0) <= 0 THEN 'settled'
				WHEN deposit_amount > 0 THEN 'partial_paid'
				ELSE 'paid'
			END,
			status = CASE
				WHEN status = 'pending' AND `+bookingslot.CommittedOverlapSQL+` THEN 'rejected'
				WHEN status = 'pending' THEN 'confirmed'
				ELSE status
			END,
			needs_refund = CASE WHEN status = 'pending' AND `+bookingslot.CommittedOverlapSQL+` THEN TRUE ELSE needs_refund END,
			needs_refund_reason = CASE WHEN status = 'pending' AND `+bookingslot.CommittedOverlapSQL+` THEN '`+bookingslot.LostReason+`' ELSE needs_refund_reason END,
			payment_method = $2,
			paid_amount = GREATEST(paid_amount, deposit_amount),
			balance_due = GREATEST(grand_total - GREATEST(paid_amount, deposit_amount), 0),
			settled_at = CASE
				WHEN GREATEST(grand_total - GREATEST(paid_amount, deposit_amount), 0) <= 0 THEN COALESCE(settled_at, NOW())
				ELSE settled_at
			END,
			last_status_changed_at = CASE
				WHEN status = 'pending' THEN NOW()
				ELSE last_status_changed_at
			END,
			deposit_override_active = false,
			deposit_override_reason = NULL,
			deposit_override_by = NULL,
			deposit_override_at = NULL
		WHERE id = $1`,
		bookingID, methodCode,
	)
	if err != nil {
		return err
	}
	return r.updatePromoRedemptionStatus(ctx, exec, bookingID, "redeemed")
}

func (r *Repository) ApplyManualSettlementPayment(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID, methodCode string) error {
	if err := bookingslot.Lock(ctx, exec, bookingID); err != nil {
		return err
	}
	_, err := exec.ExecContext(ctx, `
		UPDATE bookings
		SET payment_status = 'settled',
			status = CASE
				WHEN status = 'pending' AND `+bookingslot.CommittedOverlapSQL+` THEN 'rejected'
				WHEN status IN ('pending', 'confirmed', 'active') THEN 'completed'
				ELSE status
			END,
			needs_refund = CASE WHEN status = 'pending' AND `+bookingslot.CommittedOverlapSQL+` THEN TRUE ELSE needs_refund END,
			needs_refund_reason = CASE WHEN status = 'pending' AND `+bookingslot.CommittedOverlapSQL+` THEN '`+bookingslot.LostReason+`' ELSE needs_refund_reason END,
			payment_method = $2,
			paid_amount = grand_total,
			balance_due = 0,
			settled_at = COALESCE(settled_at, NOW()),
			completed_at = CASE
				WHEN status IN ('pending', 'confirmed', 'active') THEN COALESCE(completed_at, NOW())
				ELSE completed_at
			END,
			last_status_changed_at = CASE
				WHEN status IN ('pending', 'confirmed', 'active') THEN NOW()
				ELSE last_status_changed_at
			END,
			deposit_override_active = false,
			deposit_override_reason = NULL,
			deposit_override_by = NULL,
			deposit_override_at = NULL
		WHERE id = $1`,
		bookingID, methodCode,
	)
	if err != nil {
		return err
	}
	return r.updatePromoRedemptionStatus(ctx, exec, bookingID, "redeemed")
}

func (r *Repository) ListTenantPaymentMethods(ctx context.Context, tenantID uuid.UUID) ([]PaymentMethodOption, error) {
	var items []PaymentMethodOption
	err := r.db.SelectContext(ctx, &items, `
		SELECT code, display_name, category, verification_type, channel, provider, instructions, is_active, sort_order, metadata
		FROM tenant_payment_methods
		WHERE tenant_id = $1 AND is_active = true
		ORDER BY sort_order ASC, created_at ASC`,
		tenantID,
	)
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		if err := r.seedDefaultTenantPaymentMethods(ctx, tenantID); err != nil {
			return nil, err
		}
		if err := r.db.SelectContext(ctx, &items, `
			SELECT code, display_name, category, verification_type, channel, provider, instructions, is_active, sort_order, metadata
			FROM tenant_payment_methods
			WHERE tenant_id = $1 AND is_active = true
			ORDER BY sort_order ASC, created_at ASC`,
			tenantID,
		); err != nil {
			return nil, err
		}
	}
	return items, nil
}

func (r *Repository) GetTenantPaymentMethod(ctx context.Context, exec sqlx.ExtContext, tenantID uuid.UUID, code string) (PaymentMethodOption, error) {
	var item PaymentMethodOption
	err := sqlx.GetContext(ctx, exec, &item, `
		SELECT code, display_name, category, verification_type, channel, provider, instructions, is_active, sort_order, metadata
		FROM tenant_payment_methods
		WHERE tenant_id = $1 AND code = $2 AND is_active = true
		LIMIT 1`,
		tenantID, code,
	)
	if err == sql.ErrNoRows {
		if seedErr := r.seedDefaultTenantPaymentMethods(ctx, tenantID); seedErr != nil {
			return item, seedErr
		}
		err = sqlx.GetContext(ctx, exec, &item, `
			SELECT code, display_name, category, verification_type, channel, provider, instructions, is_active, sort_order, metadata
			FROM tenant_payment_methods
			WHERE tenant_id = $1 AND code = $2 AND is_active = true
			LIMIT 1`,
			tenantID, code,
		)
	}
	return item, err
}

func defaultTenantPaymentMethodOptions() []PaymentMethodOption {
	out := []PaymentMethodOption{}
	for _, d := range paymethods.Defaults() {
		out = append(out, PaymentMethodOption{
			Code: d.Code, DisplayName: d.DisplayName, Category: d.Category, VerificationType: d.VerificationType,
			Channel: d.Channel, Provider: d.Provider, Instructions: d.Instructions,
			IsActive: d.IsActive, SortOrder: d.SortOrder, Metadata: []byte(`{}`),
		})
	}
	return out
}

func (r *Repository) seedDefaultTenantPaymentMethods(ctx context.Context, tenantID uuid.UUID) error {
	now := time.Now().UTC()
	for _, item := range defaultTenantPaymentMethodOptions() {
		if _, err := r.db.ExecContext(ctx, `
			INSERT INTO tenant_payment_methods (
				id, tenant_id, code, display_name, category, verification_type, channel, provider,
				instructions, is_active, sort_order, metadata, created_at, updated_at
			) VALUES (
				$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14
			)
			ON CONFLICT (tenant_id, code) DO NOTHING`,
			uuid.New(), tenantID, item.Code, item.DisplayName, item.Category, item.VerificationType, item.Channel, item.Provider,
			item.Instructions, item.IsActive, item.SortOrder, item.Metadata, now, now,
		); err != nil {
			return err
		}
	}
	return nil
}

func (r *Repository) CreateBookingPaymentAttempt(ctx context.Context, exec sqlx.ExtContext, item BookingPaymentAttempt) error {
	_, err := exec.ExecContext(ctx, `
		INSERT INTO booking_payment_attempts (
			id, booking_id, tenant_id, customer_id, method_code, method_label, category, verification_type, payment_scope,
			amount, status, reference_code, gateway_order_id, gateway_transaction_id, payer_note, admin_note, proof_url,
			metadata, submitted_at, verified_at, rejected_at, expires_at, created_at, updated_at
		) VALUES (
			$1,$2,$3,$4,$5,$6,$7,$8,$9,
			$10,$11,$12,$13,$14,$15,$16,$17,
			$18,$19,$20,$21,$22,$23,$24
		)`,
		item.ID, item.BookingID, item.TenantID, item.CustomerID, item.MethodCode, item.MethodLabel, item.Category, item.VerificationType, item.PaymentScope,
		item.Amount, item.Status, item.ReferenceCode, item.GatewayOrderID, item.GatewayTransactionID, item.PayerNote, item.AdminNote, item.ProofURL,
		item.Metadata, item.SubmittedAt, item.VerifiedAt, item.RejectedAt, item.ExpiresAt, item.CreatedAt, item.UpdatedAt,
	)
	return err
}

// ExpireStalePendingGatewayAttempts menandai attempt gateway (auto) yang masih
// pending tapi sudah lewat TTL sebagai 'expired' agar riwayat tak menumpuk orphan.
func (r *Repository) ExpireStalePendingGatewayAttempts(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID, scope string, olderThan time.Duration) error {
	cutoff := time.Now().UTC().Add(-olderThan)
	_, err := exec.ExecContext(ctx, `
		UPDATE booking_payment_attempts
		SET status = 'expired', updated_at = NOW()
		WHERE booking_id = $1
		  AND payment_scope = $2
		  AND verification_type = 'auto'
		  AND status = 'pending'
		  AND created_at < $3`, bookingID, strings.TrimSpace(scope), cutoff)
	return err
}

// FindReusablePendingGatewayAttempt mengembalikan attempt gateway yang masih segar
// (scope+metode+nominal sama) supaya checkout ulang memakainya, bukan bikin orphan baru.
func (r *Repository) FindReusablePendingGatewayAttempt(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID, scope, methodCode string, amount int64, freshWithin time.Duration) (*BookingPaymentAttempt, error) {
	cutoff := time.Now().UTC().Add(-freshWithin)
	var item BookingPaymentAttempt
	err := sqlx.GetContext(ctx, exec, &item, `
		SELECT *
		FROM booking_payment_attempts
		WHERE booking_id = $1
		  AND payment_scope = $2
		  AND method_code = $3
		  AND verification_type = 'auto'
		  AND status = 'pending'
		  AND amount = $4
		  AND created_at >= $5
		ORDER BY created_at DESC
		LIMIT 1`, bookingID, strings.TrimSpace(scope), methodCode, amount, cutoff)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func (r *Repository) HasPendingManualPaymentAttempt(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID, scope string) (bool, error) {
	var total int
	err := sqlx.GetContext(ctx, exec, &total, `
		SELECT COUNT(*)
		FROM booking_payment_attempts
		WHERE booking_id = $1
		  AND payment_scope = $2
		  AND verification_type = 'manual'
		  AND status IN ('submitted', 'awaiting_verification', 'awaiting_platform_verification')
		LIMIT 1`,
		bookingID, strings.TrimSpace(scope),
	)
	return total > 0, err
}

func (r *Repository) MarkBookingAwaitingVerification(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID) error {
	_, err := exec.ExecContext(ctx, `
		UPDATE bookings
		SET payment_status = 'awaiting_verification'
		WHERE id = $1`,
		bookingID,
	)
	return err
}

func (r *Repository) RestoreBookingPaymentStatus(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID, paymentStatus string, paidAmount, balanceDue float64, status string) error {
	_, err := exec.ExecContext(ctx, `
		UPDATE bookings
		SET payment_status = $2,
			paid_amount = $3,
			balance_due = $4,
			status = $5
		WHERE id = $1`,
		bookingID, paymentStatus, paidAmount, balanceDue, status,
	)
	return err
}

func (r *Repository) GetBookingPaymentAttemptByGatewayOrderID(ctx context.Context, exec sqlx.ExtContext, orderID string) (*BookingPaymentAttempt, error) {
	var item BookingPaymentAttempt
	err := sqlx.GetContext(ctx, exec, &item, `
		SELECT *
		FROM booking_payment_attempts
		WHERE gateway_order_id = $1
		ORDER BY created_at DESC
		LIMIT 1`,
		orderID,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func (r *Repository) MarkBookingPaymentAttemptStatus(ctx context.Context, exec sqlx.ExtContext, id uuid.UUID, status string, transactionID, adminNote *string) error {
	_, err := exec.ExecContext(ctx, `
		UPDATE booking_payment_attempts
		SET status = $2::text,
			gateway_transaction_id = CASE WHEN $3::text IS NOT NULL THEN $3::text ELSE gateway_transaction_id END,
			admin_note = CASE WHEN $4::text IS NOT NULL THEN $4::text ELSE admin_note END,
			verified_at = CASE WHEN $2::text IN ('paid', 'verified', 'settled') THEN COALESCE(verified_at, NOW()) ELSE verified_at END,
			rejected_at = CASE WHEN $2::text = 'rejected' THEN COALESCE(rejected_at, NOW()) ELSE rejected_at END,
			updated_at = NOW()
		WHERE id = $1`,
		id, status, transactionID, adminNote,
	)
	return err
}

func (r *Repository) MarkBookingPaymentAttemptPlatformReviewed(ctx context.Context, exec sqlx.ExtContext, id uuid.UUID, actor, settlementStatus string) error {
	_, err := exec.ExecContext(ctx, `
		UPDATE booking_payment_attempts
		SET platform_verified_by=$2, platform_verified_at=NOW(), settlement_status=$3, updated_at=NOW()
		WHERE id=$1`, id, strings.TrimSpace(actor), settlementStatus)
	return err
}

func (r *Repository) ListBookingPaymentAttempts(ctx context.Context, bookingID uuid.UUID, tenantID uuid.UUID) ([]BookingPaymentAttempt, error) {
	var items []BookingPaymentAttempt
	query := `
		SELECT *
		FROM booking_payment_attempts
		WHERE booking_id = $1
	`
	args := []any{bookingID}
	if tenantID != uuid.Nil {
		query += ` AND tenant_id = $2`
		args = append(args, tenantID)
	}
	query += ` ORDER BY created_at DESC`
	err := r.db.SelectContext(ctx, &items, query, args...)
	return items, err
}

func normalizeReportPage(page, pageSize int) (int, int, int) {
	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 {
		pageSize = 50
	}
	if pageSize > 200 {
		pageSize = 200
	}
	return page, pageSize, (page - 1) * pageSize
}

func normalizeReportRow(row map[string]any) map[string]any {
	normalized := make(map[string]any, len(row))
	for key, value := range row {
		switch typed := value.(type) {
		case []byte:
			normalized[key] = string(typed)
		default:
			normalized[key] = value
		}
	}
	return normalized
}

func scanReportRows(rows *sqlx.Rows) ([]map[string]any, error) {
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		row := map[string]any{}
		if err := rows.MapScan(row); err != nil {
			return nil, err
		}
		items = append(items, normalizeReportRow(row))
	}
	return items, rows.Err()
}

func reportQueryDefaults(q ReportQuery) (ReportQuery, int) {
	page, pageSize, offset := normalizeReportPage(q.Page, q.PageSize)
	q.Page = page
	q.PageSize = pageSize
	q.From = strings.TrimSpace(q.From)
	q.To = strings.TrimSpace(q.To)
	q.Status = strings.ToLower(strings.TrimSpace(q.Status))
	q.Method = strings.ToLower(strings.TrimSpace(q.Method))
	q.Source = strings.ToLower(strings.TrimSpace(q.Source))
	q.Search = strings.TrimSpace(q.Search)
	return q, offset
}

func appendReportFilter(where *[]string, args *[]any, clause string, value any) {
	*args = append(*args, value)
	*where = append(*where, fmt.Sprintf(clause, len(*args)))
}

type reportFilterOptions struct {
	DateColumn    string
	SearchColumns []string
	StatusColumns []string
	MethodColumn  string
	SourceColumn  string
	// Filter drill-down (opsional). ChannelColumn/KasirColumn/ResourceColumn:
	// pencocokan nilai; HourColumn: kolom waktu untuk EXTRACT(HOUR ...) sesuai tz.
	ChannelColumn  string
	KasirColumn    string
	ResourceColumn string
	HourColumn     string
	CategoryColumn string
	PromoColumn    string // filter kode promo (?promo=KODE) - legacy, rapuh thd rename
	PromoIDColumn  string // filter promo_id (?promo_id=UUID) - kunci stabil, utamakan ini
}

// defaultReportTZ - pasar tunggal (Indonesia). Dipakai bila tenant tak menyetel
// timezone; menjaga batas hari laporan sesuai kalender lokal, bukan UTC.
const defaultReportTZ = "Asia/Jakarta"

func reportTZ(q ReportQuery) string {
	if tz := strings.TrimSpace(q.Timezone); tz != "" {
		return tz
	}
	return defaultReportTZ
}

// reportTZResolve mengisi timezone laporan dari kolom tenants.timezone (fallback
// Asia/Jakarta) bila belum diset. Dipanggil sekali per query laporan; batas
// tanggal lalu diinterpretasi di zona tenant. Gagal baca → default aman.
func (r *Repository) reportTZResolve(ctx context.Context, tenantID uuid.UUID, current string) string {
	if strings.TrimSpace(current) != "" {
		return current
	}
	var tz string
	if err := r.db.GetContext(ctx, &tz,
		`SELECT COALESCE(NULLIF(BTRIM(timezone), ''), $2) FROM tenants WHERE id = $1`,
		tenantID, defaultReportTZ); err != nil || strings.TrimSpace(tz) == "" {
		return defaultReportTZ
	}
	return tz
}

func buildReportWhere(q ReportQuery, opts reportFilterOptions, initialArgs ...any) (string, []any) {
	where := []string{}
	args := append([]any{}, initialArgs...)
	tz := reportTZ(q)
	// Batas tanggal diinterpretasi di zona tenant: `from::timestamp AT TIME ZONE tz`
	// mengubah tengah-malam lokal → instant TIMESTAMPTZ yang benar, jadi kolom
	// UTC dibandingkan pada jendela hari lokal (bukan hari UTC).
	// PENTING: harus `::timestamp` (bukan `::date`). `date AT TIME ZONE tz`
	// keliru meng-cast date→timestamptz(UTC) lalu membacanya ulang ke wall-clock
	// zona → arah konversi terbalik (mis. batas jadi 07:00 lokal, bukan 17:00 UTC).
	if q.From != "" && opts.DateColumn != "" {
		args = append(args, q.From, tz)
		where = append(where, fmt.Sprintf("%s >= ($%d::timestamp AT TIME ZONE $%d)", opts.DateColumn, len(args)-1, len(args)))
	}
	if q.To != "" && opts.DateColumn != "" {
		args = append(args, q.To, tz)
		where = append(where, fmt.Sprintf("%s < (($%d::timestamp + INTERVAL '1 day') AT TIME ZONE $%d)", opts.DateColumn, len(args)-1, len(args)))
	}
	if q.Status != "" && q.Status != "all" && len(opts.StatusColumns) > 0 {
		args = append(args, q.Status)
		placeholder := fmt.Sprintf("$%d", len(args))
		statusClauses := make([]string, 0, len(opts.StatusColumns))
		for _, column := range opts.StatusColumns {
			statusClauses = append(statusClauses, fmt.Sprintf("LOWER(COALESCE(%s,'')) = %s", column, placeholder))
		}
		where = append(where, "("+strings.Join(statusClauses, " OR ")+")")
	}
	if q.Method != "" && q.Method != "all" && opts.MethodColumn != "" {
		appendReportFilter(&where, &args, "LOWER(COALESCE("+opts.MethodColumn+",'')) = $%d", q.Method)
	}
	if q.Source != "" && q.Source != "all" && opts.SourceColumn != "" {
		appendReportFilter(&where, &args, "LOWER(COALESCE("+opts.SourceColumn+",'')) = $%d", q.Source)
	}
	// Filter drill-down (dari breakdown Ringkasan/Okupansi).
	if q.Channel != "" && opts.ChannelColumn != "" {
		appendReportFilter(&where, &args, "LOWER(COALESCE("+opts.ChannelColumn+",'')) = LOWER($%d)", q.Channel)
	}
	if q.Kasir != "" && opts.KasirColumn != "" {
		appendReportFilter(&where, &args, opts.KasirColumn+" = $%d", q.Kasir)
	}
	if q.Resource != "" && opts.ResourceColumn != "" {
		appendReportFilter(&where, &args, opts.ResourceColumn+" = $%d", q.Resource)
	}
	if q.Hour != "" && opts.HourColumn != "" {
		args = append(args, tz, q.Hour)
		where = append(where, fmt.Sprintf("EXTRACT(HOUR FROM (%s AT TIME ZONE $%d))::int = $%d::int", opts.HourColumn, len(args)-1, len(args)))
	}
	// Kunci promo yang stabil: promo_id (tak berubah walau nama/kode promo diedit).
	// Kolom promo_id di CTE sudah di-cast ke text → bandingkan sebagai text.
	if q.PromoID != "" && opts.PromoIDColumn != "" {
		appendReportFilter(&where, &args, opts.PromoIDColumn+" = $%d", strings.TrimSpace(q.PromoID))
	} else if q.Promo != "" && opts.PromoColumn != "" {
		// Fallback legacy: filter kode (snapshot di order) bila id tak dikirim.
		appendReportFilter(&where, &args, "LOWER(COALESCE("+opts.PromoColumn+",'')) = LOWER($%d)", strings.TrimSpace(q.Promo))
	}
	if q.Category != "" && opts.CategoryColumn != "" {
		appendReportFilter(&where, &args, "COALESCE(NULLIF("+opts.CategoryColumn+",''),'Lainnya') = $%d", q.Category)
	}
	if q.Search != "" && len(opts.SearchColumns) > 0 {
		args = append(args, "%"+q.Search+"%")
		placeholder := fmt.Sprintf("$%d", len(args))
		likeClauses := make([]string, 0, len(opts.SearchColumns))
		for _, column := range opts.SearchColumns {
			likeClauses = append(likeClauses, fmt.Sprintf("%s ILIKE %s", column, placeholder))
		}
		where = append(where, "("+strings.Join(likeClauses, " OR ")+")")
	}
	if len(where) == 0 {
		return "", args
	}
	return " WHERE " + strings.Join(where, " AND "), args
}

func (r *Repository) reportRows(ctx context.Context, cteSQL string, selectSQL string, whereSQL string, args []any, orderBy string, pageSize, offset int) (TenantReportRowsRes, error) {
	var total int
	if err := r.db.GetContext(ctx, &total, cteSQL+" SELECT COUNT(*) FROM report"+whereSQL, args...); err != nil {
		return TenantReportRowsRes{}, err
	}

	listArgs := append([]any{}, args...)
	listArgs = append(listArgs, pageSize, offset)
	rows, err := r.db.QueryxContext(ctx,
		cteSQL+" "+selectSQL+whereSQL+" "+orderBy+fmt.Sprintf(" LIMIT $%d OFFSET $%d", len(listArgs)-1, len(listArgs)),
		listArgs...,
	)
	if err != nil {
		return TenantReportRowsRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantReportRowsRes{}, err
	}
	return TenantReportRowsRes{Items: items, Total: total}, nil
}

func (r *Repository) revenueReportBaseSQL() string {
	return `
		WITH report AS (
			SELECT
				'booking'::text AS tipe,
				b.id::text AS id,
				b.id::text AS ref,
				b.customer_id::text AS customer_id,
				COALESCE(c.name, '-') AS customer,
				COALESCE(res.name, '-') AS resource,
				b.status AS status,
				b.status AS status_booking,
				b.payment_status AS status_bayar,
				b.payment_method,
				COALESCE(NULLIF(pmb.display_name, ''), b.payment_method) AS payment_method_label,
				'booking'::text AS channel,
				-- Kasir booking = staf yang membuat booking (event booking.created oleh
				-- admin/staf); booking dari pelanggan sendiri = 'Online'.
				COALESCE((
					SELECT NULLIF(BTRIM(be.actor_name), '')
					FROM booking_events be
					WHERE be.booking_id = b.id AND be.event_type = 'booking.created'
					  AND be.actor_type NOT IN ('customer', 'system', 'payment')
					ORDER BY be.created_at ASC LIMIT 1
				), 'Online') AS kasir,
				COALESCE(c.phone, '') AS customer_phone,
				1 AS item_count,
				-- No-show / batal hangus: yg diakui hanya uang yg sudah dibayar
				-- (hangus, jadi pendapatan); sisa tak ditagih → bukan piutang. Selisihnya
				-- jadi baris rincian noshow_forfeit (kotor - diskon - no-show = total).
				(CASE WHEN LOWER(COALESCE(b.status, '')) IN ('no_show', 'cancelled', 'canceled', 'void', 'batal', 'rejected') THEN COALESCE(b.paid_amount, 0) ELSE COALESCE(b.grand_total, 0) END)::numeric AS total,
				COALESCE(b.paid_amount, 0)::numeric AS paid,
				-- Piutang = total - yg benar-benar dibayar. balance_due booking = "sisa
				-- setelah DP" sejak dibuat → DP yg belum dibayar tak ikut terhitung.
				(CASE WHEN LOWER(COALESCE(b.status, '')) IN ('no_show', 'cancelled', 'canceled', 'void', 'batal', 'rejected') THEN 0 ELSE GREATEST(COALESCE(b.grand_total, 0) - COALESCE(b.paid_amount, 0), 0) END)::numeric AS sisa,
				COALESCE(b.loyalty_points_used, 0)::numeric AS loyalty_points,
				COALESCE(b.start_time, b.created_at) AS tanggal,
				-- Rekonsiliasi omzet: kotor + penyesuaian aturan harga - diskon = total.
				-- Diturunkan dari total akhir (bukan base_subtotal snapshot) agar item
				-- yang ditambah/diganti setelah dibuat ikut terhitung & rekonsiliasi pas.
				(COALESCE(b.grand_total, 0) + COALESCE(b.discount_amount, 0) - COALESCE(b.pricing_rule_discount, 0))::numeric AS gross,
				COALESCE(b.pricing_rule_discount, 0)::numeric AS rule_adjust,
				(CASE WHEN b.promo_id IS NOT NULL THEN COALESCE(b.discount_amount, 0) ELSE 0 END)::numeric AS promo_discount,
				-- Promo / poin / hadiah stempel saling XOR di booking (lihat reservation.service).
				(CASE WHEN b.promo_id IS NULL AND b.loyalty_reward_card_id IS NOT NULL THEN COALESCE(b.discount_amount, 0) ELSE 0 END)::numeric AS reward_discount,
				(CASE WHEN b.promo_id IS NULL AND b.loyalty_reward_card_id IS NULL AND COALESCE(b.loyalty_points_used, 0) > 0 THEN COALESCE(b.discount_amount, 0) ELSE 0 END)::numeric AS points_discount,
				(CASE WHEN b.promo_id IS NULL AND b.loyalty_reward_card_id IS NULL AND COALESCE(b.loyalty_points_used, 0) = 0 THEN COALESCE(b.discount_amount, 0) ELSE 0 END)::numeric AS other_discount,
				(CASE WHEN LOWER(COALESCE(b.status, '')) IN ('no_show', 'cancelled', 'canceled', 'void', 'batal', 'rejected') THEN GREATEST(COALESCE(b.grand_total, 0) - COALESCE(b.paid_amount, 0), 0) ELSE 0 END)::numeric AS noshow_forfeit,
				b.promo_id::text AS promo_id,
				COALESCE(b.promo_code, '') AS promo_code,
				COALESCE(pcb.name, '') AS promo_name
			FROM bookings b
			LEFT JOIN tenant_promo_codes pcb ON pcb.id = b.promo_id
			LEFT JOIN customers c ON c.id = b.customer_id
			LEFT JOIN resources res ON res.id = b.resource_id
			LEFT JOIN tenant_payment_methods pmb ON pmb.tenant_id = b.tenant_id AND pmb.code = b.payment_method
			WHERE b.tenant_id = $1
			  AND b.deleted_at IS NULL
			  -- Batal/ditolak hanya ikut bila uangnya hangus (dibayar, tak direfund):
			  -- diakui sebesar yg dibayar (lihat noshow_forfeit). Yg menunggu refund /
			  -- sudah direfund bukan pendapatan.
			  AND (LOWER(COALESCE(b.status, '')) NOT IN ('cancelled', 'canceled', 'void', 'batal', 'rejected')
			       OR (COALESCE(b.paid_amount, 0) > 0 AND NOT COALESCE(b.needs_refund, false)))
			UNION ALL
			SELECT
				'pos'::text AS tipe,
				so.id::text AS id,
				so.order_number AS ref,
				so.customer_id::text AS customer_id,
				COALESCE(c.name, '-') AS customer,
				COALESCE(res.name, '-') AS resource,
				so.status AS status,
				so.status AS status_booking,
				so.payment_status AS status_bayar,
				so.payment_method,
				COALESCE(NULLIF(pms.display_name, ''), so.payment_method) AS payment_method_label,
				COALESCE(NULLIF(so.channel, ''), 'kasir') AS channel,
				COALESCE(NULLIF(u.name, ''), 'Kasir') AS kasir,
				COALESCE(c.phone, '') AS customer_phone,
				COALESCE((SELECT SUM(soi.quantity) FROM sales_order_items soi WHERE soi.sales_order_id = so.id), 0)::int AS item_count,
				COALESCE(so.grand_total, 0)::numeric AS total,
				COALESCE(so.paid_amount, 0)::numeric AS paid,
				COALESCE(so.balance_due, 0)::numeric AS sisa,
				COALESCE(so.loyalty_points_used, 0)::numeric AS loyalty_points,
				COALESCE(so.completed_at, so.updated_at, so.created_at) AS tanggal,
				-- Diturunkan dari total akhir (bukan base_subtotal snapshot) agar item
				-- yang ditambah/diganti setelah dibuat ikut terhitung & rekonsiliasi pas.
				(COALESCE(so.grand_total, 0) + COALESCE(so.discount_amount, 0) - COALESCE(so.pricing_rule_discount, 0))::numeric AS gross,
				COALESCE(so.pricing_rule_discount, 0)::numeric AS rule_adjust,
				(CASE WHEN so.promo_id IS NOT NULL THEN COALESCE(so.discount_amount, 0) ELSE 0 END)::numeric AS promo_discount,
				(CASE WHEN so.promo_id IS NULL AND so.membership_id IS NOT NULL THEN COALESCE(so.discount_amount, 0) ELSE 0 END)::numeric AS reward_discount,
				(CASE WHEN so.promo_id IS NULL AND so.membership_id IS NULL AND COALESCE(so.loyalty_points_used, 0) > 0 THEN COALESCE(so.discount_amount, 0) ELSE 0 END)::numeric AS points_discount,
				(CASE WHEN so.promo_id IS NULL AND so.membership_id IS NULL AND COALESCE(so.loyalty_points_used, 0) = 0 THEN COALESCE(so.discount_amount, 0) ELSE 0 END)::numeric AS other_discount,
				0::numeric AS noshow_forfeit,
				so.promo_id::text AS promo_id,
				COALESCE(so.promo_code, '') AS promo_code,
				COALESCE(pcs.name, '') AS promo_name
			FROM sales_orders so
			LEFT JOIN tenant_promo_codes pcs ON pcs.id = so.promo_id
			LEFT JOIN customers c ON c.id = so.customer_id
			LEFT JOIN resources res ON res.id = so.resource_id
			LEFT JOIN tenant_payment_methods pms ON pms.tenant_id = so.tenant_id AND pms.code = so.payment_method
			LEFT JOIN users u ON u.id = so.created_by_user_id
			WHERE so.tenant_id = $1
			  AND so.deleted_at IS NULL
			  AND LOWER(COALESCE(so.status, '')) NOT IN ('cancelled', 'canceled', 'void', 'batal')
		)`
}

func (r *Repository) ListTenantRevenueReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	q, offset := reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.revenueReportBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:     "tanggal",
		SearchColumns:  []string{"ref", "customer", "resource", "status", "status_bayar", "payment_method", "kasir"},
		StatusColumns:  []string{"status", "status_bayar"},
		MethodColumn:   "payment_method",
		SourceColumn:   "tipe", // filter kanal: ?source=booking|pos
		ChannelColumn:  "channel",
		KasirColumn:    "kasir",
		ResourceColumn: "resource",
		HourColumn:     "tanggal",
		PromoColumn:    "promo_code",
		PromoIDColumn:  "promo_id",
	}, tenantID)

	// Drill-down diskon: ?discount=promo (pakai promo) | any (ada potongan apa pun).
	whereSQL = appendDiscountFilter(whereSQL, q.Discount)

	res, err := r.reportRows(ctx, base, "SELECT * FROM report", whereSQL, args, "ORDER BY tanggal DESC", q.PageSize, offset)
	if err != nil {
		return TenantReportRowsRes{}, err
	}
	summary, err := r.revenueSummary(ctx, base, whereSQL, args)
	if err != nil {
		return TenantReportRowsRes{}, err
	}
	// prev_summary (opsional) - ringkasan periode sebelumnya untuk Δ% satu request.
	if q.PrevFrom != "" && q.PrevTo != "" {
		prevQ := ReportQuery{From: q.PrevFrom, To: q.PrevTo, Status: q.Status, Method: q.Method, Source: q.Source, Search: q.Search}
		prevWhere, prevArgs := buildReportWhere(prevQ, reportFilterOptions{
			DateColumn:    "tanggal",
			SearchColumns: []string{"ref", "customer", "resource", "status", "status_bayar", "payment_method"},
			StatusColumns: []string{"status", "status_bayar"},
			MethodColumn:  "payment_method",
			SourceColumn:  "tipe",
		}, tenantID)
		if prevSummary, perr := r.revenueSummary(ctx, base, prevWhere, prevArgs); perr == nil {
			summary["prev_summary"] = prevSummary
		}
	}
	res.Summary = normalizeReportRow(summary)
	return res, nil
}

// appendDiscountFilter menambah syarat diskon ke WHERE laporan (whereSQL bisa
// kosong atau diawali " WHERE ").
func appendDiscountFilter(whereSQL, mode string) string {
	cond := ""
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case "promo":
		cond = "promo_discount > 0"
	case "any":
		cond = "(promo_discount + reward_discount + points_discount + other_discount) > 0"
	default:
		return whereSQL
	}
	if whereSQL == "" {
		return " WHERE " + cond
	}
	return whereSQL + " AND " + cond
}

// PromoUsage - ringkasan pemakaian promo per kode pada periode: jumlah transaksi,
// total potongan, penjualan kotor & omzet bersih transaksi yang memakai promo.
func (r *Repository) PromoUsage(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.revenueReportBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:    "tanggal",
		StatusColumns: []string{"status", "status_bayar"},
		MethodColumn:  "payment_method",
		SourceColumn:  "tipe",
	}, tenantID)
	whereSQL = appendDiscountFilter(whereSQL, "promo")
	// Dikelompokkan per promo_id (kunci stabil) - bukan kode/nama - agar promo
	// yang diubah nama/kodenya lalu dipakai lagi tetap tergabung sebagai satu.
	// Kode & nama untuk tampilan diambil nilai kanonis (MAX) dalam grup.
	rows, err := r.db.QueryxContext(ctx, base+` SELECT
			promo_id::text AS id,
			COALESCE(NULLIF(MAX(promo_code), ''), '-') AS code,
			COALESCE(NULLIF(MAX(promo_name), ''), COALESCE(NULLIF(MAX(promo_code), ''), '-')) AS name,
			COUNT(*) AS orders,
			COALESCE(SUM(promo_discount), 0) AS discount_total,
			COALESCE(SUM(gross), 0) AS gross_total,
			COALESCE(SUM(total), 0) AS net_total
		FROM report`+whereSQL+`
		GROUP BY promo_id
		ORDER BY discount_total DESC, orders DESC
		LIMIT 100`, args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// revenueSummary menghitung ringkasan (total/paid/outstanding/entries) plus
// by_channel (booking/pos), avg_order_value, dan customers_count untuk satu WHERE.
func (r *Repository) revenueSummary(ctx context.Context, base, whereSQL string, args []any) (map[string]any, error) {
	summary := map[string]any{}
	if err := r.db.QueryRowxContext(ctx, base+` SELECT
			COALESCE(SUM(total), 0) AS total,
			COALESCE(SUM(paid), 0) AS paid,
			COALESCE(SUM(sisa), 0) AS outstanding,
			COUNT(*) AS entries,
			COALESCE(SUM(total) FILTER (WHERE tipe = 'booking'), 0) AS booking_total,
			COALESCE(SUM(total) FILTER (WHERE tipe = 'pos'), 0) AS pos_total,
			COALESCE(ROUND(SUM(total) / NULLIF(COUNT(*), 0)), 0) AS avg_order_value,
			COUNT(DISTINCT customer_id) FILTER (WHERE customer_id IS NOT NULL) AS customers_count,
			COALESCE(SUM(gross), 0) AS gross_total,
			COALESCE(SUM(promo_discount), 0) AS promo_discount,
			COALESCE(SUM(reward_discount), 0) AS reward_discount,
			COALESCE(SUM(points_discount), 0) AS points_discount,
			COALESCE(SUM(other_discount), 0) AS other_discount,
			COALESCE(SUM(promo_discount + reward_discount + points_discount + other_discount), 0) AS discount_total,
			COALESCE(SUM(rule_adjust), 0) AS rule_adjust,
			COALESCE(SUM(noshow_forfeit), 0) AS noshow_forfeit,
			COUNT(*) FILTER (WHERE noshow_forfeit > 0) AS noshow_orders,
			COUNT(*) FILTER (WHERE promo_discount > 0) AS promo_orders,
			COUNT(*) FILTER (WHERE promo_discount + reward_discount + points_discount + other_discount > 0) AS discounted_orders,
			COALESCE(SUM(loyalty_points), 0) AS loyalty_points_redeemed,
			COALESCE(SUM(loyalty_points), 0) * COALESCE(
				(SELECT (config->>'rp_per_point')::numeric FROM loyalty_programs
				   WHERE tenant_id = $1 AND kind = 'points' LIMIT 1), 0) AS loyalty_discount
		FROM report`+whereSQL, args...).MapScan(summary); err != nil {
		return nil, err
	}
	return normalizeReportRow(summary), nil
}

// RevenueTimeseries - deret waktu harian: revenue/received/txn per hari (tanggal::date).
func (r *Repository) RevenueTimeseries(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.revenueReportBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:    "tanggal",
		StatusColumns: []string{"status", "status_bayar"},
		MethodColumn:  "payment_method",
		SourceColumn:  "tipe",
		// Ikut filter daftar transaksi (kasir/promo/diskon) agar grafik = daftar.
		KasirColumn:   "kasir",
		PromoColumn:   "promo_code",
		PromoIDColumn: "promo_id",
	}, tenantID)
	whereSQL = appendDiscountFilter(whereSQL, q.Discount)
	// Bucket hari mengikuti zona tenant (bukan UTC) agar transaksi larut malam
	// tak lompat ke hari berikutnya di grafik.
	args = append(args, reportTZ(q))
	tzArg := len(args)
	rows, err := r.db.QueryxContext(ctx, base+fmt.Sprintf(` SELECT
			(tanggal AT TIME ZONE $%d)::date AS day,
			COALESCE(SUM(total), 0) AS revenue,
			COALESCE(SUM(paid), 0) AS received,
			COUNT(*) AS txn
		FROM report`+whereSQL+` GROUP BY 1 ORDER BY 1`, tzArg), args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// ResourceUtilization - okupansi sisi booking: jumlah booking & total jam
// terpakai per resource dalam rentang (exclude batal). Untuk melihat resource
// paling/kurang terpakai.
func (r *Repository) ResourceUtilization(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	where := []string{"b.tenant_id = $1", "b.deleted_at IS NULL", "LOWER(COALESCE(b.status,'')) NOT IN ('cancelled','canceled','void','batal')", "b.no_show_at IS NULL"}
	args := []any{tenantID}
	if q.From != "" {
		args = append(args, q.From, reportTZ(q))
		where = append(where, fmt.Sprintf("b.start_time >= ($%d::timestamp AT TIME ZONE $%d)", len(args)-1, len(args)))
	}
	if q.To != "" {
		args = append(args, q.To, reportTZ(q))
		where = append(where, fmt.Sprintf("b.start_time < (($%d::timestamp + INTERVAL '1 day') AT TIME ZONE $%d)", len(args)-1, len(args)))
	}
	rows, err := r.db.QueryxContext(ctx, `
		SELECT
			COALESCE(res.name, '-') AS name,
			COUNT(*) AS bookings,
			COALESCE(ROUND(SUM(EXTRACT(EPOCH FROM (b.end_time - b.start_time)) / 3600.0)::numeric, 1), 0) AS hours,
			COALESCE(SUM(b.grand_total), 0) AS revenue
		FROM bookings b
		LEFT JOIN resources res ON res.id = b.resource_id
		WHERE `+strings.Join(where, " AND ")+`
		GROUP BY name ORDER BY bookings DESC, name ASC LIMIT 100`, args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// TableUtilization - okupansi sisi POS dine-in: jumlah order & omzet per meja
// dalam rentang (exclude batal). Hanya order dine-in (punya meja).
func (r *Repository) TableUtilization(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	where := []string{
		"so.tenant_id = $1",
		"so.deleted_at IS NULL",
		"LOWER(COALESCE(so.status,'')) NOT IN ('cancelled','canceled','void','batal')",
		"LOWER(COALESCE(so.channel,'')) = 'dinein'",
	}
	args := []any{tenantID}
	if q.From != "" {
		args = append(args, q.From, reportTZ(q))
		where = append(where, fmt.Sprintf("COALESCE(so.completed_at, so.created_at) >= ($%d::timestamp AT TIME ZONE $%d)", len(args)-1, len(args)))
	}
	if q.To != "" {
		args = append(args, q.To, reportTZ(q))
		where = append(where, fmt.Sprintf("COALESCE(so.completed_at, so.created_at) < (($%d::timestamp + INTERVAL '1 day') AT TIME ZONE $%d)", len(args)-1, len(args)))
	}
	rows, err := r.db.QueryxContext(ctx, `
		SELECT
			COALESCE(NULLIF(so.table_label, ''), 'Tanpa meja') AS label,
			COUNT(*) AS orders,
			COALESCE(SUM(so.grand_total), 0) AS revenue
		FROM sales_orders so
		WHERE `+strings.Join(where, " AND ")+`
		GROUP BY label ORDER BY orders DESC, label ASC LIMIT 100`, args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// cancellationBaseSQL - CTE nota batal / no-show / perlu-refund (kebalikan CTE
// revenue yang justru mengecualikan status batal). Kolom `kind` mengklasifikasi
// baris, `reason` membawa alasan (booking). POS: hanya status batal.
func (r *Repository) cancellationBaseSQL() string {
	return `
		WITH report AS (
			SELECT
				'booking'::text AS tipe,
				b.id::text AS id,
				b.id::text AS ref,
				COALESCE(c.name, '-') AS customer,
				COALESCE(res.name, '-') AS resource,
				CASE
					WHEN b.no_show_at IS NOT NULL THEN 'no_show'
					WHEN LOWER(COALESCE(b.status, '')) IN ('cancelled','canceled','void','batal') THEN 'cancelled'
					WHEN b.needs_refund THEN 'refund'
					ELSE 'other'
				END AS kind,
				COALESCE(NULLIF(b.cancellation_reason, ''), NULLIF(b.needs_refund_reason, ''), '') AS reason,
				b.customer_id::text AS customer_id,
				COALESCE(c.phone, '') AS customer_phone,
				COALESCE(NULLIF(b.cancelled_by, ''), '') AS cancelled_by,
				COALESCE(b.grand_total, 0)::numeric AS total,
				COALESCE(b.paid_amount, 0)::numeric AS paid,
				COALESCE(b.cancelled_at, b.no_show_at, b.last_status_changed_at, b.created_at) AS tanggal
			FROM bookings b
			LEFT JOIN customers c ON c.id = b.customer_id
			LEFT JOIN resources res ON res.id = b.resource_id
			WHERE b.tenant_id = $1
			  AND b.deleted_at IS NULL
			  AND (
					LOWER(COALESCE(b.status, '')) IN ('cancelled','canceled','void','batal')
					OR b.no_show_at IS NOT NULL
					OR b.needs_refund = true
			  )
			UNION ALL
			SELECT
				'pos'::text AS tipe,
				so.id::text AS id,
				so.order_number AS ref,
				COALESCE(c.name, '-') AS customer,
				COALESCE(res.name, '-') AS resource,
				'cancelled'::text AS kind,
				''::text AS reason,
				so.customer_id::text AS customer_id,
				COALESCE(c.phone, '') AS customer_phone,
				''::text AS cancelled_by,
				COALESCE(so.grand_total, 0)::numeric AS total,
				COALESCE(so.paid_amount, 0)::numeric AS paid,
				COALESCE(so.updated_at, so.created_at) AS tanggal
			FROM sales_orders so
			LEFT JOIN customers c ON c.id = so.customer_id
			LEFT JOIN resources res ON res.id = so.resource_id
			WHERE so.tenant_id = $1
			  AND so.deleted_at IS NULL
			  AND LOWER(COALESCE(so.status, '')) IN ('cancelled','canceled','void','batal')
		)`
}

// CancellationReport - daftar + ringkasan nota batal/no-show/perlu-refund pada
// rentang. Ringkasan memisah jumlah & nilai per kind (cancelled/no_show/refund).
func (r *Repository) CancellationReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	q, offset := reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.cancellationBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:    "tanggal",
		SearchColumns: []string{"ref", "customer", "resource", "reason"},
		SourceColumn:  "tipe",
	}, tenantID)
	res, err := r.reportRows(ctx, base, "SELECT * FROM report", whereSQL, args, "ORDER BY tanggal DESC", q.PageSize, offset)
	if err != nil {
		return TenantReportRowsRes{}, err
	}
	summary := map[string]any{}
	if err := r.db.QueryRowxContext(ctx, base+` SELECT
			COUNT(*) FILTER (WHERE kind = 'cancelled') AS cancelled_count,
			COALESCE(SUM(total) FILTER (WHERE kind = 'cancelled'), 0) AS cancelled_value,
			COUNT(*) FILTER (WHERE kind = 'no_show') AS noshow_count,
			COALESCE(SUM(total) FILTER (WHERE kind = 'no_show'), 0) AS noshow_value,
			COUNT(*) FILTER (WHERE kind = 'refund') AS refund_count,
			COALESCE(SUM(paid) FILTER (WHERE kind = 'refund'), 0) AS refund_value
		FROM report`+whereSQL, args...).MapScan(summary); err != nil {
		return TenantReportRowsRes{}, err
	}
	res.Summary = normalizeReportRow(summary)
	return res, nil
}

// deletedBaseSQL - CTE transaksi TERHAPUS (soft-delete) booking & sales order:
// kebalikan CTE lain yang justru menyaring deleted_at IS NULL. Membawa siapa yang
// menghapus (deleted_by), alasan (deleted_reason), kapan (deleted_at), status &
// nilai terakhir sebelum dihapus - untuk laporan audit "Transaksi Dihapus".
func (r *Repository) deletedBaseSQL() string {
	return `
		WITH report AS (
			SELECT
				'booking'::text AS tipe,
				b.id::text AS id,
				b.id::text AS ref,
				COALESCE(c.name, '-') AS customer,
				COALESCE(res.name, '-') AS resource,
				b.status AS status,
				b.payment_status AS status_bayar,
				b.payment_method,
				'-'::text AS kasir,
				COALESCE(b.grand_total, 0)::numeric AS total,
				COALESCE(b.paid_amount, 0)::numeric AS paid,
				-- Piutang = total - yg benar-benar dibayar. balance_due booking = "sisa
				-- setelah DP" sejak dibuat → DP yg belum dibayar tak ikut terhitung.
				GREATEST(COALESCE(b.grand_total, 0) - COALESCE(b.paid_amount, 0), 0)::numeric AS sisa,
				COALESCE(NULLIF(b.deleted_by, ''), '-') AS deleted_by,
				COALESCE(NULLIF(b.deleted_reason, ''), '') AS deleted_reason,
				b.deleted_at AS tanggal
			FROM bookings b
			LEFT JOIN customers c ON c.id = b.customer_id
			LEFT JOIN resources res ON res.id = b.resource_id
			WHERE b.tenant_id = $1
			  AND b.deleted_at IS NOT NULL
			UNION ALL
			SELECT
				'pos'::text AS tipe,
				so.id::text AS id,
				so.order_number AS ref,
				COALESCE(c.name, '-') AS customer,
				COALESCE(res.name, '-') AS resource,
				so.status AS status,
				so.payment_status AS status_bayar,
				so.payment_method,
				COALESCE(NULLIF(u.name, ''), 'Kasir') AS kasir,
				COALESCE(so.grand_total, 0)::numeric AS total,
				COALESCE(so.paid_amount, 0)::numeric AS paid,
				COALESCE(so.balance_due, 0)::numeric AS sisa,
				COALESCE(NULLIF(so.deleted_by, ''), '-') AS deleted_by,
				COALESCE(NULLIF(so.deleted_reason, ''), '') AS deleted_reason,
				so.deleted_at AS tanggal
			FROM sales_orders so
			LEFT JOIN customers c ON c.id = so.customer_id
			LEFT JOIN resources res ON res.id = so.resource_id
			LEFT JOIN users u ON u.id = so.created_by_user_id
			WHERE so.tenant_id = $1
			  AND so.deleted_at IS NOT NULL
		)`
}

// DeletedTransactionsReport - daftar transaksi terhapus (soft-delete) pada rentang
// (berdasar deleted_at) + ringkasan jumlah/nilai per kanal & total uang yang sudah
// terbayar pada nota terhapus (indikator perlu-refund manual). Rentang mem-filter
// KAPAN dihapus, bukan kapan transaksi terjadi.
func (r *Repository) DeletedTransactionsReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	q, offset := reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.deletedBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:    "tanggal",
		SearchColumns: []string{"ref", "customer", "resource", "deleted_by", "deleted_reason"},
		SourceColumn:  "tipe",
	}, tenantID)
	res, err := r.reportRows(ctx, base, "SELECT * FROM report", whereSQL, args, "ORDER BY tanggal DESC", q.PageSize, offset)
	if err != nil {
		return TenantReportRowsRes{}, err
	}
	summary := map[string]any{}
	if err := r.db.QueryRowxContext(ctx, base+` SELECT
			COUNT(*) AS entries,
			COALESCE(SUM(total), 0) AS total,
			COALESCE(SUM(paid), 0) AS paid,
			COUNT(*) FILTER (WHERE tipe = 'booking') AS booking_count,
			COUNT(*) FILTER (WHERE tipe = 'pos') AS pos_count,
			COALESCE(SUM(paid) FILTER (WHERE paid > 0), 0) AS paid_value
		FROM report`+whereSQL, args...).MapScan(summary); err != nil {
		return TenantReportRowsRes{}, err
	}
	res.Summary = normalizeReportRow(summary)
	return res, nil
}

// TransactionFilterOptions - pilihan filter dinamis daftar transaksi pada periode:
// nama kasir yang ada transaksinya & metode bayar yang benar-benar dipakai (bukan
// daftar statis), agar filter selalu relevan per tenant.
func (r *Repository) TransactionFilterOptions(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TransactionFilterOptionsRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.revenueReportBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{DateColumn: "tanggal", SourceColumn: "tipe"}, tenantID)
	out := TransactionFilterOptionsRes{Kasir: []string{}, Methods: []map[string]any{}}
	if err := r.db.SelectContext(ctx, &out.Kasir, base+` SELECT kasir FROM report`+whereSQL+`
		GROUP BY kasir ORDER BY COUNT(*) DESC, kasir`, args...); err != nil {
		return out, err
	}
	rows, err := r.db.QueryxContext(ctx, base+` SELECT
			payment_method AS code,
			MAX(payment_method_label) AS label,
			COUNT(*) AS txn
		FROM report`+appendWhere(whereSQL, "COALESCE(payment_method, '') <> ''")+`
		GROUP BY payment_method ORDER BY txn DESC`, args...)
	if err != nil {
		return out, err
	}
	if out.Methods, err = scanReportRows(rows); err != nil {
		return out, err
	}
	return out, nil
}

// ReceivablesByCustomer - piutang (sisa > 0) dikelompokkan per pelanggan: jumlah
// nota, total sisa, sisa nota yang sudah DP (paid > 0) & nota tertua. Posisi saat
// ini (tanpa rentang periode), konsisten dengan AgingSummary.
func (r *Repository) ReceivablesByCustomer(ctx context.Context, tenantID uuid.UUID) (TenantSeriesRes, error) {
	rows, err := r.db.QueryxContext(ctx, r.revenueReportBaseSQL()+` SELECT
			COALESCE(customer_id, '') AS customer_id,
			CASE WHEN customer_id IS NULL THEN 'Tanpa pelanggan' ELSE MAX(customer) END AS customer,
			MAX(customer_phone) AS phone,
			COUNT(*) AS count,
			COALESCE(SUM(sisa), 0) AS amount,
			COALESCE(SUM(sisa) FILTER (WHERE paid > 0), 0) AS dp_amount,
			MIN(tanggal) AS oldest
		FROM report WHERE sisa > 0
		GROUP BY customer_id
		ORDER BY amount DESC
		LIMIT 200`, tenantID)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// ReceivablesForCustomer - semua nota bersisa (sisa > 0) milik satu pelanggan
// (posisi saat ini, lintas periode) untuk drill-down laporan Piutang.
// customerID "" = nota tanpa pelanggan. Filter/urut dikerjakan klien.
func (r *Repository) ReceivablesForCustomer(ctx context.Context, tenantID uuid.UUID, customerID string) (TenantSeriesRes, error) {
	rows, err := r.db.QueryxContext(ctx, r.revenueReportBaseSQL()+` SELECT * FROM report
		WHERE sisa > 0 AND COALESCE(customer_id, '') = $2
		ORDER BY tanggal ASC
		LIMIT 2000`, tenantID, customerID)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// CancellationInsight - ringkasan alasan batal/refund & pelanggan yang no-show
// pada periode (bahan keputusan: wajib DP / daftar hitam).
func (r *Repository) CancellationInsight(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (CancellationInsightRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.cancellationBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{DateColumn: "tanggal", SourceColumn: "tipe"}, tenantID)
	out := CancellationInsightRes{Reasons: []map[string]any{}, NoShowCustomers: []map[string]any{}}
	rows, err := r.db.QueryxContext(ctx, base+` SELECT
			COALESCE(NULLIF(BTRIM(reason), ''), 'Tanpa alasan') AS reason,
			COUNT(*) AS count,
			COALESCE(SUM(total), 0) AS value
		FROM report`+whereSQL+`
		GROUP BY 1 ORDER BY count DESC, value DESC LIMIT 20`, args...)
	if err != nil {
		return out, err
	}
	if out.Reasons, err = scanReportRows(rows); err != nil {
		return out, err
	}
	rows, err = r.db.QueryxContext(ctx, base+` SELECT
			customer_id,
			MAX(customer) AS customer,
			MAX(customer_phone) AS phone,
			COUNT(*) AS count,
			COALESCE(SUM(total), 0) AS value,
			MAX(tanggal) AS last
		FROM report`+appendWhere(whereSQL, "kind = 'no_show' AND customer_id IS NOT NULL")+`
		GROUP BY customer_id ORDER BY count DESC, last DESC LIMIT 50`, args...)
	if err != nil {
		return out, err
	}
	if out.NoShowCustomers, err = scanReportRows(rows); err != nil {
		return out, err
	}
	return out, nil
}

// DeletedByStaff - transaksi terhapus pada periode dikelompokkan per penghapus
// (jumlah nota, nilai, & yang sudah dibayar) - deteksi pola mencurigakan.
func (r *Repository) DeletedByStaff(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.deletedBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{DateColumn: "tanggal", SourceColumn: "tipe"}, tenantID)
	rows, err := r.db.QueryxContext(ctx, base+` SELECT
			deleted_by,
			COUNT(*) AS count,
			COALESCE(SUM(total), 0) AS total,
			COALESCE(SUM(paid), 0) AS paid
		FROM report`+whereSQL+`
		GROUP BY deleted_by ORDER BY count DESC, total DESC`, args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// appendWhere menambah syarat ke WHERE laporan (whereSQL kosong atau " WHERE ...").
func appendWhere(whereSQL, cond string) string {
	if whereSQL == "" {
		return " WHERE " + cond
	}
	return whereSQL + " AND " + cond
}

// profitLossCore menghitung satu periode Laba-Rugi (tanpa tren).
func (r *Repository) profitLossCore(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (ProfitLossRes, error) {
	var out ProfitLossRes
	// Nilai MapScan: numeric Postgres → string (lihat normalizeReportRow), COUNT → int64.
	f := func(m map[string]any, k string) float64 {
		switch v := m[k].(type) {
		case float64:
			return v
		case int64:
			return float64(v)
		case int:
			return float64(v)
		case string:
			n, _ := strconv.ParseFloat(strings.TrimSpace(v), 64)
			return n
		case []byte:
			n, _ := strconv.ParseFloat(strings.TrimSpace(string(v)), 64)
			return n
		}
		return 0
	}

	// Omzet (akrual): kotor, diskon, bersih, diterima, piutang.
	base := r.revenueReportBaseSQL()
	where, args := buildReportWhere(q, reportFilterOptions{DateColumn: "tanggal"}, tenantID)
	rev, err := r.revenueSummary(ctx, base, where, args)
	if err != nil {
		return out, err
	}
	out.NetSales = f(rev, "total")
	out.Discounts = f(rev, "discount_total")
	out.GrossSales = out.NetSales + out.Discounts
	out.Received = f(rev, "paid")
	out.Outstanding = f(rev, "outstanding")

	// Biaya operasional per kategori.
	expBase := `
		WITH report AS (
			SELECT e.expense_date AS tanggal,
				COALESCE(NULLIF(e.category, ''), 'Lainnya') AS kategori,
				COALESCE(e.amount, 0)::numeric AS jumlah
			FROM expenses e WHERE e.tenant_id = $1 AND e.source <> 'inventory_restock'
		)`
	ew, eargs := buildReportWhere(q, reportFilterOptions{DateColumn: "tanggal"}, tenantID)
	rows, err := r.db.QueryxContext(ctx, expBase+` SELECT kategori AS category, COALESCE(SUM(jumlah), 0) AS amount
		FROM report`+ew+` GROUP BY 1 ORDER BY amount DESC`, eargs...)
	if err != nil {
		return out, err
	}
	if out.ExpenseByCategory, err = scanReportRows(rows); err != nil {
		return out, err
	}
	for _, c := range out.ExpenseByCategory {
		out.Expenses += f(c, "amount")
	}
	spBase := `
		WITH report AS (
			SELECT e.expense_date AS tanggal, COALESCE(e.amount, 0)::numeric AS jumlah
			FROM expenses e WHERE e.tenant_id = $1 AND e.source = 'inventory_restock'
		)`
	sw, sargs := buildReportWhere(q, reportFilterOptions{DateColumn: "tanggal"}, tenantID)
	sp := map[string]any{}
	if err := r.db.QueryRowxContext(ctx, spBase+` SELECT COALESCE(SUM(jumlah), 0) AS total FROM report`+sw, sargs...).MapScan(sp); err != nil {
		return out, err
	}
	out.StockPurchases = f(normalizeReportRow(sp), "total")

	// HPP & susut dari ledger stok. unit_cost = snapshot saat mutasi; mutasi lama
	// (sebelum snapshot) memakai harga beli item saat ini.
	if err := r.db.GetContext(ctx, &out.InventoryEnabled,
		`SELECT COALESCE(inventory_enabled, false) FROM tenants WHERE id = $1`, tenantID); err != nil {
		return out, err
	}
	invBase := `
		WITH report AS (
			SELECT sm.created_at AS tanggal, sm.reason, sm.delta, sm.item_id,
				COALESCE(NULLIF(sm.unit_cost, 0), fi.cost_price, 0)::numeric AS cost
			FROM stock_movements sm
			JOIN fnb_items fi ON fi.id = sm.item_id
			WHERE sm.tenant_id = $1
		)`
	iw, iargs := buildReportWhere(q, reportFilterOptions{DateColumn: "tanggal"}, tenantID)
	inv := map[string]any{}
	if err := r.db.QueryRowxContext(ctx, invBase+` SELECT
			COALESCE(SUM(-delta * cost) FILTER (WHERE reason IN ('sale', 'void_return')), 0) AS cogs,
			COALESCE(SUM(-delta * cost) FILTER (WHERE reason IN ('waste', 'opname_adjust')), 0) AS shrink,
			COUNT(DISTINCT item_id) FILTER (WHERE reason = 'sale' AND cost = 0) AS no_cost
		FROM report`+iw, iargs...).MapScan(inv); err != nil {
		return out, err
	}
	inv = normalizeReportRow(inv)
	out.COGS = f(inv, "cogs")
	out.Shrinkage = f(inv, "shrink")
	out.ItemsWithoutCost = int(f(inv, "no_cost"))

	out.GrossProfit = out.NetSales - out.COGS
	out.NetProfit = out.GrossProfit - out.Expenses - out.Shrinkage
	return out, nil
}

// ProfitLoss - Laba-Rugi periode + tren 6 bulan terakhir (bulan berjalan s/d hari ini).
func (r *Repository) ProfitLoss(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (ProfitLossRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	loc, err := time.LoadLocation(reportTZ(q))
	if err != nil {
		loc = time.UTC
	}
	now := time.Now().In(loc)
	if q.From == "" || q.To == "" {
		q.From = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, loc).Format("2006-01-02")
		q.To = now.Format("2006-01-02")
	}
	out, err := r.profitLossCore(ctx, tenantID, q)
	if err != nil {
		return out, err
	}
	trend := make([]map[string]any, 0, 6)
	for i := 5; i >= 0; i-- {
		start := time.Date(now.Year(), now.Month()-time.Month(i), 1, 0, 0, 0, 0, loc)
		end := start.AddDate(0, 1, -1)
		if end.After(now) {
			end = now
		}
		mq := q
		mq.From, mq.To = start.Format("2006-01-02"), end.Format("2006-01-02")
		m, err := r.profitLossCore(ctx, tenantID, mq)
		if err != nil {
			return out, err
		}
		trend = append(trend, map[string]any{
			"month":        start.Format("2006-01"),
			"net_sales":    m.NetSales,
			"cogs":         m.COGS,
			"expenses":     m.Expenses + m.Shrinkage,
			"gross_profit": m.GrossProfit,
			"net_profit":   m.NetProfit,
		})
	}
	out.Trend = trend
	return out, nil
}

// AgingSummary - umur piutang SELURUH tenant (bukan per periode): jumlah nota &
// total sisa per bucket 0–7 / 8–30 / >30 hari, dihitung dari selisih NOW dan
// tanggal nota yang masih punya sisa (sisa > 0). Status batal sudah tereksklusi
// di CTE. Zona waktu tenant dipakai agar batas hari konsisten dgn laporan lain.
func (r *Repository) AgingSummary(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.revenueReportBaseSQL()
	// Aging tak bergantung rentang periode (piutang = posisi saat ini), jadi
	// hanya filter tenant + sisa > 0. args[0] = tenantID (dipakai CTE $1).
	args := []any{tenantID}
	args = append(args, reportTZ(q))
	tzArg := len(args)
	rows, err := r.db.QueryxContext(ctx, base+fmt.Sprintf(` SELECT
			CASE WHEN d <= 7 THEN '0_7' WHEN d <= 30 THEN '8_30' ELSE '30_plus' END AS bucket,
			COUNT(*) AS count,
			COALESCE(SUM(sisa), 0) AS amount
		FROM (
			SELECT sisa,
				GREATEST(0, DATE_PART('day', (now() AT TIME ZONE $%d) - (tanggal AT TIME ZONE $%d)))::int AS d
			FROM report WHERE sisa > 0
		) x GROUP BY 1`, tzArg, tzArg), args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// ChannelBreakdown - omzet, penerimaan & jumlah transaksi per kanal
// (booking / kasir / dinein / takeaway) dari CTE revenue gabungan.
func (r *Repository) ChannelBreakdown(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.revenueReportBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:    "tanggal",
		StatusColumns: []string{"status", "status_bayar"},
		MethodColumn:  "payment_method",
		SourceColumn:  "tipe",
	}, tenantID)
	rows, err := r.db.QueryxContext(ctx, base+` SELECT
			channel AS channel,
			COALESCE(SUM(total), 0) AS revenue,
			COALESCE(SUM(paid), 0) AS received,
			COUNT(*) AS txn
		FROM report`+whereSQL+` GROUP BY 1 ORDER BY revenue DESC`, args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// StaffBreakdown - omzet & jumlah transaksi per kasir (created_by_user_id → nama
// user). Booking: staf pembuat (event booking.created) atau "Online".
func (r *Repository) StaffBreakdown(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.revenueReportBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:    "tanggal",
		StatusColumns: []string{"status", "status_bayar"},
		MethodColumn:  "payment_method",
		SourceColumn:  "tipe",
	}, tenantID)
	rows, err := r.db.QueryxContext(ctx, base+` SELECT
			kasir AS kasir,
			COALESCE(SUM(total), 0) AS revenue,
			COALESCE(SUM(paid), 0) AS received,
			COUNT(*) AS txn
		FROM report`+whereSQL+` GROUP BY 1 ORDER BY revenue DESC`, args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// HourlyBreakdown - omzet & jumlah transaksi per jam (0–23) menurut zona tenant,
// untuk melihat jam ramai.
func (r *Repository) HourlyBreakdown(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.revenueReportBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:    "tanggal",
		StatusColumns: []string{"status", "status_bayar"},
		MethodColumn:  "payment_method",
		SourceColumn:  "tipe",
	}, tenantID)
	args = append(args, reportTZ(q))
	tzArg := len(args)
	rows, err := r.db.QueryxContext(ctx, base+fmt.Sprintf(` SELECT
			EXTRACT(HOUR FROM (tanggal AT TIME ZONE $%d))::int AS hour,
			COALESCE(SUM(total), 0) AS revenue,
			COALESCE(SUM(paid), 0) AS received,
			COUNT(*) AS txn
		FROM report`+whereSQL+` GROUP BY 1 ORDER BY 1`, tzArg), args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// PaymentBreakdown - penerimaan per metode bayar (SUM paid + COUNT) dari revenue.
func (r *Repository) PaymentBreakdown(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.revenueReportBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:    "tanggal",
		StatusColumns: []string{"status", "status_bayar"},
		SourceColumn:  "tipe",
	}, tenantID)
	// Resolusi label ramah: kode metode (mis. custom_xxxx) → display_name tenant,
	// agar laporan tak menampilkan kode mentah "Custom_xxxx". Fallback ke kode
	// bila metode sudah dihapus.
	args = append(args, tenantID)
	pmArg := len(args)
	rows, err := r.db.QueryxContext(ctx, base+` SELECT
			b.method AS method,
			COALESCE(NULLIF(pm.display_name, ''), b.method) AS label,
			b.amount AS amount,
			b.count AS count
		FROM (
			SELECT
				COALESCE(NULLIF(payment_method, ''), 'lainnya') AS method,
				COALESCE(SUM(paid), 0) AS amount,
				COUNT(*) AS count
			FROM report`+whereSQL+` GROUP BY 1 HAVING COALESCE(SUM(paid),0) <> 0
		) b
		LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = `+fmt.Sprintf("$%d", pmArg)+` AND pm.code = b.method
		ORDER BY b.amount DESC`, args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// ProductMix - produk terjual (POS): qty + omzet per item dalam rentang.
func (r *Repository) ProductMix(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	// Produk terjual = data kasir (sales_order_items) → kosong bila kanal booking.
	if q.Source == "booking" {
		return TenantSeriesRes{Items: []map[string]any{}}, nil
	}
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	where := []string{"o.tenant_id = $1", "o.deleted_at IS NULL", "LOWER(COALESCE(o.status,'')) NOT IN ('cancelled','canceled','void','batal')"}
	args := []any{tenantID}
	if q.From != "" {
		args = append(args, q.From, reportTZ(q))
		where = append(where, fmt.Sprintf("o.created_at >= ($%d::timestamp AT TIME ZONE $%d)", len(args)-1, len(args)))
	}
	if q.To != "" {
		args = append(args, q.To, reportTZ(q))
		where = append(where, fmt.Sprintf("o.created_at < (($%d::timestamp + INTERVAL '1 day') AT TIME ZONE $%d)", len(args)-1, len(args)))
	}
	// Kelompokkan per identitas produk, bukan teks snapshot nama. Satu produk
	// katalog (fnb_item_id / resource_item_id) yang pernah di-rename/recase bisa
	// punya beberapa varian item_name di baris order lama - tanpa ini report
	// memecahnya jadi >1 baris (mis. "BW Classic" vs "BW CLASSIC"). Untuk item
	// direct-sale tanpa referensi katalog, fallback ke nama ter-normalisasi.
	// Nama yang ditampilkan dipilih dari varian dengan qty terbanyak (kanonik).
	rows, err := r.db.QueryxContext(ctx, `
		WITH base AS (
			SELECT
				COALESCE(i.fnb_item_id::text, i.resource_item_id::text,
					'name:' || LOWER(TRIM(i.item_name))) AS grp,
				i.item_name AS item_name,
				-- Kategori = kategori menu di katalog (mis. "Kopi", "Pastry"), bukan
				-- item_type teknis ('fnb'). Item tanpa katalog/kategori → "Lainnya".
				COALESCE(NULLIF(BTRIM(fi.category), ''), 'Lainnya') AS category,
				i.quantity AS quantity,
				i.subtotal AS subtotal
			FROM sales_order_items i
			JOIN sales_orders o ON o.id = i.sales_order_id
			LEFT JOIN fnb_items fi ON fi.id = i.fnb_item_id
			WHERE `+strings.Join(where, " AND ")+`
		),
		agg AS (
			SELECT grp, MIN(category) AS category,
				COALESCE(SUM(quantity), 0) AS qty,
				COALESCE(SUM(subtotal), 0) AS revenue
			FROM base GROUP BY grp
		),
		nm AS (
			SELECT DISTINCT ON (grp) grp, item_name
			FROM (
				SELECT grp, item_name, SUM(quantity) AS q
				FROM base GROUP BY grp, item_name
			) t
			ORDER BY grp, q DESC, item_name ASC
		)
		SELECT nm.item_name AS name, agg.category AS category,
			agg.qty AS qty, agg.revenue AS revenue
		FROM agg JOIN nm ON nm.grp = agg.grp
		ORDER BY qty DESC, name ASC
		LIMIT 100`, args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// OptionMix - pilihan opsi menu terlaris (varian hibrida Fase 2): jumlah porsi
// & total tambahan harga per (grup, pilihan) dari snapshot metadata.options
// baris kasir. Mis. Wadah · Cup 312 porsi (+Rp858.000), Wadah · Gelas 540.
func (r *Repository) OptionMix(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	if q.Source == "booking" {
		return TenantSeriesRes{Items: []map[string]any{}}, nil
	}
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	where := []string{"o.tenant_id = $1", "o.deleted_at IS NULL", "LOWER(COALESCE(o.status,'')) NOT IN ('cancelled','canceled','void','batal')"}
	args := []any{tenantID}
	if q.From != "" {
		args = append(args, q.From, reportTZ(q))
		where = append(where, fmt.Sprintf("o.created_at >= ($%d::timestamp AT TIME ZONE $%d)", len(args)-1, len(args)))
	}
	if q.To != "" {
		args = append(args, q.To, reportTZ(q))
		where = append(where, fmt.Sprintf("o.created_at < (($%d::timestamp + INTERVAL '1 day') AT TIME ZONE $%d)", len(args)-1, len(args)))
	}
	rows, err := r.db.QueryxContext(ctx, `
		SELECT opt->>'group' AS "group", opt->>'choice' AS name,
			COALESCE(SUM(i.quantity), 0) AS qty,
			COALESCE(SUM(i.quantity * COALESCE((opt->>'price_delta')::numeric, 0)), 0) AS extra
		FROM sales_order_items i
		JOIN sales_orders o ON o.id = i.sales_order_id
		CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(i.metadata->'options') = 'array'
			THEN i.metadata->'options' ELSE '[]'::jsonb END) opt
		WHERE `+strings.Join(where, " AND ")+`
		GROUP BY 1, 2
		ORDER BY 1 ASC, qty DESC
		LIMIT 100`, args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

// ResourceMix - layanan/resource terlaris (booking): jumlah booking + omzet per
// resource dalam rentang. Padanan [ProductMix] untuk sisi reservasi.
func (r *Repository) ResourceMix(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	q, _ = reportQueryDefaults(q)
	// Layanan terbooking = data booking → kosong bila kanal kasir.
	if q.Source == "pos" {
		return TenantSeriesRes{Items: []map[string]any{}}, nil
	}
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	where := []string{"b.tenant_id = $1", "b.deleted_at IS NULL", "LOWER(COALESCE(b.status,'')) NOT IN ('cancelled','canceled','void','batal')"}
	args := []any{tenantID}
	if q.From != "" {
		args = append(args, q.From, reportTZ(q))
		where = append(where, fmt.Sprintf("COALESCE(b.start_time, b.created_at) >= ($%d::timestamp AT TIME ZONE $%d)", len(args)-1, len(args)))
	}
	if q.To != "" {
		args = append(args, q.To, reportTZ(q))
		where = append(where, fmt.Sprintf("COALESCE(b.start_time, b.created_at) < (($%d::timestamp + INTERVAL '1 day') AT TIME ZONE $%d)", len(args)-1, len(args)))
	}
	rows, err := r.db.QueryxContext(ctx, `
		SELECT
			COALESCE(NULLIF(res.name, ''), 'Tanpa nama') AS name,
			COALESCE(NULLIF(res.category, ''), 'layanan') AS category,
			COALESCE(COUNT(*), 0) AS qty,
			COALESCE(SUM(b.grand_total), 0) AS revenue
		FROM bookings b
		LEFT JOIN resources res ON res.id = b.resource_id
		WHERE `+strings.Join(where, " AND ")+`
		GROUP BY name, category
		ORDER BY qty DESC, name ASC
		LIMIT 100`, args...)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantSeriesRes{}, err
	}
	return TenantSeriesRes{Items: items}, nil
}

func (r *Repository) ListTenantExpenseReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	q, offset := reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := `
		WITH report AS (
			SELECT
				e.id::text AS ref,
				e.expense_date AS tanggal,
				e.title AS judul,
				e.category AS kategori,
				e.vendor,
				e.payment_method,
				COALESCE(e.amount, 0)::numeric AS jumlah,
				e.notes
			FROM expenses e
			WHERE e.tenant_id = $1
		)`
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:     "tanggal",
		SearchColumns:  []string{"ref", "judul", "kategori", "vendor", "payment_method", "notes"},
		MethodColumn:   "payment_method",
		CategoryColumn: "kategori",
	}, tenantID)
	res, err := r.reportRows(ctx, base, "SELECT * FROM report", whereSQL, args, "ORDER BY tanggal DESC", q.PageSize, offset)
	if err != nil {
		return TenantReportRowsRes{}, err
	}
	summary := map[string]any{}
	if err := r.db.QueryRowxContext(ctx, base+` SELECT COALESCE(SUM(jumlah), 0) AS total, COUNT(*) AS entries,
			COALESCE(SUM(jumlah) FILTER (WHERE ref IN (
				SELECT id::text FROM expenses WHERE tenant_id = $1 AND source = 'inventory_restock')), 0) AS stock_total
		FROM report`+whereSQL, args...).MapScan(summary); err != nil {
		return TenantReportRowsRes{}, err
	}
	// stock_total = bagian total dari pembelian stok (sudah via HPP; jangan
	// dikurangkan lagi saat menghitung laba).
	res.Summary = normalizeReportRow(summary)
	return res, nil
}

func (r *Repository) ListTenantTransactionReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	return r.ListTenantRevenueReport(ctx, tenantID, q)
}

func (r *Repository) ListTenantCustomerReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	q, offset := reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	// Laporan "Pelanggan" = pembeli teratas & frekuensi PADA PERIODE. Dibangun dari
	// transaksi nyata (booking + self-order/POS) lewat CTE `report` bersama, lalu
	// diagregasi per customer. Sebelumnya query membaca kolom customers difilter
	// `c.tenant_id = $1` → customer self-order (tenant_id NULL) tak muncul (list
	// kosong walau count > 0). JOIN customers otomatis membuang baris tanpa customer.
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:    "tanggal", // filter periode pada tanggal transaksi (bukan last_visit)
		SearchColumns: []string{"customer", "ref"},
	}, tenantID)
	base := r.revenueReportBaseSQL() + `, agg AS (
			SELECT
				customer_id,
				COUNT(*) AS kunjungan,
				COALESCE(SUM(total), 0)::numeric AS belanja,
				MAX(tanggal) AS terakhir
			FROM report` + whereSQL + `
			GROUP BY customer_id
		), cust AS (
			SELECT
				a.customer_id AS ref,
				COALESCE(NULLIF(c.name, ''), '-') AS nama,
				COALESCE(c.phone, '') AS phone,
				COALESCE(c.email, '') AS email,
				a.kunjungan AS kunjungan,
				a.belanja AS belanja,
				a.terakhir AS terakhir,
				c.created_at AS tanggal
			FROM agg a
			JOIN customers c ON c.id = a.customer_id::uuid
		)`

	var total int
	if err := r.db.GetContext(ctx, &total, base+` SELECT COUNT(*) FROM cust`, args...); err != nil {
		return TenantReportRowsRes{}, err
	}
	listArgs := append(append([]any{}, args...), q.PageSize, offset)
	rows, err := r.db.QueryxContext(ctx,
		base+fmt.Sprintf(` SELECT * FROM cust ORDER BY belanja DESC, terakhir DESC LIMIT $%d OFFSET $%d`, len(listArgs)-1, len(listArgs)),
		listArgs...)
	if err != nil {
		return TenantReportRowsRes{}, err
	}
	items, err := scanReportRows(rows)
	if err != nil {
		return TenantReportRowsRes{}, err
	}
	summary := map[string]any{}
	if err := r.db.QueryRowxContext(ctx, base+` SELECT COALESCE(SUM(belanja), 0) AS total_spent, COALESCE(SUM(kunjungan), 0) AS total_visits, COUNT(*) AS entries FROM cust`, args...).MapScan(summary); err != nil {
		return TenantReportRowsRes{}, err
	}
	return TenantReportRowsRes{Items: items, Total: total, Summary: normalizeReportRow(summary)}, nil
}

func (r *Repository) ListTenantLedgerEntries(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantLedgerReportRes, error) {
	q, offset := reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := `
		WITH report AS (
			SELECT *
			FROM tenant_ledger_entries
			WHERE tenant_id = $1
				AND source_type IN ('booking_payment', 'sales_order_payment', 'refund', 'payout', 'adjustment')
		)`
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:    "created_at",
		SearchColumns: []string{"source_ref", "midtrans_order_id", "midtrans_transaction_id", "transaction_status", "payment_type", "source_type", "status"},
		StatusColumns: []string{"status", "transaction_status"},
		MethodColumn:  "payment_type",
		SourceColumn:  "source_type",
	}, tenantID)

	var items []TenantLedgerEntry
	if err := r.db.SelectContext(ctx, &items, `
		`+base+`
		SELECT *
		FROM report`+whereSQL+`
		ORDER BY created_at DESC
		LIMIT $`+fmt.Sprint(len(args)+1)+` OFFSET $`+fmt.Sprint(len(args)+2),
		append(args, q.PageSize, offset)...,
	); err != nil {
		return TenantLedgerReportRes{}, err
	}

	var total int
	if err := r.db.GetContext(ctx, &total, `
		`+base+`
		SELECT COUNT(*)
		FROM report`+whereSQL,
		args...,
	); err != nil {
		return TenantLedgerReportRes{}, err
	}

	var summary TenantLedgerSummary
	if err := r.db.GetContext(ctx, &summary, `
		`+base+`
		SELECT
			COALESCE(SUM(CASE WHEN status = 'settled' AND direction = 'credit' THEN net_amount ELSE 0 END), 0)
				- COALESCE(SUM(CASE WHEN status = 'settled' AND direction = 'debit' THEN net_amount ELSE 0 END), 0) AS balance,
			COALESCE(SUM(CASE WHEN status = 'settled' AND direction = 'credit' THEN net_amount ELSE 0 END), 0) AS settled_credit,
			COALESCE(SUM(CASE WHEN status = 'settled' AND direction = 'debit' THEN net_amount ELSE 0 END), 0) AS settled_debit,
			COALESCE(SUM(CASE WHEN status = 'pending' AND direction = 'credit' THEN net_amount ELSE 0 END), 0) AS pending_credit,
			COALESCE(SUM(CASE WHEN status = 'pending' AND direction = 'debit' THEN net_amount ELSE 0 END), 0) AS pending_debit,
			COUNT(*) AS entries
		FROM report`+whereSQL,
		args...,
	); err != nil {
		return TenantLedgerReportRes{}, err
	}

	return TenantLedgerReportRes{Items: items, Total: total, Summary: summary}, nil
}

func (r *Repository) ListTenantMidtransNotifications(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantMidtransNotificationReportRes, error) {
	q, offset := reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := `
		WITH report AS (
			SELECT *
			FROM midtrans_notification_logs
			WHERE tenant_id = $1
				AND order_id NOT LIKE 'sub-%'
		)`
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:    "received_at",
		SearchColumns: []string{"order_id", "transaction_id", "transaction_status", "fraud_status", "payment_type", "processing_status", "error_message"},
		StatusColumns: []string{"transaction_status", "processing_status", "fraud_status"},
		MethodColumn:  "payment_type",
	}, tenantID)

	var items []MidtransNotificationLog
	if err := r.db.SelectContext(ctx, &items, `
		`+base+`
		SELECT *
		FROM report`+whereSQL+`
		ORDER BY received_at DESC
		LIMIT $`+fmt.Sprint(len(args)+1)+` OFFSET $`+fmt.Sprint(len(args)+2),
		append(args, q.PageSize, offset)...,
	); err != nil {
		return TenantMidtransNotificationReportRes{}, err
	}

	var total int
	if err := r.db.GetContext(ctx, &total, `
		`+base+`
		SELECT COUNT(*)
		FROM report`+whereSQL,
		args...,
	); err != nil {
		return TenantMidtransNotificationReportRes{}, err
	}

	return TenantMidtransNotificationReportRes{Items: items, Total: total}, nil
}

func (r *Repository) ListPendingManualPaymentAttempts(ctx context.Context, tenantID uuid.UUID) ([]BookingPaymentAttempt, error) {
	var items []BookingPaymentAttempt
	err := r.db.SelectContext(ctx, &items, `
		SELECT *
		FROM booking_payment_attempts
		WHERE tenant_id = $1
		  AND verification_type = 'manual'
		  AND status IN ('submitted', 'awaiting_verification', 'awaiting_platform_verification')
		ORDER BY created_at DESC`,
		tenantID,
	)
	return items, err
}

func (r *Repository) GetBookingNotificationContext(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID) (BookingNotificationContext, error) {
	var ctxData BookingNotificationContext
	err := sqlx.GetContext(ctx, exec, &ctxData, `
		SELECT
			b.id AS booking_id,
			b.tenant_id,
			b.customer_id,
			b.access_token,
			c.name AS customer_name,
			c.phone AS customer_phone,
			t.slug AS tenant_slug,
			res.name AS resource_name,
			b.grand_total,
			b.deposit_amount,
			b.paid_amount,
			b.balance_due,
			b.payment_status,
			b.status
		FROM bookings b
		JOIN customers c ON c.id = b.customer_id
		JOIN tenants t ON t.id = b.tenant_id
		JOIN resources res ON res.id = b.resource_id
		WHERE b.id = $1
		LIMIT 1`,
		bookingID,
	)
	return ctxData, err
}

func (r *Repository) GetBookingPaymentAttempt(ctx context.Context, exec sqlx.ExtContext, attemptID, tenantID uuid.UUID) (BookingPaymentAttempt, error) {
	var item BookingPaymentAttempt
	err := sqlx.GetContext(ctx, exec, &item, `
		SELECT *
		FROM booking_payment_attempts
		WHERE id = $1 AND tenant_id = $2
		LIMIT 1 FOR UPDATE`,
		attemptID, tenantID,
	)
	return item, err
}

func buildReferenceCode(prefix string) string {
	return fmt.Sprintf("%s-%d", prefix, time.Now().UnixNano())
}

func decodePaymentMethodMetadata(raw []byte) map[string]any {
	if len(raw) == 0 {
		return map[string]any{}
	}
	var payload map[string]any
	if err := json.Unmarshal(raw, &payload); err != nil {
		return map[string]any{}
	}
	return payload
}

func (r *Repository) updatePromoRedemptionStatus(ctx context.Context, exec sqlx.ExtContext, bookingID uuid.UUID, status string) error {
	_, err := exec.ExecContext(ctx, `
		UPDATE tenant_promo_redemptions
		SET status = $2::varchar(20),
			redeemed_at = CASE
				WHEN $2::varchar(20) = 'redeemed' THEN COALESCE(redeemed_at, NOW())
				ELSE redeemed_at
			END
		WHERE booking_id = $1`,
		bookingID, status,
	)
	return err
}

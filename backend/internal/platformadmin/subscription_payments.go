package platformadmin

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/subsettings"
)

func (r *Repository) GetSubscriptionPaymentConfig(ctx context.Context) (subsettings.Config, error) {
	return subsettings.Get(ctx, r.db)
}

func (r *Repository) UpdateSubscriptionPaymentConfig(ctx context.Context, cfg subsettings.Config) (subsettings.Config, error) {
	return subsettings.Update(ctx, r.db, cfg)
}

// SubscriptionPayment = satu tagihan langganan jalur manual (QRIS Bookinaja)
// untuk antrean verifikasi admin platform.
type SubscriptionPayment struct {
	ID              uuid.UUID  `db:"id" json:"id"`
	TenantID        uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	TenantName      string     `db:"tenant_name" json:"tenant_name"`
	TenantSlug      string     `db:"tenant_slug" json:"tenant_slug"`
	OrderID         string     `db:"order_id" json:"order_id"`
	Plan            string     `db:"plan" json:"plan"`
	BillingInterval string     `db:"billing_interval" json:"billing_interval"`
	Amount          int64      `db:"amount" json:"amount"`
	Status          string     `db:"status" json:"status"`
	ProofURL        string     `db:"proof_url" json:"proof_url"`
	PayerNote       string     `db:"payer_note" json:"payer_note"`
	ReviewNote      string     `db:"review_note" json:"review_note"`
	ReviewedBy      string     `db:"reviewed_by" json:"reviewed_by"`
	ReviewedAt      *time.Time `db:"reviewed_at" json:"reviewed_at,omitempty"`
	CreatedAt       time.Time  `db:"created_at" json:"created_at"`
}

// ListSubscriptionPayments mengambil tagihan langganan manual (opsional filter
// status). Default menampilkan yang menunggu verifikasi.
func (r *Repository) ListSubscriptionPayments(ctx context.Context, status string) ([]SubscriptionPayment, error) {
	where := "b.payment_method = 'manual_qris'"
	args := []any{}
	if s := strings.TrimSpace(status); s != "" && s != "all" {
		where += " AND b.status = $1"
		args = append(args, s)
	}
	var out []SubscriptionPayment
	err := r.db.SelectContext(ctx, &out, `
		SELECT b.id, b.tenant_id, t.name AS tenant_name, t.slug AS tenant_slug,
			b.order_id, b.plan, b.billing_interval, b.amount, b.status,
			b.proof_url, b.payer_note, b.review_note, b.reviewed_by, b.reviewed_at, b.created_at
		FROM billing_orders b JOIN tenants t ON t.id = b.tenant_id
		WHERE `+where+` ORDER BY b.created_at DESC LIMIT 200`, args...)
	return out, err
}

// ReviewSubscriptionPayment memverifikasi (approve) atau menolak tagihan manual.
// Approve → aktifkan/perpanjang langganan tenant (stack dari akhir periode aktif)
// dan tandai order paid. Reject → tandai rejected. Idempoten via cek status.
func (r *Repository) ReviewSubscriptionPayment(ctx context.Context, orderID string, approve bool, actor, note string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var o struct {
		TenantID uuid.UUID `db:"tenant_id"`
		Plan     string    `db:"plan"`
		Interval string    `db:"billing_interval"`
		Status   string    `db:"status"`
	}
	err = tx.GetContext(ctx, &o, `SELECT tenant_id, plan, billing_interval, status
		FROM billing_orders WHERE order_id = $1 AND payment_method = 'manual_qris' FOR UPDATE`, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		return errors.New("order langganan tidak ditemukan")
	}
	if err != nil {
		return err
	}
	if o.Status != "awaiting_verification" && o.Status != "pending" {
		return errors.New("order langganan sudah diproses")
	}

	newStatus := "rejected"
	if approve {
		newStatus = "paid"
		// Perpanjang dari akhir periode aktif bila masih berjalan, agar sisa
		// masa langganan tidak hangus.
		base := time.Now().UTC()
		var currentEnd sql.NullTime
		_ = tx.GetContext(ctx, &currentEnd, `SELECT subscription_current_period_end FROM tenants WHERE id = $1`, o.TenantID)
		if currentEnd.Valid && currentEnd.Time.After(base) {
			base = currentEnd.Time.UTC()
		}
		end := base.AddDate(0, 1, 0)
		if strings.ToLower(strings.TrimSpace(o.Interval)) == "annual" {
			end = base.AddDate(1, 0, 0)
		}
		start := time.Now().UTC()
		if _, err = tx.ExecContext(ctx, `
			UPDATE tenants
			SET plan = $2, subscription_status = 'active',
				subscription_current_period_start = $3,
				subscription_current_period_end = $4
			WHERE id = $1`, o.TenantID, o.Plan, start, end); err != nil {
			return err
		}
	}

	if _, err = tx.ExecContext(ctx, `
		UPDATE billing_orders
		SET status = $2, reviewed_by = $3, review_note = $4, reviewed_at = NOW(), updated_at = NOW()
		WHERE order_id = $1`, orderID, newStatus, reconciliationActor(actor), strings.TrimSpace(note)); err != nil {
		return err
	}
	return tx.Commit()
}

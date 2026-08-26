package billing

import (
	"context"
	"regexp"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

func TestApplyManualDepositPaymentRedeemsPromo(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock.New() error = %v", err)
	}
	t.Cleanup(func() {
		_ = db.Close()
	})

	repo := NewRepository(sqlx.NewDb(db, "sqlmock"))
	bookingID := uuid.New()

	mock.ExpectExec(regexp.QuoteMeta(`
		SELECT pg_advisory_xact_lock(hashtext('bkslot:' || resource_id::text)::bigint)
		FROM bookings
		WHERE id = $1 AND resource_id IS NOT NULL
	`)).
		WithArgs(bookingID).
		WillReturnResult(sqlmock.NewResult(0, 1))

	mock.ExpectExec(regexp.QuoteMeta(`
		UPDATE bookings
		SET payment_status = CASE
				WHEN GREATEST(grand_total - GREATEST(paid_amount, deposit_amount), 0) <= 0 THEN 'settled'
				WHEN deposit_amount > 0 THEN 'partial_paid'
				ELSE 'paid'
			END,
			status = CASE
				WHEN status = 'pending' AND EXISTS (
					SELECT 1 FROM bookings o
					WHERE o.resource_id = bookings.resource_id AND o.id <> bookings.id
					  AND o.status IN ('confirmed','active','ongoing','completed','no_show')
					  AND o.start_time < bookings.end_time AND o.end_time > bookings.start_time
				) THEN 'rejected'
				WHEN status = 'pending' THEN 'confirmed'
				ELSE status
			END,
			needs_refund = CASE WHEN status = 'pending' AND EXISTS (
				SELECT 1 FROM bookings o
				WHERE o.resource_id = bookings.resource_id AND o.id <> bookings.id
				  AND o.status IN ('confirmed','active','ongoing','completed','no_show')
				  AND o.start_time < bookings.end_time AND o.end_time > bookings.start_time
			) THEN TRUE ELSE needs_refund END,
			needs_refund_reason = CASE WHEN status = 'pending' AND EXISTS (
				SELECT 1 FROM bookings o
				WHERE o.resource_id = bookings.resource_id AND o.id <> bookings.id
				  AND o.status IN ('confirmed','active','ongoing','completed','no_show')
				  AND o.start_time < bookings.end_time AND o.end_time > bookings.start_time
			) THEN 'Slot keburu diambil booking lain — pembayaran perlu direfund.' ELSE needs_refund_reason END,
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
		WHERE id = $1`)).
		WithArgs(bookingID, "bank_transfer").
		WillReturnResult(sqlmock.NewResult(0, 1))

	mock.ExpectExec(regexp.QuoteMeta(`
		UPDATE tenant_promo_redemptions
		SET status = $2::varchar(20),
			redeemed_at = CASE
				WHEN $2::varchar(20) = 'redeemed' THEN COALESCE(redeemed_at, NOW())
				ELSE redeemed_at
			END
		WHERE booking_id = $1`)).
		WithArgs(bookingID, "redeemed").
		WillReturnResult(sqlmock.NewResult(0, 1))

	if err := repo.ApplyManualDepositPayment(context.Background(), repo.db, bookingID, "bank_transfer"); err != nil {
		t.Fatalf("ApplyManualDepositPayment() error = %v", err)
	}

	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("ExpectationsWereMet() error = %v", err)
	}
}

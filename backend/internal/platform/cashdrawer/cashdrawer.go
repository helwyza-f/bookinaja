// Package cashdrawer = penulisan mutasi laci (cash_movements) dari modul lain
// (sales, reservation) di dalam transaksi mereka, tanpa siklus import ke cash.
package cashdrawer

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// KindRefund = uang dikembalikan tunai ke pelanggan dari laci (pengurang kas).
const KindRefund = "refund"

// ErrNoOpenShift = refund tunai butuh shift kas terbuka (uang keluar dari laci).
var ErrNoOpenShift = errors.New("refund tunai butuh shift kas yang sedang buka - buka shift dulu, atau pilih transfer")

// RecordRefundTx mencatat refund tunai sebagai mutasi laci pada shift terbuka.
func RecordRefundTx(ctx context.Context, tx *sqlx.Tx, tenantID uuid.UUID, actor *uuid.UUID, amount int64, bookingID *uuid.UUID, reason string) error {
	if amount <= 0 {
		return nil
	}
	if actor == nil || *actor == uuid.Nil {
		return errors.New("refund tunai harus dilakukan oleh staf yang login")
	}
	var sessionID uuid.UUID
	err := tx.GetContext(ctx, &sessionID, `SELECT id FROM cash_sessions
		WHERE tenant_id = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1 FOR UPDATE`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNoOpenShift
	}
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO cash_movements
		(id, session_id, tenant_id, kind, amount, booking_id, reason, created_by, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
		uuid.New(), sessionID, tenantID, KindRefund, amount, bookingID, reason, *actor, time.Now())
	return err
}

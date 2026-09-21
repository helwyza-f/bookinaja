package platformadmin

import (
	"context"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

func newMockRepo(t *testing.T) (*Repository, sqlmock.Sqlmock, func()) {
	t.Helper()
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock.New() error = %v", err)
	}
	repo := &Repository{db: sqlx.NewDb(db, "sqlmock")}
	return repo, mock, func() { _ = db.Close() }
}

func reconRow(id, tenantID, attemptID uuid.UUID, status, settlement string) *sqlmock.Rows {
	return sqlmock.NewRows([]string{
		"id", "tenant_id", "source_type", "source_id", "payment_attempt_id",
		"gross_amount", "provider_fee", "provider_fee_rate_bps", "platform_fee", "net_amount",
		"reference_code", "status", "settlement_status", "tenant_name", "tenant_slug",
	}).AddRow(id, tenantID, "sales_order", uuid.New(), attemptID,
		int64(100000), int64(700), 70, int64(0), int64(99300),
		"SOMAN-1", status, settlement, "", "")
}

// Reject harus menandai rekonsiliasi rejected/cancelled dan mencatat audit,
// tanpa menyentuh ledger.
func TestFinalizeReconciliationReject(t *testing.T) {
	repo, mock, done := newMockRepo(t)
	defer done()
	id, tenantID, attemptID := uuid.New(), uuid.New(), uuid.New()

	mock.ExpectBegin()
	mock.ExpectQuery("SELECT r.\\*").WithArgs(id).
		WillReturnRows(reconRow(id, tenantID, attemptID, "awaiting_platform_verification", "not_ready"))
	mock.ExpectExec("UPDATE platform_payment_reconciliations").
		WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec("INSERT INTO qris_financial_audit_events").
		WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectCommit()

	if err := repo.FinalizePaymentReconciliation(context.Background(), id, false, "admin", "bukti tidak cocok"); err != nil {
		t.Fatalf("reject error = %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}

// Verify harus mengunci tenant, menghitung saldo, menulis ledger kredit, lalu audit.
func TestFinalizeReconciliationVerifyCreditsLedger(t *testing.T) {
	repo, mock, done := newMockRepo(t)
	defer done()
	id, tenantID, attemptID := uuid.New(), uuid.New(), uuid.New()

	mock.ExpectBegin()
	mock.ExpectQuery("SELECT r.\\*").WithArgs(id).
		WillReturnRows(reconRow(id, tenantID, attemptID, "awaiting_platform_verification", "not_ready"))
	mock.ExpectExec("pg_advisory_xact_lock").WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectQuery("SELECT COALESCE\\(SUM").WillReturnRows(
		sqlmock.NewRows([]string{"coalesce"}).AddRow(int64(0)))
	mock.ExpectExec("INSERT INTO tenant_ledger_entries").
		WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec("UPDATE platform_payment_reconciliations").
		WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec("INSERT INTO qris_financial_audit_events").
		WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectCommit()

	if err := repo.FinalizePaymentReconciliation(context.Background(), id, true, "admin", ""); err != nil {
		t.Fatalf("verify error = %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}

// Item yang sudah terminal tidak boleh diproses ulang.
func TestFinalizeReconciliationAlreadyProcessed(t *testing.T) {
	repo, mock, done := newMockRepo(t)
	defer done()
	id, tenantID, attemptID := uuid.New(), uuid.New(), uuid.New()

	mock.ExpectBegin()
	mock.ExpectQuery("SELECT r.\\*").WithArgs(id).
		WillReturnRows(reconRow(id, tenantID, attemptID, "verified", "available"))
	mock.ExpectRollback()

	if err := repo.FinalizePaymentReconciliation(context.Background(), id, true, "admin", ""); err == nil {
		t.Fatal("expected error for already processed reconciliation")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}

// Payout menolak withdrawal yang belum processing.
func TestUpdateWithdrawalPayoutRequiresProcessing(t *testing.T) {
	repo, mock, done := newMockRepo(t)
	defer done()
	id, tenantID := uuid.New(), uuid.New()

	mock.ExpectBegin()
	mock.ExpectQuery("SELECT w.\\*").WithArgs(id).WillReturnRows(
		sqlmock.NewRows([]string{"id", "tenant_id", "amount", "status", "bank_name", "account_name", "account_number", "tenant_name", "tenant_slug"}).
			AddRow(id, tenantID, int64(50000), "pending", "BCA", "Budi", "123", "", ""))
	mock.ExpectRollback()

	if err := repo.UpdateBalanceWithdrawal(context.Background(), id, "payout", "admin", "", "TRX-1", ""); err == nil {
		t.Fatal("expected error paying out a non-processing withdrawal")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}

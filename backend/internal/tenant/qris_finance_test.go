package tenant

import (
	"context"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

func newQRISRepo(t *testing.T) (*Repository, sqlmock.Sqlmock, func()) {
	t.Helper()
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock.New() error = %v", err)
	}
	return &Repository{db: sqlx.NewDb(db, "sqlmock")}, mock, func() { _ = db.Close() }
}

// Penarikan wajib ditolak bila rekening payout belum lengkap.
func TestCreateWithdrawalRequiresPayoutAccount(t *testing.T) {
	repo, mock, done := newQRISRepo(t)
	defer done()
	tenantID, actorID := uuid.New(), uuid.New()

	mock.ExpectBegin()
	mock.ExpectExec("pg_advisory_xact_lock").WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectQuery("SELECT COALESCE\\(payout_bank_name").WithArgs(tenantID).
		WillReturnRows(sqlmock.NewRows([]string{"a", "b", "c"}).AddRow("", "", ""))
	mock.ExpectRollback()

	if _, err := repo.CreateBookinajaWithdrawal(context.Background(), tenantID, actorID, 10000, ""); err == nil {
		t.Fatal("expected error when payout account is incomplete")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}

// Penarikan tidak boleh melebihi saldo tersedia (ledger - reserved).
func TestCreateWithdrawalRejectsOverAvailable(t *testing.T) {
	repo, mock, done := newQRISRepo(t)
	defer done()
	tenantID, actorID := uuid.New(), uuid.New()

	mock.ExpectBegin()
	mock.ExpectExec("pg_advisory_xact_lock").WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectQuery("SELECT COALESCE\\(payout_bank_name").WithArgs(tenantID).
		WillReturnRows(sqlmock.NewRows([]string{"a", "b", "c"}).AddRow("BCA", "Budi", "123"))
	mock.ExpectQuery("SELECT COALESCE\\(SUM\\(CASE WHEN direction").WithArgs(tenantID).
		WillReturnRows(sqlmock.NewRows([]string{"s"}).AddRow(int64(20000)))
	mock.ExpectQuery("SELECT COALESCE\\(SUM\\(amount").WithArgs(tenantID).
		WillReturnRows(sqlmock.NewRows([]string{"s"}).AddRow(int64(15000)))
	mock.ExpectRollback()

	// available = 20000 - 15000 = 5000; minta 6000 harus gagal.
	if _, err := repo.CreateBookinajaWithdrawal(context.Background(), tenantID, actorID, 6000, ""); err == nil {
		t.Fatal("expected error when amount exceeds available balance")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}

// Penarikan mengalokasikan saldo rekonsiliasi secara FIFO dalam transaksi yang sama.
func TestCreateWithdrawalAllocatesReconciliation(t *testing.T) {
	repo, mock, done := newQRISRepo(t)
	defer done()
	tenantID, actorID, reconciliationID := uuid.New(), uuid.New(), uuid.New()

	mock.ExpectBegin()
	mock.ExpectExec("pg_advisory_xact_lock").WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectQuery("SELECT COALESCE\\(payout_bank_name").WithArgs(tenantID).
		WillReturnRows(sqlmock.NewRows([]string{"a", "b", "c"}).AddRow("BCA", "Budi", "123"))
	mock.ExpectQuery("SELECT COALESCE\\(SUM\\(CASE WHEN direction").WithArgs(tenantID).
		WillReturnRows(sqlmock.NewRows([]string{"s"}).AddRow(int64(25000)))
	mock.ExpectQuery("SELECT COALESCE\\(SUM\\(amount").WithArgs(tenantID).
		WillReturnRows(sqlmock.NewRows([]string{"s"}).AddRow(int64(0)))
	mock.ExpectExec("INSERT INTO tenant_balance_withdrawals").WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectQuery("SELECT r.id").WithArgs(tenantID).
		WillReturnRows(sqlmock.NewRows([]string{"id", "available"}).AddRow(reconciliationID, int64(25000)))
	mock.ExpectExec("INSERT INTO tenant_balance_withdrawal_allocations").
		WithArgs(sqlmock.AnyArg(), reconciliationID, int64(10000)).
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectExec("UPDATE platform_payment_reconciliations").WithArgs(reconciliationID).
		WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec("INSERT INTO qris_financial_audit_events").WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectCommit()

	w, err := repo.CreateBookinajaWithdrawal(context.Background(), tenantID, actorID, 10000, "uji alokasi")
	if err != nil {
		t.Fatalf("CreateBookinajaWithdrawal() error = %v", err)
	}
	if w.Amount != 10000 || w.Status != "pending" {
		t.Fatalf("unexpected withdrawal: %+v", w)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}

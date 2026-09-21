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

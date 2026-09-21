package qrisnotify

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

func TestDetailURLUsesAdminReconciliationRoute(t *testing.T) {
	t.Setenv(adminURLEnv, "https://admin.example.com/")
	id := uuid.MustParse("01234567-89ab-cdef-0123-456789abcdef")
	want := "https://admin.example.com/reconciliation?id=" + id.String()
	if got := detailURL(id); got != want {
		t.Fatalf("detailURL()=%q want %q", got, want)
	}
}

func TestFormatRupiah(t *testing.T) {
	cases := map[int64]string{0: "Rp0", 700: "Rp700", 1000: "Rp1.000", 1234567: "Rp1.234.567"}
	for in, want := range cases {
		if got := formatRupiah(in); got != want {
			t.Fatalf("formatRupiah(%d)=%q want %q", in, got, want)
		}
	}
}

func TestBuildMessageContainsKeyFields(t *testing.T) {
	msg := buildMessage(ReconciliationNotice{
		ReconciliationID: uuid.New(),
		Amount:           150000,
		Reference:        "SOMAN-9",
		SourceType:       "sales_order",
		SourceCode:       "ORD-42",
	}, "Kopi Senja", "Budi")
	for _, want := range []string{"Kopi Senja", "Budi", "Rp150.000", "SOMAN-9", "Order ORD-42", "QRIS BOOKINAJA"} {
		if !strings.Contains(msg, want) {
			t.Fatalf("message missing %q:\n%s", want, msg)
		}
	}
}

type stubSender struct {
	ok    bool
	err   error
	calls int
}

func (s *stubSender) Send(target, message string) (bool, error) { s.calls++; return s.ok, s.err }

func newSvc(t *testing.T, sender Sender) (*Service, sqlmock.Sqlmock, func()) {
	t.Helper()
	t.Setenv("FONNTE_PAYMENT_RECONCILIATION_TARGET", "62800000000")
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock: %v", err)
	}
	return NewService(sqlx.NewDb(db, "sqlmock"), sender), mock, func() { _ = db.Close() }
}

func dueRows(id uuid.UUID, attempts int) *sqlmock.Rows {
	return sqlmock.NewRows([]string{"id", "target", "message", "attempts"}).
		AddRow(id, "62800000000", "halo", attempts)
}

// Kirim sukses menandai outbox 'sent'.
func TestDispatchSuccessMarksSent(t *testing.T) {
	sender := &stubSender{ok: true}
	svc, mock, done := newSvc(t, sender)
	defer done()
	id := uuid.New()

	mock.ExpectQuery("SELECT id, target, message, attempts").WillReturnRows(dueRows(id, 0))
	mock.ExpectExec("UPDATE qris_notification_outbox SET status='sent'").
		WithArgs(id).WillReturnResult(sqlmock.NewResult(0, 1))

	svc.DispatchDue(context.Background())
	if sender.calls != 1 {
		t.Fatalf("expected 1 send call, got %d", sender.calls)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet: %v", err)
	}
}

// Kirim gagal menjadwalkan ulang (status tetap pending, attempts+1).
func TestDispatchFailureSchedulesRetry(t *testing.T) {
	sender := &stubSender{ok: false, err: errors.New("timeout")}
	svc, mock, done := newSvc(t, sender)
	defer done()
	id := uuid.New()

	mock.ExpectQuery("SELECT id, target, message, attempts").WillReturnRows(dueRows(id, 0))
	mock.ExpectExec("UPDATE qris_notification_outbox").
		WithArgs(id, "pending", 1, "timeout", sqlmock.AnyArg()).
		WillReturnResult(sqlmock.NewResult(0, 1))

	svc.DispatchDue(context.Background())
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet: %v", err)
	}
}

// Setelah maxAttempts, kegagalan menjadi 'failed' permanen.
func TestDispatchFailurePermanentAfterMax(t *testing.T) {
	sender := &stubSender{ok: false, err: errors.New("timeout")}
	svc, mock, done := newSvc(t, sender)
	defer done()
	id := uuid.New()

	mock.ExpectQuery("SELECT id, target, message, attempts").WillReturnRows(dueRows(id, maxAttempts-1))
	mock.ExpectExec("UPDATE qris_notification_outbox").
		WithArgs(id, "failed", maxAttempts, "timeout", sqlmock.AnyArg()).
		WillReturnResult(sqlmock.NewResult(0, 1))

	svc.DispatchDue(context.Background())
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet: %v", err)
	}
}

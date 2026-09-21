package platformadmin

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

type atomicSalesVerifier struct{ callbackRan *bool }

func (v atomicSalesVerifier) PlatformVerifyManualPaymentTx(ctx context.Context, tx *sqlx.Tx, _, attemptID uuid.UUID, _ bool, _, _ string) (func(), error) {
	if _, err := tx.ExecContext(ctx, `UPDATE sales_order_payment_attempts SET status='verified' WHERE id=$1`, attemptID); err != nil {
		return nil, err
	}
	return func() { *v.callbackRan = true }, nil
}

func TestReviewReconciliationRollsBackSourceWhenLedgerFinalizeFails(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo, mock, done := newMockRepo(t)
	defer done()
	id, tenantID, attemptID := uuid.New(), uuid.New(), uuid.New()
	callbackRan := false
	h := NewHandler(nil, repo)
	h.salesVerifier = atomicSalesVerifier{callbackRan: &callbackRan}

	mock.ExpectQuery("SELECT r.\\*, t.name").WithArgs(id).
		WillReturnRows(reconRow(id, tenantID, attemptID, "awaiting_platform_verification", "not_ready"))
	mock.ExpectBegin()
	mock.ExpectExec("pg_advisory_xact_lock").WithArgs(tenantID.String()).WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectQuery("SELECT r.\\*, '' tenant_name").WithArgs(id).
		WillReturnRows(reconRow(id, tenantID, attemptID, "awaiting_platform_verification", "not_ready"))
	mock.ExpectExec("UPDATE sales_order_payment_attempts").WithArgs(attemptID).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec("pg_advisory_xact_lock").WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectQuery("SELECT COALESCE\\(SUM").WillReturnRows(sqlmock.NewRows([]string{"coalesce"}).AddRow(int64(0)))
	mock.ExpectExec("INSERT INTO tenant_ledger_entries").WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec("UPDATE platform_payment_reconciliations").WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec("INSERT INTO qris_financial_audit_events").WillReturnError(errors.New("audit unavailable"))
	mock.ExpectRollback()

	req := httptest.NewRequest(http.MethodPost, "/platform/payment-reconciliations/"+id.String()+"/verify", strings.NewReader(`{"note":"ok"}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = req
	c.Params = gin.Params{{Key: "id", Value: id.String()}}
	h.VerifyPaymentReconciliation(c)

	if w.Code != http.StatusConflict {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}
	if callbackRan {
		t.Fatal("post-commit callback ran although transaction rolled back")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}

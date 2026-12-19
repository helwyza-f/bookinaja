package wasender

import (
	"context"
	"encoding/base64"
	"errors"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/whatsapp"
	"github.com/jmoiron/sqlx"
)

func TestDisconnectRemovesToken(t *testing.T) {
	t.Setenv("WHATSAPP_SECRET_KEY", base64.StdEncoding.EncodeToString(make([]byte, 32)))
	enc, err := whatsapp.EncryptToken("tok")
	if err != nil {
		t.Fatal(err)
	}
	old := unsubscribeApp
	defer func() { unsubscribeApp = old }()
	for _, shared := range []bool{false, true} {
		calls := 0
		// Meta menolak (izin sudah dicabut) → token tetap harus terhapus.
		unsubscribeApp = func(_ context.Context, waba, tok string) error {
			calls++
			if waba != "W1" || tok != "tok" {
				t.Errorf("unsubscribe %q %q", waba, tok)
			}
			return errors.New("izin dicabut")
		}
		db, mock, _ := sqlmock.New()
		tid, acc := uuid.New(), uuid.New()
		mock.ExpectQuery(`FROM tenant_wa_sender`).WithArgs(tid).
			WillReturnRows(sqlmock.NewRows([]string{"tenant_id", "waba_account_id"}).AddRow(tid, acc))
		mock.ExpectQuery(`SELECT waba_id, phone_number_id, access_token_enc`).WithArgs(acc).
			WillReturnRows(sqlmock.NewRows([]string{"waba_id", "phone_number_id", "access_token_enc"}).AddRow("W1", "P1", enc))
		mock.ExpectQuery(`SELECT EXISTS`).WithArgs("W1", acc).
			WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(shared))
		mock.ExpectBegin()
		mock.ExpectExec(`DELETE FROM tenant_wa_sender`).WithArgs(tid).WillReturnResult(sqlmock.NewResult(0, 1))
		mock.ExpectExec(`UPDATE whatsapp_accounts SET access_token_enc=NULL`).WithArgs(tid).WillReturnResult(sqlmock.NewResult(0, 1))
		mock.ExpectCommit()
		if err := (&Service{db: sqlx.NewDb(db, "postgres")}).Disconnect(context.Background(), tid); err != nil {
			t.Fatal(err)
		}
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Error(err)
		}
		if want := map[bool]int{false: 1, true: 0}[shared]; calls != want {
			t.Errorf("shared=%v: unsubscribe dipanggil %d kali, want %d", shared, calls, want)
		}
		db.Close()
	}
}

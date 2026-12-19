package whatsapp

import (
	"context"
	"fmt"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

func tenantEvent(body string) []byte {
	return []byte(fmt.Sprintf(`{"entry":[{"changes":[{"value":{"metadata":{"phone_number_id":"PN1"},
		"contacts":[{"wa_id":"628111","profile":{"name":"Budi"}}],
		"messages":[{"id":"wamid.1","from":"628111","type":"text","text":{"body":%q}}],
		"calls":[{"id":"c1","event":"connect","direction":"USER_INITIATED","from":"628111"}],
		"statuses":[{"id":"wamid.0","status":"read"}]}}]}]}`, body))
}

// Chat & telepon ke nomor tenant tidak boleh disimpan, jadi lead, atau dibalas
// bot Bookinaja: sqlmock gagal bila ada query selain yang diharapkan.
func TestHandleEventTenantNumber(t *testing.T) {
	for _, tc := range []struct {
		body string
		opt  *bool
	}{
		{"Halo kak, besok masih ada slot?", nil},
		{"BERHENTI", ptr(true)},
		{"MULAI", ptr(false)},
	} {
		db, mock, err := sqlmock.New()
		if err != nil {
			t.Fatal(err)
		}
		acc := uuid.New()
		mock.ExpectQuery(`SELECT \* FROM whatsapp_accounts WHERE phone_number_id`).WithArgs("PN1").
			WillReturnRows(sqlmock.NewRows([]string{"id", "owner_type"}).AddRow(acc, "tenant"))
		if tc.opt != nil {
			mock.ExpectExec(`INSERT INTO whatsapp_contacts`).WithArgs(acc, "628111", "Budi", *tc.opt).
				WillReturnResult(sqlmock.NewResult(0, 1))
		}
		hook := false
		s := &Service{repo: NewRepository(sqlx.NewDb(db, "postgres"))}
		s.SetNewContactHook(func(context.Context, *Contact) { hook = true })
		s.SetInboundHook(func(context.Context, *Contact, *Message) { hook = true })
		if err := s.HandleEvent(context.Background(), tenantEvent(tc.body)); err != nil {
			t.Errorf("%q: %v", tc.body, err)
		}
		if hook {
			t.Errorf("%q: pelanggan tenant tak boleh masuk lead/inbox Bookinaja", tc.body)
		}
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Errorf("%q: %v", tc.body, err)
		}
		db.Close()
	}
}

func ptr(b bool) *bool { return &b }

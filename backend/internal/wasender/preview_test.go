package wasender

import (
	"context"
	"encoding/base64"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/whatsapp"
	"github.com/jmoiron/sqlx"
)

func TestTemplatesMatchParams(t *testing.T) {
	for _, d := range templateDefs {
		params := templateParams("Playdate Station", d.sample("Playdate Station", "playdatestation"))
		if n := len(placeholderRe.FindAllString(d.body, -1)); n != len(params) {
			t.Errorf("%s: %d placeholder, %d parameter", d.name, n, len(params))
		}
		// Meta menolak body yang diawali/diakhiri variabel.
		if strings.HasPrefix(d.body, "{{") || strings.HasSuffix(d.body, "}}") {
			t.Errorf("%s: body diawali/diakhiri variabel", d.name)
		}
		if got := renderTemplate(d.body, params); strings.Contains(got, "{{") {
			t.Errorf("%s: %s", d.name, got)
		}
	}
}

func TestPickTemplate(t *testing.T) {
	msg := templateDefs[0].sample("T", "t")
	for _, c := range []struct {
		st   map[string]string
		want string
	}{
		{map[string]string{msg.Template: approved, TemplateName: approved}, msg.Template},
		{map[string]string{msg.Template: pending, TemplateName: approved}, TemplateName},
		{map[string]string{msg.Template: approved}, msg.Template},
		{map[string]string{msg.Template: pending, TemplateName: "REJECTED"}, ""},
	} {
		if got, _, ok := pickTemplate(c.st, "T", msg); got != c.want || ok != (c.want != "") {
			t.Errorf("%v: dapat %q", c.st, got)
		}
	}
}

func TestSyncCreatesOnlyMissing(t *testing.T) {
	t.Setenv("WHATSAPP_SECRET_KEY", base64.StdEncoding.EncodeToString(make([]byte, 32)))
	enc, err := whatsapp.EncryptToken("tok")
	if err != nil {
		t.Fatal(err)
	}
	of, oc := fetchTemplates, createTemplate
	defer func() { fetchTemplates, createTemplate = of, oc }()
	fetchTemplates = func(context.Context, string, string) (map[string]string, error) {
		return map[string]string{TemplateName: approved, templateDefs[0].name: "REJECTED"}, nil
	}
	created := 0
	createTemplate = func(context.Context, string, string, any) (string, error) { created++; return "PENDING", nil }
	db, mock, _ := sqlmock.New()
	defer db.Close()
	tid, acc := uuid.New(), uuid.New()
	defer tplDrop(tid)
	mock.ExpectQuery(`SELECT waba_id`).WithArgs(acc).
		WillReturnRows(sqlmock.NewRows([]string{"waba_id", "phone_number_id", "access_token_enc"}).AddRow("W", "P", enc))
	mock.ExpectExec(`UPDATE tenant_wa_sender SET template_status`).WithArgs(tid, approved).WillReturnResult(sqlmock.NewResult(0, 1))
	x := &Sender{TenantID: tid, WABAAccountID: &acc}
	if err := (&Service{db: sqlx.NewDb(db, "postgres")}).syncTemplates(context.Background(), x); err != nil {
		t.Fatal(err)
	}
	if created != len(templateDefs)-1 {
		t.Errorf("template dibuat %d", created)
	}
	if allApproved(statuses(x)) {
		t.Error("belum semua disetujui")
	}
}

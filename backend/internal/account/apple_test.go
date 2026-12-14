package account

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"database/sql"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/auth"
	"github.com/jmoiron/sqlx"
)

func signApple(t *testing.T, key *rsa.PrivateKey, claims jwt.MapClaims) string {
	t.Helper()
	tok := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
	tok.Header["kid"] = "test-kid"
	s, err := tok.SignedString(key)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestVerifyAppleIdentity(t *testing.T) {
	key, _ := rsa.GenerateKey(rand.Reader, 2048)
	appleKeys.keys = map[string]*rsa.PublicKey{"test-kid": &key.PublicKey}
	appleKeys.fetched = time.Now()
	t.Setenv("APPLE_CLIENT_IDS", "id.bookinaja.app")
	base := func() jwt.MapClaims {
		return jwt.MapClaims{
			"iss": appleIssuer, "aud": "id.bookinaja.app", "sub": "001.abc",
			"email": "Owner@Example.com", "email_verified": "true",
			"exp": time.Now().Add(time.Hour).Unix(), "iat": time.Now().Unix(),
		}
	}
	id, err := verifyAppleIdentity(context.Background(), signApple(t, key, base()))
	if err != nil || id.Subject != "001.abc" || id.Email != "owner@example.com" || !id.EmailVerified {
		t.Fatalf("valid token: id=%+v err=%v", id, err)
	}
	bad := map[string]func(jwt.MapClaims){
		"audience lain": func(c jwt.MapClaims) { c["aud"] = "com.lain.app" },
		"issuer lain":   func(c jwt.MapClaims) { c["iss"] = "https://evil.example" },
		"kedaluwarsa":   func(c jwt.MapClaims) { c["exp"] = time.Now().Add(-time.Hour).Unix() },
	}
	for name, mut := range bad {
		c := base()
		mut(c)
		if _, err := verifyAppleIdentity(context.Background(), signApple(t, key, c)); err == nil {
			t.Errorf("%s: seharusnya ditolak", name)
		}
	}
	other, _ := rsa.GenerateKey(rand.Reader, 2048)
	if _, err := verifyAppleIdentity(context.Background(), signApple(t, other, base())); err == nil {
		t.Error("tanda tangan kunci lain seharusnya ditolak")
	}
}

func TestAppleAuthCreatesAccountWithLongSubject(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	appleKeys.keys = map[string]*rsa.PublicKey{"test-kid": &key.PublicKey}
	appleKeys.fetched = time.Now()
	t.Setenv("APPLE_CLIENT_IDS", "id.bookinaja.app")

	subject := strings.Repeat("x", 64)
	email := "owner@example.com"
	now := time.Now().UTC().Truncate(time.Second)
	accountID := uuid.New()
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	svc := NewService(NewRepository(sqlx.NewDb(db, "sqlmock")), &auth.Service{})

	mock.ExpectQuery("WHERE apple_subject").WithArgs(subject).
		WillReturnRows(sqlmock.NewRows([]string{"id"}))
	mock.ExpectQuery("WHERE email").WithArgs(email).
		WillReturnRows(sqlmock.NewRows([]string{"id"}))
	mock.ExpectQuery("INSERT INTO accounts").
		WithArgs(sqlmock.AnyArg(), "owner", email, "", sqlmock.AnyArg(), nil,
			sqlmock.AnyArg(), true, "", "", "", "", "", "", "", subject).
		WillReturnRows(sqlmock.NewRows([]string{"id", "email", "password_setup_required"}).
			AddRow(accountID, email, true))
	mock.ExpectQuery("UPDATE accounts SET updated_at").WithArgs(accountID).
		WillReturnRows(sqlmock.NewRows([]string{"updated_at"}).AddRow(now))

	token := signApple(t, key, jwt.MapClaims{
		"iss": appleIssuer, "aud": "id.bookinaja.app", "sub": subject,
		"email": email, "email_verified": true, "exp": now.Add(time.Hour).Unix(),
	})
	result, err := svc.AppleAuth(context.Background(), AppleAuthReq{IDToken: token})
	if err != nil {
		t.Fatal(err)
	}
	if !result.IsNewAccount || result.Token == "" || !result.Account.PasswordSetupRequired ||
		!result.Account.UpdatedAt.Equal(now) {
		t.Fatalf("unexpected Apple signup response: %+v", result.Account)
	}

	mock.ExpectQuery("UPDATE accounts SET updated_at").WithArgs(accountID).
		WillReturnRows(sqlmock.NewRows([]string{"updated_at"}))
	if token, err := svc.issueAccountLogin(context.Background(), &result.Account); token != "" || !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("expected login to fail after concurrent cleanup, token issued=%t, error=%v", token != "", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

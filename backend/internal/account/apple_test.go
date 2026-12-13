package account

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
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

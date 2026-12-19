package account

import (
	"context"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

// Sign in with Apple: app iOS mengirim identity token (JWT RS256) dari Apple.
// Token diverifikasi dengan kunci publik Apple (JWKS), issuer Apple, dan
// audience = bundle ID app (APPLE_CLIENT_IDS, dipisah koma).

const (
	appleIssuer  = "https://appleid.apple.com"
	appleKeysURL = "https://appleid.apple.com/auth/keys"
)

type AppleAuthReq struct {
	IDToken string `json:"id_token" binding:"required"`
	// Nama hanya diberikan Apple pada login pertama (tidak ada di token).
	Name        string       `json:"name"`
	Attribution *Attribution `json:"attribution"`
}

type appleIdentity struct {
	Subject       string
	Email         string
	EmailVerified bool
}

var appleKeys struct {
	sync.Mutex
	keys    map[string]*rsa.PublicKey
	fetched time.Time
}

func appleAudiences() []string {
	raw := strings.TrimSpace(os.Getenv("APPLE_CLIENT_IDS"))
	if raw == "" {
		raw = "id.bookinaja.app"
	}
	var out []string
	for _, v := range strings.Split(raw, ",") {
		if v = strings.TrimSpace(v); v != "" {
			out = append(out, v)
		}
	}
	return out
}

func appleKey(ctx context.Context, kid string) (*rsa.PublicKey, error) {
	appleKeys.Lock()
	defer appleKeys.Unlock()
	if k, ok := appleKeys.keys[kid]; ok && time.Since(appleKeys.fetched) < 24*time.Hour {
		return k, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, appleKeysURL, nil)
	if err != nil {
		return nil, err
	}
	res, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	if err != nil {
		return nil, fmt.Errorf("gagal mengambil kunci Apple: %w", err)
	}
	defer res.Body.Close()
	var body struct {
		Keys []struct {
			Kid string `json:"kid"`
			N   string `json:"n"`
			E   string `json:"e"`
		} `json:"keys"`
	}
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		return nil, fmt.Errorf("kunci Apple tidak valid: %w", err)
	}
	keys := map[string]*rsa.PublicKey{}
	for _, k := range body.Keys {
		n, err1 := base64.RawURLEncoding.DecodeString(k.N)
		e, err2 := base64.RawURLEncoding.DecodeString(k.E)
		if err1 != nil || err2 != nil {
			continue
		}
		keys[k.Kid] = &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: int(new(big.Int).SetBytes(e).Int64())}
	}
	appleKeys.keys, appleKeys.fetched = keys, time.Now()
	if k, ok := keys[kid]; ok {
		return k, nil
	}
	return nil, errors.New("kunci Apple untuk token ini tidak ditemukan")
}

func verifyAppleIdentity(ctx context.Context, rawToken string) (*appleIdentity, error) {
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" {
		return nil, errors.New("token Apple wajib diisi")
	}
	claims := jwt.MapClaims{}
	_, err := jwt.ParseWithClaims(rawToken, claims, func(t *jwt.Token) (interface{}, error) {
		kid, _ := t.Header["kid"].(string)
		return appleKey(ctx, kid)
	},
		jwt.WithValidMethods([]string{"RS256"}),
		jwt.WithIssuer(appleIssuer),
		jwt.WithExpirationRequired(),
	)
	if err != nil {
		return nil, fmt.Errorf("token Apple tidak valid: %w", err)
	}
	aud, _ := claims.GetAudience()
	okAud := false
	for _, a := range aud {
		for _, want := range appleAudiences() {
			if a == want {
				okAud = true
			}
		}
	}
	if !okAud {
		return nil, errors.New("token Apple bukan untuk aplikasi ini")
	}
	sub, _ := claims.GetSubject()
	id := &appleIdentity{Subject: strings.TrimSpace(sub)}
	if email, _ := claims["email"].(string); strings.TrimSpace(email) != "" {
		id.Email = strings.ToLower(strings.TrimSpace(email))
	}
	switch v := claims["email_verified"].(type) {
	case bool:
		id.EmailVerified = v
	case string:
		id.EmailVerified = v == "true"
	}
	if id.Subject == "" {
		return nil, errors.New("token Apple tanpa subject")
	}
	return id, nil
}

// AppleAuth masuk/daftar dengan akun Apple: cari via apple_subject, lalu via
// email (tautkan), atau buat akun baru (email sudah diverifikasi Apple).
func (s *Service) AppleAuth(ctx context.Context, req AppleAuthReq) (*AuthResponse, error) {
	identity, err := verifyAppleIdentity(ctx, req.IDToken)
	if err != nil {
		return nil, err
	}
	account, err := s.repo.GetAccountByAppleSubject(ctx, identity.Subject)
	if err != nil {
		return nil, err
	}
	isNew := false
	if account == nil {
		if identity.Email == "" {
			return nil, errors.New("email Apple tidak tersedia, coba masuk dengan email")
		}
		if !identity.EmailVerified {
			return nil, errors.New("email Apple harus sudah terverifikasi")
		}
		now := time.Now()
		existing, err := s.repo.GetAccountByEmail(ctx, identity.Email)
		if err != nil {
			return nil, err
		}
		if existing != nil {
			if err := s.repo.LinkAppleSubject(ctx, existing.ID, identity.Subject); err != nil {
				return nil, err
			}
			account = existing
		} else {
			name := strings.TrimSpace(req.Name)
			if name == "" {
				name = strings.Split(identity.Email, "@")[0]
			}
			hash, err := bcrypt.GenerateFromPassword([]byte(uuid.NewString()), bcrypt.DefaultCost)
			if err != nil {
				return nil, err
			}
			acc := Account{
				ID:                    uuid.New(),
				Name:                  name,
				Email:                 identity.Email,
				PasswordHash:          string(hash),
				AppleSubject:          &identity.Subject,
				EmailVerifiedAt:       &now,
				PasswordSetupRequired: true,
			}
			req.Attribution.applyTo(&acc)
			account, err = s.repo.CreateAccount(ctx, acc)
			if err != nil {
				return nil, err
			}
			isNew = true
			s.sendWelcomeEmailAsync(account)
		}
	}
	token, err := s.issueAccountLogin(ctx, account)
	if err != nil {
		return nil, err
	}
	return &AuthResponse{Token: token, Account: *account, IsNewAccount: isNew}, nil
}

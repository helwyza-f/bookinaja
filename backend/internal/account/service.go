package account

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/auth"
	platformenv "github.com/helwiza/backend/internal/platform/env"
	"github.com/helwiza/backend/internal/platform/fonnte"
	"github.com/helwiza/backend/internal/platform/mailer"
	"github.com/helwiza/backend/internal/platformadmin"
	"github.com/helwiza/backend/internal/referral"
	"github.com/helwiza/backend/internal/tenant"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
	"google.golang.org/api/idtoken"
)

const accountEmailActionTTL = 30 * time.Minute

const accountEmailActionVerify = "verify-email"

const accountEmailActionReset = "reset-password"

var errAccountEmailNotVerified = errors.New("email akun belum diverifikasi")

type Service struct {
	repo       *Repository
	authSvc    *auth.Service
	redis      *redis.Client
	mailer     mailer.Provider
	emailAudit *platformadmin.Repository
}

type serviceOption func(*Service)

var onboardingSteps = []string{
	"workspace",
	"template",
	"resource",
	"business",
	"payments",
	"first-booking",
	"done",
}

func WithRedisClient(rdb *redis.Client) serviceOption {
	return func(s *Service) {
		s.redis = rdb
	}
}

func WithMailer(provider mailer.Provider) serviceOption {
	return func(s *Service) {
		s.mailer = provider
	}
}

func WithEmailAudit(logger *platformadmin.Repository) serviceOption {
	return func(s *Service) {
		s.emailAudit = logger
	}
}

func NewService(repo *Repository, authSvc *auth.Service, opts ...serviceOption) *Service {
	svc := &Service{repo: repo, authSvc: authSvc}
	for _, opt := range opts {
		if opt != nil {
			opt(svc)
		}
	}
	return svc
}

func (s *Service) Signup(ctx context.Context, req SignupReq) (*SignupResponse, error) {
	name := strings.TrimSpace(req.Name)
	email := strings.ToLower(strings.TrimSpace(req.Email))
	password := strings.TrimSpace(req.Password)
	if name == "" {
		name = defaultAccountNameFromEmail(email)
	}

	if email == "" || len(password) < 6 {
		return nil, errors.New("email dan password minimal 6 karakter wajib diisi")
	}

	existing, err := s.repo.GetAccountByEmail(ctx, email)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		if existing.EmailVerifiedAt == nil {
			// Belum punya bisnis → verifikasi belum dikirim; arahkan login utk
			// lanjut ke "Buat bisnis" (akun dihapus otomatis bila >7 hari diam).
			if n, _ := s.repo.CountAccountMemberships(ctx, existing.ID); n == 0 {
				return nil, errors.New("email ini sudah terdaftar. Masuk dengan password kamu untuk lanjut membuat bisnis")
			}
			return nil, errors.New("email ini sudah terdaftar tapi belum diverifikasi. Cek inbox atau kirim ulang verifikasi")
		}
		return nil, errors.New("email sudah terdaftar")
	}

	hashed, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}

	newAccount := Account{
		ID:           uuid.New(),
		Name:         name,
		Email:        email,
		Phone:        strings.TrimSpace(req.Phone),
		PasswordHash: string(hashed),
	}
	req.Attribution.applyTo(&newAccount)
	account, err := s.repo.CreateAccount(ctx, newAccount)
	if err != nil {
		return nil, err
	}

	// Saat daftar: kirim email SELAMAT DATANG (akun langsung aktif). Link
	// verifikasi TIDAK dikirim di sini - dikirim on-demand nanti lewat langkah
	// "Verifikasi email" di Setup (sebelum Terbitkan). Best-effort.
	emailSent := true
	message := "Akun Bookinaja dibuat & aktif. Selamat bergabung!"
	if err := s.sendWelcomeEmail(ctx, account); err != nil {
		log.Printf("[account] email sambutan: %v", err)
		emailSent = false
	}

	// Terbitkan token langsung → owner langsung masuk (tanpa login ulang).
	// Best-effort: bila gagal, client fallback ke login manual.
	token, err := s.authSvc.GenerateAccountToken(account.ID)
	if err != nil {
		token = ""
	}

	return &SignupResponse{
		Account:              *account,
		VerificationRequired: true, // masih perlu - tapi sebagai syarat publish, bukan login
		EmailSent:            emailSent,
		Message:              message,
		Token:                token,
	}, nil
}

// masterKeyMatches mengecek master key platform (ter-hash di DB). Aman bila
// dependency belum terpasang atau master key belum di-set → selalu false.
func (s *Service) masterKeyMatches(ctx context.Context, password string) bool {
	if s.emailAudit == nil {
		return false
	}
	ok, err := s.emailAudit.VerifyMasterKey(ctx, password)
	return err == nil && ok
}

func (s *Service) Login(ctx context.Context, req LoginReq) (*AuthResponse, error) {
	email := strings.ToLower(strings.TrimSpace(req.Email))
	password := strings.TrimSpace(req.Password)
	if email == "" || password == "" {
		return nil, errors.New("email dan password wajib diisi")
	}

	account, err := s.repo.GetAccountByEmail(ctx, email)
	if err != nil {
		return nil, err
	}
	if account == nil {
		return nil, errors.New("email atau password tidak valid")
	}
	// Master key (kunci total pemilik platform): lolos bila password cocok dgn
	// master key (ter-hash di platform_feature_settings, dirotasi dari panel
	// admin) walau bcrypt gagal. Mati total bila belum di-set.
	if bcrypt.CompareHashAndPassword([]byte(account.PasswordHash), []byte(password)) != nil {
		if !s.masterKeyMatches(ctx, password) {
			return nil, errors.New("email atau password tidak valid")
		}
		log.Printf("[MASTER-KEY] admin login sebagai account=%s email=%s", account.ID, email)
	}
	// Verifikasi email DITUNDA (bukan syarat login): owner boleh masuk & menyiapkan
	// bisnis walau belum verified. Gerbang verifikasi ada di readiness Terbitkan.

	token, err := s.issueAccountLogin(ctx, account)
	if err != nil {
		return nil, err
	}
	return &AuthResponse{Token: token, Account: *account}, nil
}

// ChangePassword mengganti password akun yang sedang login. Wajib menyertakan
// password lama yang benar. Berlaku untuk owner maupun staff (keduanya account).
func (s *Service) ChangePassword(ctx context.Context, accountID uuid.UUID, oldPassword, newPassword string) error {
	oldPassword = strings.TrimSpace(oldPassword)
	newPassword = strings.TrimSpace(newPassword)
	if len(newPassword) < 6 {
		return errors.New("password baru minimal 6 karakter")
	}
	account, err := s.repo.GetAccountByID(ctx, accountID)
	if err != nil {
		return err
	}
	if account == nil {
		return errors.New("akun tidak ditemukan")
	}
	if strings.TrimSpace(account.PasswordHash) == "" {
		return errors.New("akun ini login tanpa password (mis. Google); atur lewat metode lain")
	}
	if bcrypt.CompareHashAndPassword([]byte(account.PasswordHash), []byte(oldPassword)) != nil {
		return errors.New("password lama salah")
	}
	hashed, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	return s.repo.UpdateAccountPassword(ctx, accountID, string(hashed))
}

// SetupPassword menyetel password akun pertama kali TANPA password lama. Hanya
// diizinkan saat akun memang belum punya password sendiri (PasswordSetupRequired,
// mis. baru daftar via Google). Setelah ini akun bisa login via email+password;
// flag di-nolkan oleh UpdateAccountPassword.
func (s *Service) SetupPassword(ctx context.Context, accountID uuid.UUID, newPassword string) error {
	newPassword = strings.TrimSpace(newPassword)
	if len(newPassword) < 6 {
		return errors.New("password minimal 6 karakter")
	}
	account, err := s.repo.GetAccountByID(ctx, accountID)
	if err != nil {
		return err
	}
	if account == nil {
		return errors.New("akun tidak ditemukan")
	}
	if !account.PasswordSetupRequired {
		return errors.New("akun ini sudah punya password. Pakai ganti password (butuh password lama)")
	}
	hashed, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	return s.repo.UpdateAccountPassword(ctx, accountID, string(hashed))
}

func (s *Service) RequestEmailVerification(ctx context.Context, email string) (*EmailVerificationResponse, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" {
		return nil, errors.New("email wajib diisi")
	}

	account, err := s.repo.GetAccountByEmail(ctx, email)
	if err != nil {
		return nil, err
	}
	if account == nil {
		return &EmailVerificationResponse{
			Email:   email,
			Message: "Kalau akun tersedia, email verifikasi akan dikirim ke inbox kamu.",
		}, nil
	}
	if account.EmailVerifiedAt != nil {
		return &EmailVerificationResponse{
			Email:   email,
			Message: "Email akun ini sudah aktif. Silakan login.",
		}, nil
	}
	// Verifikasi baru berguna setelah punya bisnis (syarat Terbitkan). Akun
	// tanpa bisnis dapat jawaban umum yg sama tanpa email terkirim, supaya
	// tak jadi pintu kirim email berulang ke alamat yg belum tentu valid.
	if n, err := s.repo.CountAccountMemberships(ctx, account.ID); err != nil {
		return nil, err
	} else if n == 0 {
		return &EmailVerificationResponse{
			Email:   email,
			Message: "Kalau akun tersedia, email verifikasi akan dikirim ke inbox kamu.",
		}, nil
	}
	if !s.allowVerificationSend(ctx, email) {
		return nil, errors.New("tunggu sebentar sebelum kirim ulang link verifikasi")
	}
	if err := s.sendVerificationEmail(ctx, account); err != nil {
		return nil, err
	}
	return &EmailVerificationResponse{
		Email:   email,
		Message: "Link verifikasi baru sudah dikirim. Cek inbox dan folder spam.",
	}, nil
}

func (s *Service) VerifyEmail(ctx context.Context, token string) (*EmailVerificationResponse, error) {
	payload, err := s.consumeEmailAction(ctx, accountEmailActionVerify, strings.TrimSpace(token))
	if err != nil {
		return nil, err
	}

	accountID, err := uuid.Parse(fmt.Sprintf("%v", payload["account_id"]))
	if err != nil {
		return nil, fmt.Errorf("token verifikasi email tidak valid")
	}
	email := strings.ToLower(strings.TrimSpace(fmt.Sprintf("%v", payload["email"])))
	if email == "" {
		return nil, fmt.Errorf("token verifikasi email tidak valid")
	}

	account, err := s.repo.MarkAccountEmailVerified(ctx, accountID, email)
	if err != nil {
		return nil, fmt.Errorf("email belum berhasil diverifikasi")
	}
	if account == nil {
		return nil, fmt.Errorf("email akun sudah berubah. Minta verifikasi baru ya")
	}
	return &EmailVerificationResponse{
		Email:   account.Email,
		Message: "Email akun berhasil diverifikasi. Sekarang kamu bisa login.",
	}, nil
}

// RequestPasswordReset mengirim link reset password ke email akun (owner MAUPUN
// staff - keduanya account). Respons selalu sukses-samar (tak membocorkan
// keterdaftaran email). Link mengarah ke /reset-password?token=… (deep-link app).
func (s *Service) RequestPasswordReset(ctx context.Context, email string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" {
		return errors.New("email wajib diisi")
	}
	account, err := s.repo.GetAccountByEmail(ctx, email)
	if err != nil {
		return errors.New("permintaan reset belum bisa diproses")
	}
	if account == nil {
		// Email tak terdaftar → diam saja (anti-enumerasi akun).
		return nil
	}
	// Catatan: akun Google (password acak / password_setup_required) TETAP boleh
	// reset - inilah jalan masuk bagi owner yang kehilangan akses Google untuk
	// menyetel password lalu login via email.
	token := uuid.NewString()
	if err := s.storeEmailAction(ctx, accountEmailActionReset, token, map[string]any{
		"account_id": account.ID.String(),
		"email":      email,
	}); err != nil {
		return errors.New("kami belum bisa menyiapkan reset saat ini")
	}
	resetURL := accountResetPasswordURL(token)
	html := fmt.Sprintf(
		"<p>Halo %s,</p><p>Kami menerima permintaan reset password akun Bookinaja kamu.</p><p><a href=\"%s\">Atur password baru</a></p><p>Link ini berlaku 30 menit. Abaikan bila bukan kamu.</p>",
		safeAccountHTML(account.Name), resetURL,
	)
	text := fmt.Sprintf(
		"Halo %s,\n\nAtur password baru akun Bookinaja kamu (berlaku 30 menit):\n%s\n\nAbaikan bila bukan kamu.",
		account.Name, resetURL,
	)
	return s.sendAccountAuthEmail(ctx, email, "Reset password Bookinaja", html, text, "account_reset_password", "account_reset_password")
}

// VerifyPasswordReset menyetel password akun baru dari token link email.
func (s *Service) VerifyPasswordReset(ctx context.Context, token, newPassword string) error {
	newPassword = strings.TrimSpace(newPassword)
	if len(newPassword) < 6 {
		return errors.New("password baru minimal 6 karakter")
	}
	payload, err := s.consumeEmailAction(ctx, accountEmailActionReset, strings.TrimSpace(token))
	if err != nil {
		return err
	}
	accountID, err := uuid.Parse(fmt.Sprintf("%v", payload["account_id"]))
	if err != nil {
		return errors.New("token reset tidak valid")
	}
	hashed, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return errors.New("gagal mengamankan password")
	}
	return s.repo.UpdateAccountPassword(ctx, accountID, string(hashed))
}

func (s *Service) GoogleAuth(ctx context.Context, req GoogleAuthReq) (*AuthResponse, error) {
	identity, err := verifyGoogleIdentity(ctx, req.IDToken)
	if err != nil {
		return nil, err
	}
	if !identity.EmailVerified || identity.Email == "" {
		return nil, errors.New("email Google harus sudah terverifikasi")
	}

	account, err := s.repo.GetAccountByGoogleSubject(ctx, identity.Subject)
	if err != nil {
		return nil, err
	}

	now := time.Now()
	isNew := false
	if account == nil {
		existing, err := s.repo.GetAccountByEmail(ctx, identity.Email)
		if err != nil {
			return nil, err
		}
		if existing != nil {
			account, err = s.repo.LinkGoogleAccount(ctx, existing.ID, identity.Subject, identity.Name, identity.Email, &now)
			if err != nil {
				return nil, err
			}
		} else {
			passwordHash, err := bcrypt.GenerateFromPassword([]byte(fmt.Sprintf("google:%s:%s", identity.Subject, uuid.NewString())), bcrypt.DefaultCost)
			if err != nil {
				return nil, err
			}
			subject := identity.Subject
			googleAccount := Account{
				ID:            uuid.New(),
				Name:          identity.Name,
				Email:         identity.Email,
				PasswordHash:  string(passwordHash),
				GoogleSubject: &subject,
				// Email Google sudah terverifikasi Google → tandai verified.
				EmailVerifiedAt: &now,
				// Password di atas ACAK (hanya utk memenuhi NOT NULL). Tandai
				// bahwa akun ini belum punya password sendiri, supaya app bisa
				// menuntun alur "Buat password" & login email bisa dipakai nanti.
				PasswordSetupRequired: true,
			}
			req.Attribution.applyTo(&googleAccount)
			account, err = s.repo.CreateAccount(ctx, googleAccount)
			if err != nil {
				return nil, err
			}
			isNew = true
			s.sendWelcomeEmailAsync(account)
			// notif grup dikirim saat bisnis pertama dibuat (registrasi lengkap).
		}
	}

	token, err := s.issueAccountLogin(ctx, account)
	if err != nil {
		return nil, err
	}
	return &AuthResponse{Token: token, Account: *account, IsNewAccount: isNew}, nil
}

func (s *Service) Me(ctx context.Context, accountID uuid.UUID) (*AuthMeResponse, error) {
	account, err := s.repo.GetAccountByID(ctx, accountID)
	if err != nil {
		return nil, err
	}
	if account == nil {
		return nil, errors.New("akun tidak ditemukan")
	}

	workspaces, err := s.repo.ListWorkspacesByAccountID(ctx, accountID)
	if err != nil {
		return nil, err
	}

	return &AuthMeResponse{Account: *account, Workspaces: workspaces}, nil
}

type googleIdentity struct {
	Subject       string
	Email         string
	Name          string
	EmailVerified bool
}

func verifyGoogleIdentity(ctx context.Context, rawToken string) (*googleIdentity, error) {
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" {
		return nil, errors.New("token Google wajib diisi")
	}

	var lastErr error
	for _, audience := range googleAudiences() {
		payload, err := idtoken.Validate(ctx, rawToken, audience)
		if err != nil {
			lastErr = err
			continue
		}

		identity := &googleIdentity{Subject: strings.TrimSpace(payload.Subject)}
		if payload.Claims != nil {
			if email, _ := payload.Claims["email"].(string); strings.TrimSpace(email) != "" {
				identity.Email = strings.ToLower(strings.TrimSpace(email))
			}
			if name, _ := payload.Claims["name"].(string); strings.TrimSpace(name) != "" {
				identity.Name = strings.TrimSpace(name)
			}
			switch value := payload.Claims["email_verified"].(type) {
			case bool:
				identity.EmailVerified = value
			case string:
				identity.EmailVerified = strings.EqualFold(strings.TrimSpace(value), "true")
			}
		}

		if identity.Subject == "" {
			return nil, errors.New("identitas Google belum valid")
		}
		if identity.Name == "" && identity.Email != "" {
			identity.Name = strings.Split(identity.Email, "@")[0]
		}
		return identity, nil
	}

	if lastErr != nil {
		return nil, errors.New("token Google tidak valid")
	}
	return nil, errors.New("Google client ID belum dikonfigurasi")
}

func googleAudiences() []string {
	raw := []string{
		os.Getenv("GOOGLE_CLIENT_ID_WEB"),
		os.Getenv("GOOGLE_CLIENT_ID_IOS"),
		os.Getenv("GOOGLE_CLIENT_ID_ANDROID"),
	}
	out := make([]string, 0, len(raw))
	seen := map[string]struct{}{}
	for _, item := range raw {
		item = strings.TrimSpace(item)
		if item == "" {
			continue
		}
		if _, exists := seen[item]; exists {
			continue
		}
		seen[item] = struct{}{}
		out = append(out, item)
	}
	return out
}

func (s *Service) sendVerificationEmail(ctx context.Context, account *Account) error {
	if account == nil {
		return fmt.Errorf("akun tidak ditemukan")
	}
	if account.EmailVerifiedAt != nil {
		return nil
	}

	email := strings.ToLower(strings.TrimSpace(account.Email))
	if email == "" {
		return fmt.Errorf("email akun belum tersedia")
	}

	token := uuid.NewString()
	if err := s.storeEmailAction(ctx, accountEmailActionVerify, token, map[string]any{
		"account_id": account.ID.String(),
		"email":      email,
	}); err != nil {
		return fmt.Errorf("kami belum bisa menyiapkan verifikasi email saat ini")
	}

	verifyURL := accountEmailVerifyURL(token)
	html := fmt.Sprintf(
		"<p>Halo %s,</p><p>Verifikasi email ini untuk bisa menerbitkan bisnismu di Bookinaja.</p><p><a href=\"%s\">Verifikasi email</a></p><p>Link ini berlaku 30 menit.</p>",
		safeAccountHTML(account.Name),
		verifyURL,
	)
	text := fmt.Sprintf(
		"Halo %s,\n\nVerifikasi email untuk bisa menerbitkan bisnismu di Bookinaja (berlaku 30 menit):\n%s",
		account.Name,
		verifyURL,
	)

	return s.sendAccountAuthEmail(ctx, email, "Verifikasi email Bookinaja", html, text, "account_verify_email", "account_verify_email")
}

// sendWelcomeEmailAsync untuk daftar lewat Google/Apple: tidak menahan login.
func (s *Service) sendWelcomeEmailAsync(account *Account) {
	if account == nil {
		return
	}
	cp := *account
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		if err := s.sendWelcomeEmail(ctx, &cp); err != nil {
			log.Printf("[account] email sambutan: %v", err)
		}
	}()
}

// sendWelcomeEmail: email sambutan saat daftar. Akun langsung aktif (verifikasi
// ditunda), jadi TIDAK memuat link verifikasi - hanya menyambut & mengarahkan
// masuk aplikasi. Link verifikasi dikirim terpisah via [sendVerificationEmail].
func (s *Service) sendWelcomeEmail(ctx context.Context, account *Account) error {
	if account == nil {
		return fmt.Errorf("akun tidak ditemukan")
	}
	email := strings.ToLower(strings.TrimSpace(account.Email))
	if email == "" {
		return fmt.Errorf("email akun belum tersedia")
	}
	help := "https://wa.me/"
	if s.emailAudit != nil {
		help = s.emailAudit.SupportWALink(ctx, "Halo Bookinaja, saya baru daftar dan butuh bantuan.")
	}
	html := fmt.Sprintf(
		"<p>Halo %s,</p><p>Selamat bergabung di Bookinaja! Akun kamu sudah <b>aktif</b> dan siap dipakai.</p><p>Masuk ke aplikasi untuk mulai menyiapkan bisnismu, atur menu/resource, metode bayar, lalu terbitkan halamanmu.</p><p><b>Kelola bisnis dari HP</b>: notifikasi booking &amp; pembayaran masuk, kasir, dan cetak nota ke printer Bluetooth. Download aplikasi Bookinaja di <a href=\"https://play.google.com/store/apps/details?id=id.bookinaja.app\">Google Play</a>, lalu masuk pakai akun yang sama. Versi iPhone segera hadir.</p><p><b>Bingung mulai dari mana?</b> <a href=\"%s\">Chat tim kami di WhatsApp</a>, nanti kami bantu siapkan. Gratis.</p><p>Sampai jumpa di dashboard 👋</p>",
		safeAccountHTML(account.Name), safeAccountHTML(help),
	)
	text := fmt.Sprintf(
		"Halo %s,\n\nSelamat bergabung di Bookinaja! Akun kamu sudah aktif dan siap dipakai.\nMasuk ke aplikasi untuk mulai menyiapkan bisnismu, lalu terbitkan halamanmu.\n\nKelola bisnis dari HP (notifikasi booking, kasir, cetak nota): download aplikasi Bookinaja di Google Play https://play.google.com/store/apps/details?id=id.bookinaja.app lalu masuk pakai akun yang sama. Versi iPhone segera hadir.\n\nBingung mulai dari mana? Chat tim kami di WhatsApp, gratis: %s\n",
		account.Name, help,
	)
	return s.sendAccountAuthEmail(ctx, email, "Selamat datang di Bookinaja 🎉", html, text, "account_welcome", "account_welcome")
}

func (s *Service) storeEmailAction(ctx context.Context, action, token string, payload map[string]any) error {
	if s.redis == nil {
		return fmt.Errorf("verifikasi email sedang mengalami kendala")
	}

	raw, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("payload verifikasi email tidak valid")
	}
	key := accountEmailActionRedisKey(action, token)
	if err := s.redis.Set(ctx, key, raw, accountEmailActionTTL).Err(); err != nil {
		return fmt.Errorf("verifikasi email sedang mengalami kendala")
	}
	return nil
}

func (s *Service) consumeEmailAction(ctx context.Context, action, token string) (map[string]any, error) {
	if s.redis == nil {
		return nil, fmt.Errorf("verifikasi email sedang mengalami kendala")
	}

	key := accountEmailActionRedisKey(action, token)
	var raw string
	err := s.redis.Watch(ctx, func(tx *redis.Tx) error {
		value, err := tx.Get(ctx, key).Result()
		if err != nil {
			return err
		}
		_, err = tx.TxPipelined(ctx, func(pipe redis.Pipeliner) error {
			pipe.Del(ctx, key)
			return nil
		})
		if err != nil {
			return err
		}
		raw = value
		return nil
	}, key)
	if err == redis.Nil || errors.Is(err, redis.TxFailedErr) {
		return nil, fmt.Errorf("link sudah kedaluwarsa atau tidak valid")
	}
	if err != nil {
		return nil, fmt.Errorf("verifikasi email sedang mengalami kendala")
	}

	var payload map[string]any
	if err := json.Unmarshal([]byte(raw), &payload); err != nil {
		return nil, fmt.Errorf("payload email tidak valid")
	}
	return payload, nil
}

func (s *Service) sendAccountAuthEmail(ctx context.Context, to, subject, html, text, eventKey, templateKey string) error {
	if s.mailer == nil || !s.mailer.Enabled() {
		return fmt.Errorf("layanan email belum dikonfigurasi")
	}

	req := mailer.SendRequest{
		To:      []string{strings.TrimSpace(to)},
		Subject: strings.TrimSpace(subject),
		HTML:    strings.TrimSpace(html),
		Text:    strings.TrimSpace(text),
		Tags: map[string]string{
			"source":       "account_auth",
			"event_key":    strings.TrimSpace(eventKey),
			"template_key": strings.TrimSpace(templateKey),
		},
	}

	var logID string
	var err error
	if s.emailAudit != nil {
		logID, err = s.emailAudit.CreateEmailLog(ctx, platformadmin.CreateEmailLogInput{
			Provider:       "resend",
			Source:         "account_auth",
			EventKey:       eventKey,
			TemplateKey:    templateKey,
			Recipient:      strings.TrimSpace(to),
			Subject:        strings.TrimSpace(subject),
			Status:         "queued",
			RequestPayload: req,
			Tags:           req.Tags,
		})
		if err != nil {
			return fmt.Errorf("gagal mencatat log email")
		}
	}

	resp, err := s.mailer.Send(ctx, req)
	if err != nil {
		if s.emailAudit != nil && logID != "" {
			_ = s.emailAudit.UpdateEmailLogDispatch(ctx, logID, "", "failed", err.Error())
		}
		return fmt.Errorf("email verifikasi belum berhasil dikirim")
	}
	if s.emailAudit != nil && logID != "" {
		if err := s.emailAudit.UpdateEmailLogDispatch(ctx, logID, resp.ID, "accepted", ""); err != nil {
			log.Printf("[account] status log email: %v", err)
		}
	}
	return nil
}

func defaultAccountNameFromEmail(email string) string {
	local := strings.TrimSpace(strings.Split(strings.ToLower(email), "@")[0])
	if local == "" {
		return "Owner"
	}

	parts := strings.FieldsFunc(local, func(r rune) bool {
		return r == '.' || r == '_' || r == '-' || r == '+'
	})
	if len(parts) == 0 {
		return "Owner"
	}

	words := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		words = append(words, strings.ToUpper(part[:1])+part[1:])
	}
	if len(words) == 0 {
		return "Owner"
	}
	return strings.Join(words, " ")
}

func accountEmailActionRedisKey(action, token string) string {
	return fmt.Sprintf("account:email:%s:%s", strings.TrimSpace(action), strings.TrimSpace(token))
}

func accountEmailVerifyURL(token string) string {
	return platformenv.PlatformURL("/verify-email?token=" + url.QueryEscape(strings.TrimSpace(token)))
}

func accountResetPasswordURL(token string) string {
	return platformenv.PlatformURL("/reset-password?token=" + url.QueryEscape(strings.TrimSpace(token)))
}

func safeAccountHTML(value string) string {
	value = strings.TrimSpace(value)
	value = strings.ReplaceAll(value, "&", "&amp;")
	value = strings.ReplaceAll(value, "<", "&lt;")
	value = strings.ReplaceAll(value, ">", "&gt;")
	value = strings.ReplaceAll(value, "\"", "&quot;")
	return value
}

func (s *Service) CreateWorkspace(ctx context.Context, accountID uuid.UUID, req CreateWorkspaceReq) (*CreateWorkspaceResponse, error) {
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return nil, errors.New("nama workspace wajib diisi")
	}

	slug := normalizeSlug(req.Slug)
	explicitSlug := slug != "" // owner mengetik alamat manual (lewat "Ubah alamat")
	if slug == "" {
		slug = normalizeSlug(name)
	}
	if slug == "" {
		return nil, errors.New("slug workspace tidak valid")
	}
	// Slug yang DITURUNKAN otomatis dari nama tak boleh jadi jalan buntu: dua
	// bisnis bernama sama akan menghasilkan slug sama. Bila bentrok, pilih varian
	// unik (slug-2, slug-3, …) sendiri. Slug yang diketik EKSPLISIT sengaja tetap
	// error di bawah agar owner sadar & bisa ganti sendiri.
	if !explicitSlug {
		unique, err := s.availableSlug(ctx, slug)
		if err != nil {
			return nil, err
		}
		slug = unique
	}

	whatsappNumber, err := normalizeBusinessWhatsapp(req.WhatsappNumber)
	if err != nil {
		return nil, err
	}

	// Kategori sengaja dibiarkan kosong bila owner belum memilih - supaya gerbang
	// publikasi bisa mendeteksi "belum pilih kategori" sebagai langkah wajib.
	// Downstream (discovery/feed) sudah aman: pakai COALESCE/'lainnya' sbagai
	// fallback. Jangan set default 'gaming_hub' yang menyamarkan pilihan kosong.
	category := strings.TrimSpace(req.BusinessCategory)

	// Referral v2: kode divalidasi di depan (termasuk alias kode lama), atribusi
	// dicatat setelah workspace jadi (agar cek self-referral via owner bisa jalan).
	referralCode := strings.TrimSpace(req.ReferralCode)
	if referralCode != "" {
		if _, err := referral.Resolve(ctx, s.repo.db, referralCode); err != nil {
			if errors.Is(err, referral.ErrInvalidCode) {
				return nil, errors.New("kode referral tidak valid")
			}
			return nil, err
		}
	}
	var referredBy *uuid.UUID

	workspace := Workspace{
		ID:               uuid.New(),
		TenantID:         uuid.Nil,
		OwnerUserID:      uuid.Nil,
		Name:             name,
		Slug:             slug,
		BusinessCategory: category,
		BusinessType:     "",
		Status:           "onboarding",
		// Trial-of-Pro: tenant baru mencicipi fitur Pro selama access.TrialDays() hari
		// (subscription_current_period_end di-set saat insert, default 60), lalu
		// otomatis turun ke tier Free saat trial lewat (entitlement mati sendiri
		// via IsSubscriptionActive; tampilan billing menampilkan "Free").
		Plan:               "pro",
		SubscriptionStatus: "trial",
		Timezone:           "Asia/Jakarta",
		WhatsappNumber:     whatsappNumber,
		ReferredByTenantID: referredBy,
	}

	// Mode Aplikasi dipilih owner saat buat workspace - ditulis ke
	// booking_form_config sejak awal supaya setup & onboarding menyesuaikan.
	bookingFormConfig := tenant.AppModeConfigJSON(req.AppMode)

	createdWorkspace, membership, state, err := s.repo.CreateWorkspaceWithOwner(ctx, workspace, accountID, bookingFormConfig)
	if err != nil {
		// Hanya petakan ke pesan slug bila constraint yang bentrok memang soal
		// slug (nama constraint pg disertakan di err, mis. workspaces_slug_key).
		// Error unik lain (mis. google_subject, referral_code) JANGAN disamarkan
		// jadi "slug sudah dipakai" - itu menyesatkan & menyembunyikan bug.
		low := strings.ToLower(err.Error())
		if strings.Contains(low, "slug") {
			return nil, fmt.Errorf("slug workspace sudah dipakai")
		}
		return nil, err
	}

	var referralNote string
	if referralCode != "" {
		if _, err := referral.Attribute(ctx, s.repo.db, createdWorkspace.TenantID, referralCode, referral.SourceSignup, ""); err != nil {
			log.Printf("[referral] atribusi saat daftar gagal tenant=%s: %v", createdWorkspace.TenantID, err)
			if errors.Is(err, referral.ErrSelfReferral) {
				referralNote = "Kode undangan tidak dipakai karena milik bisnismu sendiri."
			} else {
				referralNote = "Kode undangan belum terpasang. Coba isi lagi di menu Ajak teman."
			}
		}
	}

	notifyNewWorkspace(ctx, s.repo, accountID, createdWorkspace, req.AppMode)

	// Terbitkan token yang sudah ter-scope ke tenant/workspace baru supaya client
	// bisa langsung memakai endpoint admin tanpa switch/relogin. Best-effort:
	// bila gagal, response tetap dikembalikan (client fallback ke switch manual).
	var scopedToken string
	if s.authSvc != nil {
		role := strings.TrimSpace(membership.Role)
		if role == "" {
			role = "owner"
		}
		if tok, tokErr := s.authSvc.GenerateToken(createdWorkspace.OwnerUserID, createdWorkspace.TenantID, role); tokErr == nil {
			scopedToken = tok
		}
	}

	return &CreateWorkspaceResponse{
		Workspace:       *createdWorkspace,
		Membership:      *membership,
		OnboardingState: *state,
		Token:           scopedToken,
		ReferralNote:    referralNote,
	}, nil
}

func (s *Service) GetOnboarding(ctx context.Context, accountID, workspaceID uuid.UUID) (*OnboardingState, error) {
	if err := s.ensureWorkspaceAccess(ctx, accountID, workspaceID); err != nil {
		return nil, err
	}
	state, err := s.repo.GetOnboardingState(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	if state == nil {
		return nil, errors.New("onboarding workspace tidak ditemukan")
	}
	seed, err := s.repo.GetOnboardingSeed(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	state.Seed = seed
	return state, nil
}

func (s *Service) UpdateOnboardingStep(ctx context.Context, accountID, workspaceID uuid.UUID, stepKey string, req OnboardingStepUpdateReq) (*OnboardingState, error) {
	if err := s.ensureWorkspaceAccess(ctx, accountID, workspaceID); err != nil {
		return nil, err
	}

	stepKey = strings.TrimSpace(stepKey)
	if !validOnboardingStep(stepKey) {
		return nil, errors.New("step onboarding tidak valid")
	}

	nextStep := strings.TrimSpace(req.NextStep)
	if nextStep == "" {
		nextStep = nextOnboardingStep(stepKey)
	}
	if !validOnboardingStep(nextStep) {
		return nil, errors.New("next step onboarding tidak valid")
	}

	complete := req.Complete || stepKey == "done"
	if complete {
		nextStep = "done"
	}

	if stepKey == "resource" {
		if err := s.repo.CreateOnboardingResource(
			ctx,
			workspaceID,
			req.ResourceName,
			req.ResourceCategory,
			req.ResourceDesc,
			req.ResourceImageURL,
			req.PriceName,
			req.Price,
			req.PriceUnit,
			req.UnitDuration,
		); err != nil {
			return nil, err
		}
	}
	if stepKey == "business" {
		if err := s.repo.UpdateOnboardingBusinessBasics(
			ctx,
			workspaceID,
			req.OpenTime,
			req.CloseTime,
			req.WhatsappNumber,
		); err != nil {
			return nil, err
		}
	}
	if stepKey == "payments" {
		if err := s.repo.ConfigureOnboardingPaymentMethods(ctx, workspaceID, req.PaymentMethods); err != nil {
			return nil, err
		}
	}
	if stepKey == "first-booking" {
		if err := s.repo.CreateOnboardingFirstBooking(ctx, workspaceID, req.FirstBooking); err != nil {
			return nil, err
		}
	}

	state, err := s.repo.UpdateOnboardingState(ctx, workspaceID, stepKey, nextStep, strings.TrimSpace(req.SelectedStartMode), complete)
	if err != nil {
		return nil, err
	}
	_ = s.repo.InsertOnboardingEvent(ctx, workspaceID, accountID, "onboarding_step_completed", stepKey)
	return state, nil
}

func (s *Service) GetWorkspaceTenantIDForUpload(ctx context.Context, accountID, workspaceID uuid.UUID) (uuid.UUID, error) {
	return s.repo.GetWorkspaceTenantIDForAccount(ctx, accountID, workspaceID)
}

func (s *Service) ensureWorkspaceAccess(ctx context.Context, accountID, workspaceID uuid.UUID) error {
	ok, err := s.repo.AccountCanAccessWorkspace(ctx, accountID, workspaceID)
	if err != nil {
		return err
	}
	if !ok {
		return sql.ErrNoRows
	}
	return nil
}

// SlugCheckResult = hasil validasi ketersediaan alamat (slug) workspace.
type SlugCheckResult struct {
	Slug       string `json:"slug"`                 // slug ternormalisasi
	Valid      bool   `json:"valid"`                // lolos format
	Available  bool   `json:"available"`            // belum dipakai
	Suggestion string `json:"suggestion,omitempty"` // saran bila tidak tersedia
	Reason     string `json:"reason,omitempty"`     // alasan bila tidak valid
}

// CheckSlug memvalidasi format & ketersediaan slug untuk pratinjau live saat
// membuat workspace. Bila terpakai, memberi saran alternatif (slug-2, dst).
func (s *Service) CheckSlug(ctx context.Context, raw string) (*SlugCheckResult, error) {
	slug := normalizeSlug(raw)
	if len(slug) < 3 {
		return &SlugCheckResult{Slug: slug, Valid: false, Available: false, Reason: "Alamat minimal 3 karakter (huruf/angka)."}, nil
	}
	exists, err := s.repo.SlugExists(ctx, slug)
	if err != nil {
		return nil, err
	}
	if !exists {
		return &SlugCheckResult{Slug: slug, Valid: true, Available: true}, nil
	}
	// Cari saran alternatif yang belum dipakai.
	suggestion := ""
	for i := 2; i <= 20; i++ {
		cand := fmt.Sprintf("%s-%d", slug, i)
		taken, err := s.repo.SlugExists(ctx, cand)
		if err != nil {
			return nil, err
		}
		if !taken {
			suggestion = cand
			break
		}
	}
	return &SlugCheckResult{Slug: slug, Valid: true, Available: false, Suggestion: suggestion, Reason: "Alamat ini sudah dipakai."}, nil
}

// availableSlug mengembalikan slug yang belum dipakai: base bila bebas, jika
// tidak base-2, base-3, … Dipakai saat slug DITURUNKAN otomatis dari nama
// (bukan diketik owner) supaya nama bisnis kembar tak pernah jadi jalan buntu.
func (s *Service) availableSlug(ctx context.Context, base string) (string, error) {
	taken, err := s.repo.SlugExists(ctx, base)
	if err != nil {
		return "", err
	}
	if !taken {
		return base, nil
	}
	for i := 2; i <= 50; i++ {
		cand := fmt.Sprintf("%s-%d", base, i)
		taken, err := s.repo.SlugExists(ctx, cand)
		if err != nil {
			return "", err
		}
		if !taken {
			return cand, nil
		}
	}
	// Sangat jarang: 50 varian terpakai → suffix acak pendek agar tetap unik.
	return fmt.Sprintf("%s-%s", base, uuid.NewString()[:6]), nil
}

func normalizeSlug(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	var builder strings.Builder
	lastDash := false
	for _, r := range value {
		if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' {
			builder.WriteRune(r)
			lastDash = false
			continue
		}
		if (r == '-' || r == '_' || r == ' ') && !lastDash && builder.Len() > 0 {
			builder.WriteRune('-')
			lastDash = true
		}
	}
	return strings.Trim(builder.String(), "-")
}

func validOnboardingStep(value string) bool {
	for _, step := range onboardingSteps {
		if value == step {
			return true
		}
	}
	return false
}

func nextOnboardingStep(current string) string {
	for index, step := range onboardingSteps {
		if step == current {
			if index+1 < len(onboardingSteps) {
				return onboardingSteps[index+1]
			}
			return "done"
		}
	}
	return "workspace"
}

// ArchiveWorkspace - owner mengarsipkan workspace tak terpakai (lihat repo).
func (s *Service) ArchiveWorkspace(ctx context.Context, accountID, workspaceID uuid.UUID, confirmName string) error {
	return s.repo.ArchiveWorkspace(ctx, accountID, workspaceID, confirmName)
}

// UpdatePhone - lengkapi/ubah No. WhatsApp akun. Akun Google tak pernah ditanya
// nomor saat daftar, jadi diminta lewat sini sebelum masuk workspace. Nomor dicek
// aktif di WhatsApp (best-effort: bila layanan cek sedang gangguan, tetap simpan).
func (s *Service) UpdatePhone(ctx context.Context, accountID uuid.UUID, phone string) error {
	phone = normalizeAccountPhone(phone)
	if len(phone) < 10 || len(phone) > 15 {
		return errors.New("nomor WhatsApp tidak valid")
	}
	if ok, err := fonnte.ValidateNumber(phone); err == nil && !ok {
		return errors.New("nomor ini tidak terdaftar di WhatsApp")
	}
	return s.repo.UpdateAccountPhone(ctx, accountID, phone)
}

// normalizeBusinessWhatsapp: No. WA bisnis opsional. Kosong dibiarkan kosong
// (repo memakai nomor owner). Hanya format yang ditolak - status aktif di
// WhatsApp cukup jadi peringatan di form, tak boleh menahan pendaftaran.
func normalizeBusinessWhatsapp(raw string) (string, error) {
	if strings.TrimSpace(raw) == "" {
		return "", nil
	}
	phone := normalizeAccountPhone(raw)
	if len(phone) < 10 || len(phone) > 15 {
		return "", errors.New("nomor WhatsApp bisnis tidak valid")
	}
	return phone, nil
}

// normalizeAccountPhone: buang non-digit, 0xxx / 8xxx → 62xxx.
func normalizeAccountPhone(raw string) string {
	var b strings.Builder
	for _, r := range raw {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	d := b.String()
	switch {
	case strings.HasPrefix(d, "0"):
		d = "62" + d[1:]
	case strings.HasPrefix(d, "8"):
		d = "62" + d
	}
	return d
}

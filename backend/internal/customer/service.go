package customer

import (
	"context"
	cryptorand "crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"math/big"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/access"
	platformenv "github.com/helwiza/backend/internal/platform/env"
	"github.com/helwiza/backend/internal/platform/fonnte"
	"github.com/helwiza/backend/internal/platform/mailer"
	"github.com/helwiza/backend/internal/platformadmin"
	"github.com/lib/pq"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
	"google.golang.org/api/idtoken"
)

const pointRupiahDivisor int64 = 10000

const (
	otpScopeAuth          = "auth"
	otpScopeResetPassword = "reset-password"
	otpScopeChangePhone   = "change-phone"
)

const (
	otpSendCooldown  = 60 * time.Second
	otpSendWindow    = 15 * time.Minute
	otpMaxSends      = 5
	otpAttemptWindow = 5 * time.Minute
	otpMaxAttempts   = 5
)

const googleClaimTTL = 15 * time.Minute
const portalCacheTTL = 15 * time.Second
const emailActionTTL = 30 * time.Minute

const (
	emailActionVerifyEmail   = "verify-email"
	emailActionResetPassword = "reset-password-email"
)

type googleIdentity struct {
	Subject       string  `json:"subject"`
	Email         *string `json:"email,omitempty"`
	Name          string  `json:"name"`
	AvatarURL     *string `json:"avatar_url,omitempty"`
	EmailVerified bool    `json:"email_verified"`
}

type googleIdentityVerifier func(context.Context, string) (*googleIdentity, error)

type Service struct {
	repo                   *Repository
	redis                  *redis.Client // Redis untuk OTP & Caching
	verifyGoogleIdentityFn googleIdentityVerifier
	mailer                 mailer.Provider
	emailAudit             *platformadmin.Repository
	otpWA                  OTPWhatsAppSender // jalur OTP resmi (WABA); nil = Fonnte saja
	otpDailyCap            int               // batas OTP WABA/hari; di atasnya → Fonnte
}

// OTPWhatsAppSender = jalur OTP lewat WhatsApp resmi (WABA). Diimplement oleh paket
// whatsapp. Dipakai sebagai jalur utama OTP demi kredibilitas (nama bisnis
// terverifikasi + copy-code), dengan Fonnte sebagai fallback.
type OTPWhatsAppSender interface {
	// SendOTP mengirim kode via template authentication; return wa_message_id.
	SendOTP(ctx context.Context, phone, code string) (string, error)
	// OTPSentTodayCount = jumlah OTP WABA sukses hari ini (untuk cap).
	OTPSentTodayCount(ctx context.Context) (int, error)
}

// SetOTPWhatsApp memasang jalur OTP WABA + cap harian. Aman dipanggil sekali saat
// wiring; dailyCap<=0 berarti tanpa cap (WABA selalu dipakai bila tersedia).
func (s *Service) SetOTPWhatsApp(sender OTPWhatsAppSender, dailyCap int) {
	s.otpWA = sender
	s.otpDailyCap = dailyCap
}

type serviceOption func(*Service)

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

func NewService(r *Repository, rdb *redis.Client, opts ...serviceOption) *Service {
	svc := &Service{
		repo:  r,
		redis: rdb,
	}
	svc.verifyGoogleIdentityFn = svc.defaultVerifyGoogleIdentity
	for _, opt := range opts {
		if opt != nil {
			opt(svc)
		}
	}
	return svc
}

func (s *Service) portalCacheKey(kind string, customerID uuid.UUID) string {
	return fmt.Sprintf("customer:portal:%s:%s", kind, customerID.String())
}

func (s *Service) portalCacheGet(ctx context.Context, key string, dest any) bool {
	if s.redis == nil {
		return false
	}
	val, err := s.redis.Get(ctx, key).Result()
	if err != nil {
		return false
	}
	return json.Unmarshal([]byte(val), dest) == nil
}

func (s *Service) portalCacheSet(ctx context.Context, key string, value any) {
	if s.redis == nil {
		return
	}
	if raw, err := json.Marshal(value); err == nil {
		_ = s.redis.Set(ctx, key, raw, portalCacheTTL).Err()
	}
}

func (s *Service) InvalidatePortalCache(ctx context.Context, customerID uuid.UUID) {
	if s.redis == nil {
		return
	}
	_ = s.redis.Del(
		ctx,
		s.portalCacheKey("summary", customerID),
		s.portalCacheKey("active", customerID),
		s.portalCacheKey("history", customerID),
		s.portalCacheKey("settings", customerID),
	).Err()
}

// DeleteMyAccount menghapus (soft-delete) akun customer sendiri: identitas unik
// dibebaskan agar nomor/email bisa dipakai mendaftar akun baru, riwayat tetap
// utuh via baris tombstone. Login berikutnya dgn nomor sama = akun baru.
func (s *Service) DeleteMyAccount(ctx context.Context, customerID string) error {
	cid, err := uuid.Parse(customerID)
	if err != nil {
		return fmt.Errorf("ID pelanggan tidak valid")
	}
	if err := s.repo.SoftDeleteAccount(ctx, cid); err != nil {
		return fmt.Errorf("gagal menghapus akun: %w", err)
	}
	s.InvalidatePortalCache(ctx, cid)
	s.repo.InvalidateCustomerMembershipCache(ctx, cid)
	return nil
}

// EnsureGuest menyiapkan customer 'provisioned' dari nama+nomor WA untuk
// self-order dine-in tanpa OTP (bayar di kasir). Nomor yang sudah punya akun
// dipakai apa adanya. Menolak nomor milik akun bisnis tenant.
func (s *Service) EnsureGuest(ctx context.Context, name, phone string) (*Customer, error) {
	phone = normalizePhone(phone)
	if len(phone) < 9 {
		return nil, fmt.Errorf("nomor WhatsApp belum valid")
	}
	if err := s.ensurePhoneNotTenantBusiness(ctx, phone); err != nil {
		return nil, err
	}
	// Nomor baru (belum tercatat) → pastikan benar-benar WhatsApp aktif via Fonnte
	// supaya status pesanan bisa sampai. Nomor yang sudah tercatat dilewati.
	if existing, _ := s.repo.FindByPhone(ctx, phone); existing == nil {
		if !s.waNumberActive(ctx, phone) {
			return nil, fmt.Errorf("Nomor WhatsApp ini tidak aktif. Cek lagi ya biar status pesanan bisa kami kirim")
		}
	}
	return s.repo.GetOrCreateGuest(ctx, name, phone)
}

// waNumberActive cek ke Fonnte apakah nomor benar-benar WhatsApp aktif. Hasil
// di-cache Redis 24 jam (hemat kuota). Fail-open: bila Fonnte error/kunci kosong
// → anggap aktif agar tak memblokir pemesanan saat gateway bermasalah.
func (s *Service) waNumberActive(ctx context.Context, phone string) bool {
	key := "wa:valid:" + phone
	if s.redis != nil {
		if v, err := s.redis.Get(ctx, key).Result(); err == nil {
			return v == "1"
		}
	}
	active, err := fonnte.ValidateNumber(phone)
	if err != nil {
		return true // fail-open
	}
	if s.redis != nil {
		val := "0"
		if active {
			val = "1"
		}
		_ = s.redis.Set(ctx, key, val, 24*time.Hour).Err()
	}
	return active
}

// Identify mengecek apakah nomor WA sudah punya akun/tercatat (untuk auto-isi
// field nama di checkout self-order), dan untuk nomor yang BELUM terdaftar,
// memvalidasi keaktifan WhatsApp-nya via Fonnte. Nomor milik akun bisnis tenant
// → diperlakukan tak dikenal.
func (s *Service) Identify(ctx context.Context, phone string) (exists bool, name string, waActive bool, err error) {
	phone = normalizePhone(phone)
	if len(phone) < 9 {
		return false, "", false, nil
	}
	if e := s.ensurePhoneNotTenantBusiness(ctx, phone); e != nil {
		return false, "", false, nil
	}
	cust, e := s.repo.FindByPhone(ctx, phone)
	if e != nil {
		return false, "", false, e
	}
	if cust != nil {
		// Nomor terdaftar → dianggap aktif (dulu sudah terima OTP).
		return true, cust.Name, true, nil
	}
	// Belum terdaftar → cek keaktifan WhatsApp.
	return false, "", s.waNumberActive(ctx, phone), nil
}

// --- AUTH & OTP LOGIC (REDIS + FONNTE) ---

// RequestOTP menangani alur permintaan login: Cek user -> Gen OTP -> Redis -> WhatsApp.
func (s *Service) RequestOTP(ctx context.Context, phone string) error {
	phone = normalizePhone(phone)

	if err := s.ensurePhoneNotTenantBusiness(ctx, phone); err != nil {
		return err
	}

	cust, err := s.repo.FindByPhone(ctx, phone)
	if err != nil || cust == nil {
		return fmt.Errorf("nomor WhatsApp ini belum terhubung ke akun Bookinaja. Silakan daftar dulu atau lanjut booking sebagai pelanggan baru")
	}
	if !cust.IsVerified() {
		return fmt.Errorf("akun ini belum aktif. Selesaikan verifikasi WhatsApp dari halaman daftar terlebih dahulu")
	}

	return s.sendOTP(ctx, otpRedisKey(otpScopeAuth, cust.Phone), cust.Phone, cust.Name, "login")
}

func (s *Service) ResendRegistrationOTP(ctx context.Context, phone string) error {
	phone = normalizePhone(phone)

	cust, err := s.repo.FindByPhone(ctx, phone)
	if err != nil {
		return fmt.Errorf("kami belum bisa menyiapkan kode verifikasi saat ini")
	}
	if cust == nil {
		return fmt.Errorf("data pendaftaran belum ditemukan. Silakan isi formulir daftar terlebih dahulu")
	}
	if cust.IsVerified() {
		return fmt.Errorf("akun ini sudah aktif. Silakan langsung masuk ke Bookinaja")
	}

	return s.sendOTP(ctx, otpRedisKey(otpScopeAuth, cust.Phone), cust.Phone, cust.Name, "register")
}

// VerifyOTP memvalidasi kode dari customer dan mengembalikan data profil untuk JWT.
func (s *Service) VerifyOTP(ctx context.Context, phone, code string) (*Customer, error) {
	phone = normalizePhone(phone)
	code = strings.TrimSpace(code)

	if err := s.consumeOTP(ctx, otpRedisKey(otpScopeAuth, phone), code); err != nil {
		return nil, err
	}

	cust, err := s.repo.FindByPhone(ctx, phone)
	if err != nil || cust == nil {
		return nil, fmt.Errorf("akun pelanggan belum ditemukan")
	}

	if !cust.IsVerified() || cust.IsProvisioned() {
		if err := s.repo.MarkPhoneVerified(ctx, cust.ID); err != nil {
			return nil, fmt.Errorf("akun belum berhasil diaktifkan. Silakan coba lagi")
		}
	}
	if err := s.repo.TouchLogin(ctx, cust.ID, "otp"); err != nil {
		return nil, fmt.Errorf("sesi login belum berhasil dicatat")
	}
	return s.repo.FindByID(ctx, cust.ID)
}

func (s *Service) RequestPasswordResetOTP(ctx context.Context, phone string) error {
	phone = normalizePhone(phone)

	cust, err := s.repo.FindByPhone(ctx, phone)
	if err != nil {
		return fmt.Errorf("kami belum bisa menyiapkan reset password saat ini")
	}
	if cust == nil {
		return fmt.Errorf("nomor WhatsApp ini belum terhubung ke akun Bookinaja")
	}
	if !cust.IsVerified() {
		return fmt.Errorf("akun ini belum aktif. Selesaikan verifikasi WhatsApp terlebih dahulu")
	}

	return s.sendOTP(ctx, otpRedisKey(otpScopeResetPassword, cust.Phone), cust.Phone, cust.Name, "reset-password")
}

func (s *Service) VerifyPasswordResetOTP(ctx context.Context, phone, code, newPassword string) error {
	phone = normalizePhone(phone)
	code = strings.TrimSpace(code)
	newPassword = strings.TrimSpace(newPassword)
	if len(newPassword) < 6 {
		return fmt.Errorf("password baru minimal 6 karakter")
	}

	if err := s.consumeOTP(ctx, otpRedisKey(otpScopeResetPassword, phone), code); err != nil {
		return err
	}

	cust, err := s.repo.FindByPhone(ctx, phone)
	if err != nil || cust == nil {
		return fmt.Errorf("akun pelanggan belum ditemukan")
	}

	hashedPassword, err := hashPassword(&newPassword)
	if err != nil || hashedPassword == nil {
		return fmt.Errorf("password baru belum berhasil diamankan")
	}

	if _, err := s.repo.UpdatePasswordHash(ctx, cust.ID, *hashedPassword); err != nil {
		return fmt.Errorf("password belum berhasil direset")
	}

	return nil
}

func (s *Service) RequestPasswordResetEmail(ctx context.Context, email string) error {
	email = strings.TrimSpace(strings.ToLower(email))
	if email == "" {
		return fmt.Errorf("email wajib diisi")
	}

	cust, err := s.repo.FindByEmail(ctx, email)
	if err != nil {
		return fmt.Errorf("kami belum bisa menyiapkan reset password saat ini")
	}
	if cust == nil {
		return nil
	}
	if cust.EmailVerifiedAt == nil {
		return nil
	}

	token := uuid.NewString()
	if err := s.storeEmailAction(ctx, emailActionResetPassword, token, map[string]any{
		"customer_id": cust.ID.String(),
		"email":       email,
	}); err != nil {
		return fmt.Errorf("kami belum bisa menyiapkan reset password saat ini")
	}

	resetURL := platformenv.PlatformURL("/user/password/reset-email?token=" + token)
	html := fmt.Sprintf(
		"<h1>Reset password Bookinaja</h1><p>Halo %s,</p><p>Klik tombol berikut untuk membuat password baru. Link ini berlaku 30 menit.</p><p><a href=\"%s\">Reset password</a></p><p>Kalau kamu tidak meminta reset password, abaikan email ini.</p>",
		safeHTMLText(cust.Name),
		resetURL,
	)
	text := fmt.Sprintf(
		"Halo %s,\n\nBuka link ini untuk reset password Bookinaja (berlaku 30 menit):\n%s\n\nKalau kamu tidak meminta reset password, abaikan email ini.",
		cust.Name,
		resetURL,
	)

	if err := s.sendAppEmail(ctx, email, "Reset password Bookinaja", html, text, "forgot_password", "customer_password_reset"); err != nil {
		return err
	}
	return nil
}

func (s *Service) VerifyPasswordResetEmail(ctx context.Context, token, newPassword string) error {
	token = strings.TrimSpace(token)
	newPassword = strings.TrimSpace(newPassword)
	if token == "" {
		return fmt.Errorf("token reset password wajib diisi")
	}
	if len(newPassword) < 6 {
		return fmt.Errorf("password baru minimal 6 karakter")
	}

	payload, err := s.consumeEmailAction(ctx, emailActionResetPassword, token)
	if err != nil {
		return err
	}

	customerID, _ := payload["customer_id"].(string)
	cID, err := uuid.Parse(strings.TrimSpace(customerID))
	if err != nil {
		return fmt.Errorf("token reset password tidak valid")
	}

	hashedPassword, err := hashPassword(&newPassword)
	if err != nil || hashedPassword == nil {
		return fmt.Errorf("password baru belum berhasil diamankan")
	}

	if _, err := s.repo.UpdatePasswordHash(ctx, cID, *hashedPassword); err != nil {
		return fmt.Errorf("password belum berhasil direset")
	}
	return nil
}

func (s *Service) RequestEmailVerification(ctx context.Context, customerID string, emailOverride *string) error {
	cID, err := uuid.Parse(customerID)
	if err != nil {
		return fmt.Errorf("id customer tidak valid")
	}
	cust, err := s.repo.FindByID(ctx, cID)
	if err != nil || cust == nil {
		return fmt.Errorf("profil pelanggan tidak ditemukan")
	}

	email := ""
	if emailOverride != nil {
		email = strings.TrimSpace(strings.ToLower(*emailOverride))
	} else if cust.Email != nil {
		email = strings.TrimSpace(strings.ToLower(*cust.Email))
	}
	if email == "" {
		return fmt.Errorf("email belum diisi")
	}
	if cust.Email != nil && !strings.EqualFold(strings.TrimSpace(*cust.Email), email) {
		updateReq := UpdateProfileReq{Email: &email}
		updated, err := s.repo.UpdateProfile(ctx, cID, updateReq)
		if err != nil {
			return fmt.Errorf("email belum berhasil diperbarui")
		}
		cust = updated
	}
	if cust.EmailVerifiedAt != nil && cust.Email != nil && strings.EqualFold(strings.TrimSpace(*cust.Email), email) {
		return fmt.Errorf("email ini sudah terverifikasi")
	}

	token := uuid.NewString()
	if err := s.storeEmailAction(ctx, emailActionVerifyEmail, token, map[string]any{
		"customer_id": cust.ID.String(),
		"email":       email,
	}); err != nil {
		return fmt.Errorf("kami belum bisa menyiapkan verifikasi email saat ini")
	}

	verifyURL := platformenv.PlatformURL("/user/email/verify?token=" + token)
	html := fmt.Sprintf(
		"<h1>Verifikasi email Bookinaja</h1><p>Halo %s,</p><p>Klik tombol berikut untuk memverifikasi email kamu. Link ini berlaku 30 menit.</p><p><a href=\"%s\">Verifikasi email</a></p>",
		safeHTMLText(cust.Name),
		verifyURL,
	)
	text := fmt.Sprintf(
		"Halo %s,\n\nBuka link ini untuk verifikasi email Bookinaja (berlaku 30 menit):\n%s",
		cust.Name,
		verifyURL,
	)

	if err := s.sendAppEmail(ctx, email, "Verifikasi email Bookinaja", html, text, "email_verification", "customer_email_verification"); err != nil {
		return err
	}
	return nil
}

func (s *Service) VerifyEmailToken(ctx context.Context, token string) (*Customer, error) {
	payload, err := s.consumeEmailAction(ctx, emailActionVerifyEmail, strings.TrimSpace(token))
	if err != nil {
		return nil, err
	}
	customerID, _ := payload["customer_id"].(string)
	email, _ := payload["email"].(string)
	cID, err := uuid.Parse(strings.TrimSpace(customerID))
	if err != nil {
		return nil, fmt.Errorf("token verifikasi email tidak valid")
	}
	cust, err := s.repo.FindByID(ctx, cID)
	if err != nil || cust == nil {
		return nil, fmt.Errorf("profil pelanggan tidak ditemukan")
	}
	if cust.Email == nil || !strings.EqualFold(strings.TrimSpace(*cust.Email), strings.TrimSpace(email)) {
		return nil, fmt.Errorf("email akun sudah berubah. Minta verifikasi baru ya")
	}
	updated, err := s.repo.MarkEmailVerified(ctx, cID)
	if err != nil {
		return nil, fmt.Errorf("email belum berhasil diverifikasi")
	}
	if updated == nil {
		return nil, fmt.Errorf("profil pelanggan tidak ditemukan")
	}
	return updated, nil
}

// --- CORE CUSTOMER LOGIC ---

// CheckExistence mengecek keberadaan customer berdasarkan nomor HP.
// Digunakan di frontend booking untuk mendeteksi pelanggan lama (Returning Customer).
func (s *Service) CheckExistence(ctx context.Context, phone string) (*Customer, error) {
	cust, err := s.repo.FindByPhone(ctx, phone)
	if err != nil {
		return nil, fmt.Errorf("service: gagal cek keberadaan pelanggan: %w", err)
	}
	// Mengembalikan pointer customer (bisa nil jika tidak ditemukan)
	return cust, nil
}

// Register menangani pendaftaran via Booking (Silent) atau manual Admin.
func (s *Service) Register(ctx context.Context, req RegisterReq) (*Customer, error) {
	req = sanitizeRegisterReq(req)
	if err := s.ensurePhoneNotTenantBusiness(ctx, req.Phone); err != nil {
		return nil, err
	}
	var hashedPassword *string
	if req.Password != nil && strings.TrimSpace(*req.Password) != "" {
		hashed, err := bcrypt.GenerateFromPassword([]byte(*req.Password), bcrypt.DefaultCost)
		if err != nil {
			return nil, fmt.Errorf("service: gagal mengamankan password pelanggan: %w", err)
		}
		hash := string(hashed)
		hashedPassword = &hash
	}

	cust := Customer{
		ID:                 uuid.New(),
		Name:               req.Name,
		Phone:              req.Phone,
		Email:              req.Email,
		Password:           hashedPassword,
		AccountStatus:      "verified",
		AccountStage:       "active",
		RegistrationSource: "manual",
		PhoneVerifiedAt:    timePtr(time.Now().UTC()),
		ProfileCompletedAt: timePtr(time.Now().UTC()),
		CountryCode:        "ID",
		Tier:               "NEW",
		TotalVisits:        0,
		TotalSpent:         0,
		LoyaltyPoints:      0,
	}

	id, err := s.repo.Upsert(ctx, cust)
	if err != nil {
		return nil, fmt.Errorf("service: gagal registrasi pelanggan: %w", err)
	}

	return s.repo.FindByID(ctx, id)
}

func (s *Service) LoginWithEmail(ctx context.Context, email, password string) (*Customer, error) {
	email = strings.TrimSpace(email)
	password = strings.TrimSpace(password)
	cust, err := s.repo.FindByEmail(ctx, email)
	if err != nil || cust == nil {
		return nil, fmt.Errorf("email ini belum terdaftar di Bookinaja")
	}

	if cust.Password == nil || *cust.Password == "" {
		return nil, fmt.Errorf("akun ini belum memakai password. Masuk dengan WhatsApp dulu, lalu atur password di profil")
	}
	if !cust.IsVerified() {
		return nil, fmt.Errorf("akun ini belum aktif. Selesaikan verifikasi WhatsApp terlebih dahulu")
	}

	if err := bcrypt.CompareHashAndPassword([]byte(*cust.Password), []byte(password)); err != nil {
		return nil, fmt.Errorf("password belum sesuai")
	}

	if err := s.repo.TouchLogin(ctx, cust.ID, "password"); err != nil {
		return nil, fmt.Errorf("sesi login belum berhasil dicatat")
	}
	return s.repo.FindByID(ctx, cust.ID)
}

func (s *Service) LoginWithGoogle(ctx context.Context, idTokenRaw string) (*GoogleAuthResponse, error) {
	identity, err := s.verifyGoogleIdentityFn(ctx, idTokenRaw)
	if err != nil {
		return nil, err
	}

	if linked, err := s.repo.FindByGoogleSubject(ctx, identity.Subject); err == nil && linked != nil {
		if err := s.repo.TouchLogin(ctx, linked.ID, "google"); err != nil {
			return nil, fmt.Errorf("sesi login Google belum berhasil dicatat")
		}
		fresh, _ := s.repo.FindByID(ctx, linked.ID)
		return &GoogleAuthResponse{
			Status:   "authenticated",
			Customer: fresh,
			Message:  "Login Google berhasil.",
		}, nil
	}

	if identity.Email != nil && strings.TrimSpace(*identity.Email) != "" {
		existing, err := s.repo.FindByEmail(ctx, *identity.Email)
		if err != nil {
			return nil, fmt.Errorf("kami belum bisa memeriksa akun Google saat ini")
		}
		if existing != nil && identity.EmailVerified {
			linked, err := s.repo.LinkGoogleIdentity(ctx, existing.ID, identity.Subject, identity.Email, &identity.Name, identity.AvatarURL, identity.EmailVerified)
			if err != nil {
				return nil, fmt.Errorf("akun Google belum berhasil dihubungkan")
			}
			if linked == nil {
				return nil, fmt.Errorf("akun pelanggan tidak ditemukan")
			}
			if err := s.repo.TouchLogin(ctx, linked.ID, "google"); err != nil {
				return nil, fmt.Errorf("sesi login Google belum berhasil dicatat")
			}
			fresh, _ := s.repo.FindByID(ctx, linked.ID)
			return &GoogleAuthResponse{
				Status:   "authenticated",
				Customer: fresh,
				Message:  "Akun Google berhasil dihubungkan.",
			}, nil
		}
	}

	claimToken := uuid.NewString()
	if err := s.storeGoogleClaim(ctx, claimToken, identity); err != nil {
		return nil, fmt.Errorf("claim akun Google belum berhasil disiapkan")
	}

	return &GoogleAuthResponse{
		Status:     "needs_phone",
		ClaimToken: claimToken,
		Profile: GoogleProfilePreview{
			Name:      identity.Name,
			Email:     identity.Email,
			AvatarURL: identity.AvatarURL,
		},
		Message: "Lengkapi nomor WhatsApp untuk menyelesaikan pendaftaran.",
	}, nil
}

func (s *Service) ClaimGoogleAccount(ctx context.Context, req GoogleClaimReq) (*Customer, error) {
	identity, err := s.readGoogleClaim(ctx, req.ClaimToken)
	if err != nil {
		return nil, err
	}

	phone := normalizePhone(req.Phone)
	if phone == "" {
		return nil, fmt.Errorf("nomor WhatsApp wajib diisi")
	}
	if len(phone) < 9 {
		return nil, fmt.Errorf("nomor WhatsApp belum valid")
	}

	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = strings.TrimSpace(identity.Name)
	}
	if name == "" {
		name = "Customer Bookinaja"
	}

	existingByPhone, err := s.repo.FindByPhone(ctx, phone)
	if err != nil {
		return nil, fmt.Errorf("kami belum bisa memeriksa nomor WhatsApp saat ini")
	}
	if existingByPhone != nil && existingByPhone.IsVerified() && !existingByPhone.IsProvisioned() {
		return nil, fmt.Errorf("nomor WhatsApp ini sudah terdaftar. Masuk dulu lalu hubungkan Google dari akun yang sama")
	}

	cust := Customer{
		ID:                 uuid.New(),
		Name:               name,
		Phone:              phone,
		Email:              identity.Email,
		AccountStatus:      "unverified",
		AccountStage:       "provisioned",
		RegistrationSource: "google",
		GoogleSubject:      &identity.Subject,
		AvatarURL:          identity.AvatarURL,
		CountryCode:        "ID",
		Tier:               "NEW",
		LoyaltyPoints:      0,
	}
	if identity.EmailVerified && identity.Email != nil && strings.TrimSpace(*identity.Email) != "" {
		cust.EmailVerifiedAt = timePtr(time.Now().UTC())
	}
	if req.MarketingOptIn != nil {
		cust.MarketingOptIn = *req.MarketingOptIn
	}

	id, err := s.repo.UpsertPendingRegistration(ctx, cust)
	if err != nil {
		log.Printf("customer google claim save failed phone=%s subject=%s err=%v", maskPhone(phone), identity.Subject, err)
		return nil, translateGoogleClaimPersistError(err)
	}

	created, err := s.repo.FindByID(ctx, id)
	if err != nil || created == nil {
		return nil, fmt.Errorf("akun Google belum bisa dibaca kembali")
	}

	if err := s.sendOTP(ctx, otpRedisKey(otpScopeAuth, created.Phone), created.Phone, created.Name, "register"); err != nil {
		return nil, err
	}

	return created, nil
}

func (s *Service) LinkGoogleForCustomer(ctx context.Context, customerID string, idTokenRaw string) (*Customer, error) {
	cID, err := uuid.Parse(customerID)
	if err != nil {
		return nil, fmt.Errorf("id customer tidak valid")
	}

	current, err := s.repo.FindByID(ctx, cID)
	if err != nil || current == nil {
		return nil, fmt.Errorf("profil pelanggan tidak ditemukan")
	}

	identity, err := s.verifyGoogleIdentityFn(ctx, idTokenRaw)
	if err != nil {
		return nil, err
	}

	if linked, err := s.repo.FindByGoogleSubject(ctx, identity.Subject); err == nil && linked != nil && linked.ID != cID {
		return nil, fmt.Errorf("akun Google ini sudah terhubung ke akun Bookinaja lain")
	}

	if identity.Email != nil && strings.TrimSpace(*identity.Email) != "" {
		existingEmail, err := s.repo.FindByEmail(ctx, *identity.Email)
		if err != nil {
			return nil, fmt.Errorf("kami belum bisa memeriksa email Google saat ini")
		}
		if existingEmail != nil && existingEmail.ID != cID {
			return nil, fmt.Errorf("email Google ini sudah dipakai akun Bookinaja lain")
		}
	}

	updated, err := s.repo.LinkGoogleIdentity(ctx, cID, identity.Subject, identity.Email, &identity.Name, identity.AvatarURL, identity.EmailVerified)
	if err != nil {
		log.Printf("customer google link failed customer_id=%s subject=%s err=%v", cID.String(), identity.Subject, err)
		return nil, translateGoogleLinkError(err)
	}
	if updated == nil {
		return nil, fmt.Errorf("profil pelanggan tidak ditemukan")
	}
	return updated, nil
}

func (s *Service) StartRegistration(ctx context.Context, req RegisterReq) (*Customer, error) {
	req = sanitizeRegisterReq(req)
	if err := s.ensurePhoneNotTenantBusiness(ctx, req.Phone); err != nil {
		return nil, err
	}
	if req.Email != nil && strings.TrimSpace(*req.Email) != "" {
		email := strings.TrimSpace(*req.Email)
		req.Email = &email

		existingByEmail, err := s.repo.FindByEmail(ctx, email)
		if err != nil {
			return nil, fmt.Errorf("kami belum bisa memeriksa email saat ini")
		}
		if existingByEmail != nil && existingByEmail.Phone != req.Phone {
			return nil, fmt.Errorf("email ini sudah dipakai akun lain")
		}
	}

	existingByPhone, err := s.repo.FindByPhone(ctx, req.Phone)
	if err != nil {
		return nil, fmt.Errorf("kami belum bisa memeriksa nomor WhatsApp saat ini")
	}
	if existingByPhone != nil && existingByPhone.IsVerified() && !existingByPhone.IsProvisioned() {
		return nil, fmt.Errorf("nomor WhatsApp ini sudah terdaftar")
	}

	hashedPassword, err := hashPassword(req.Password)
	if err != nil {
		return nil, err
	}

	cust := Customer{
		ID:                 uuid.New(),
		Name:               strings.TrimSpace(req.Name),
		Phone:              strings.TrimSpace(req.Phone),
		Email:              req.Email,
		Password:           hashedPassword,
		AccountStatus:      "unverified",
		AccountStage:       "provisioned",
		RegistrationSource: "manual",
		CountryCode:        "ID",
		Tier:               "NEW",
		TotalVisits:        0,
		TotalSpent:         0,
		LoyaltyPoints:      0,
	}
	if existingByPhone != nil && strings.TrimSpace(existingByPhone.RegistrationSource) != "" {
		cust.RegistrationSource = existingByPhone.RegistrationSource
	}

	id, err := s.repo.UpsertPendingRegistration(ctx, cust)
	if err != nil {
		return nil, fmt.Errorf("data pendaftaran belum berhasil disimpan")
	}

	created, err := s.repo.FindByID(ctx, id)
	if err != nil || created == nil {
		return nil, fmt.Errorf("data pendaftaran belum bisa dibaca kembali")
	}

	if err := s.sendOTP(ctx, otpRedisKey(otpScopeAuth, created.Phone), created.Phone, created.Name, "register"); err != nil {
		return nil, err
	}

	return created, nil
}

func (s *Service) BlastAnnouncement(ctx context.Context, actorUserID uuid.UUID, tenantID string, req BroadcastAnnouncementReq) (*BroadcastResult, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, fmt.Errorf("service: id tenant tidak valid")
	}

	plan, status, _, periodEnd, err := s.repo.GetTenantBillingState(ctx, tID)
	if err != nil {
		return nil, fmt.Errorf("service: gagal membaca status subscription: %w", err)
	}

	if !access.HasFeature(plan, status, access.FeatureWhatsAppBroadcast, periodEnd) {
		return nil, fmt.Errorf("fitur blast pelanggan belum aktif di plan tenant ini")
	}

	targetMode := strings.ToLower(strings.TrimSpace(req.Target))
	if targetMode == "" {
		targetMode = "active"
	}
	var targets []BroadcastTarget
	if targetMode == "legacy" {
		targets, err = s.repo.ListLegacyBroadcastTargets(ctx, tID)
	} else {
		targetMode = "active"
		targets, err = s.repo.ListBroadcastTargets(ctx, tID)
	}
	if err != nil {
		return nil, fmt.Errorf("service: gagal mengambil daftar pelanggan: %w", err)
	}

	tenantName, _ := s.repo.GetTenantName(ctx, tID)
	tenantName = strings.TrimSpace(tenantName)
	if tenantName == "" {
		tenantName = "tenant kamu"
	}
	message := strings.TrimSpace(req.Message)
	if message == "" {
		message = fmt.Sprintf(
			"Halo %s, sekarang %s sudah resmi pakai Bookinaja.\n\nKamu tetap bisa booking dan dapat info terbaru langsung dari WhatsApp ini. Simpan nomor ini agar tidak ketinggalan update.",
			"{nama pelanggan}",
			tenantName,
		)
	}

	result := &BroadcastResult{TenantID: tID, Total: len(targets), DefaultMsg: strings.TrimSpace(req.Message) == ""}
	for _, recipient := range targets {
		recipientName := strings.TrimSpace(recipient.Name)
		if recipientName == "" {
			recipientName = "Pelanggan"
		}

		msg := strings.ReplaceAll(message, "{nama pelanggan}", recipientName)
		if strings.TrimSpace(msg) == "" {
			result.Skipped++
			continue
		}

		ok, sendErr := fonnte.SendForTenant(tenantID, recipient.Phone, msg)
		if sendErr != nil || !ok {
			result.Failed++
			continue
		}
		if targetMode == "legacy" {
			_ = s.repo.MarkLegacyBlastSent(ctx, tID, recipient.Phone)
		}
		result.Sent++
	}

	result.Skipped = result.Total - result.Sent - result.Failed
	action := "customer_blast"
	resourceType := "customer"
	if targetMode == "legacy" {
		action = "legacy_customer_blast"
		resourceType = "legacy_customer"
	}
	_ = s.repo.CreateAuditLog(ctx, tID, &actorUserID, action, resourceType, nil, map[string]any{
		"message":          message,
		"total":            result.Total,
		"sent":             result.Sent,
		"failed":           result.Failed,
		"skipped":          result.Skipped,
		"default_message":  result.DefaultMsg,
		"broadcast_target": targetMode,
	})
	return result, nil
}

func (s *Service) ImportCustomers(ctx context.Context, actorUserID uuid.UUID, tenantID string, rows []CustomerImportRow) (*CustomerImportResult, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, fmt.Errorf("service: id tenant tidak valid")
	}
	plan, status, _, periodEnd, err := s.repo.GetTenantBillingState(ctx, tID)
	if err != nil {
		return nil, fmt.Errorf("service: gagal membaca status subscription: %w", err)
	}
	// customer_import saat ini di-hold (deprecated) — tak ada plan yang punya,
	// jadi efektif selalu terkunci. Gate yang benar = FeatureCustomerImport
	// (bukan WhatsAppBroadcast) bila kelak diaktifkan kembali.
	if !access.HasFeature(plan, status, access.FeatureCustomerImport, periodEnd) {
		return nil, fmt.Errorf("fitur import pelanggan belum aktif di plan tenant ini")
	}
	if len(rows) == 0 {
		return nil, fmt.Errorf("tidak ada data pelanggan untuk diimpor")
	}

	result := &CustomerImportResult{Total: len(rows), Messages: []string{}}
	seenPhones := map[string]struct{}{}

	for idx, row := range rows {
		name := strings.TrimSpace(row.Name)
		phone := strings.TrimSpace(row.Phone)
		if name == "" || phone == "" {
			result.Skipped++
			result.Messages = append(result.Messages, fmt.Sprintf("baris %d dilewati: nama atau phone kosong", idx+1))
			continue
		}

		if _, exists := seenPhones[phone]; exists {
			result.Skipped++
			result.Messages = append(result.Messages, fmt.Sprintf("baris %d dilewati: nomor WhatsApp duplikat di file", idx+1))
			continue
		}
		seenPhones[phone] = struct{}{}

		if _, err := s.repo.UpsertLegacyContact(ctx, tID, CustomerImportRow{Name: name, Phone: phone}); err != nil {
			result.Failed++
			result.Messages = append(result.Messages, fmt.Sprintf("baris %d gagal: %v", idx+1, err))
			continue
		}

		result.Created++
	}

	_ = s.repo.CreateAuditLog(ctx, tID, &actorUserID, "legacy_customer_import", "legacy_customer", nil, map[string]any{
		"total":   result.Total,
		"created": result.Created,
		"updated": result.Updated,
		"skipped": result.Skipped,
		"failed":  result.Failed,
	})

	return result, nil
}

func (s *Service) ListLegacyContacts(ctx context.Context, tenantID string) ([]LegacyCustomerContact, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, fmt.Errorf("service: id tenant tidak valid")
	}
	return s.repo.ListLegacyContacts(ctx, tID)
}

// SyncStats memperbarui total visits dan total spent (CRM logic).
func (s *Service) SyncStats(ctx context.Context, customerID uuid.UUID, totalSpent int64) error {
	return s.repo.IncrementStats(ctx, customerID, totalSpent)
}

func (s *Service) AwardBookingPoints(ctx context.Context, customerID, tenantID, bookingID uuid.UUID, paidAmount int64) (int, error) {
	if paidAmount <= 0 {
		return 0, nil
	}
	points := int(math.Floor(float64(paidAmount) / float64(pointRupiahDivisor)))
	if points <= 0 {
		return 0, nil
	}
	return s.repo.AwardBookingPoints(
		ctx,
		customerID,
		tenantID,
		bookingID,
		paidAmount,
		points,
		"Earned from booking payment",
	)
}

// GetDashboardData menyiapkan data untuk Portal Customer (/me) dengan pemisahan Active vs History.
func (s *Service) GetDashboardData(ctx context.Context, customerID uuid.UUID) (*CustomerDashboardData, error) {
	cust, err := s.repo.FindByID(ctx, customerID)
	if err != nil || cust == nil {
		log.Printf("customer dashboard profile lookup failed customer_id=%s err=%v customer_nil=%t", customerID.String(), err, cust == nil)
		return nil, fmt.Errorf("profil pelanggan tidak ditemukan")
	}

	// 1. Ambil bokingan aktif (Upcoming/In-Progress)
	active, err := s.repo.GetActiveBookings(ctx, customerID, 0)
	if err != nil {
		log.Printf("customer dashboard active bookings failed customer_id=%s err=%v", customerID.String(), err)
		active = []RecentHistoryDTO{}
	}
	activeOrders, err := s.repo.GetActiveOrders(ctx, customerID, 0)
	if err != nil {
		log.Printf("customer dashboard active orders failed customer_id=%s err=%v", customerID.String(), err)
		activeOrders = []RecentHistoryDTO{}
	}

	// 2. Ambil riwayat lampau (Limit 10 history terakhir)
	past, err := s.repo.GetPastHistory(ctx, customerID, 10)
	if err != nil {
		log.Printf("customer dashboard past bookings failed customer_id=%s err=%v", customerID.String(), err)
		past = []RecentHistoryDTO{}
	}
	pastOrders, err := s.repo.GetPastOrders(ctx, customerID, 10)
	if err != nil {
		log.Printf("customer dashboard past orders failed customer_id=%s err=%v", customerID.String(), err)
		pastOrders = []RecentHistoryDTO{}
	}
	pointActivity, err := s.repo.ListPointActivity(ctx, customerID, nil, 8)
	if err != nil {
		log.Printf("customer dashboard point activity failed customer_id=%s err=%v", customerID.String(), err)
		pointActivity = []CustomerPointEvent{}
	}
	if active == nil {
		active = []RecentHistoryDTO{}
	}
	if activeOrders == nil {
		activeOrders = []RecentHistoryDTO{}
	}
	if past == nil {
		past = []RecentHistoryDTO{}
	}
	if pastOrders == nil {
		pastOrders = []RecentHistoryDTO{}
	}
	if pointActivity == nil {
		pointActivity = []CustomerPointEvent{}
	}

	return &CustomerDashboardData{
		Customer:          *cust,
		Points:            cust.LoyaltyPoints,
		PointActivity:     pointActivity,
		ProfileCompletion: calculateProfileCompletion(*cust),
		IdentityMethods:   customerIdentityMethods(*cust),
		ActiveBookings:    active,
		ActiveOrders:      activeOrders,
		PastHistory:       past,
		PastOrders:        pastOrders,
	}, nil
}

func (s *Service) GetPortalSummaryData(ctx context.Context, customerID uuid.UUID) (*CustomerPortalSummaryData, error) {
	cacheKey := s.portalCacheKey("summary", customerID)
	var cached CustomerPortalSummaryData
	if s.portalCacheGet(ctx, cacheKey, &cached) {
		if cached.ActiveBookings == nil {
			cached.ActiveBookings = []RecentHistoryDTO{}
		}
		if cached.ActiveOrders == nil {
			cached.ActiveOrders = []RecentHistoryDTO{}
		}
		if cached.PastHistory == nil {
			cached.PastHistory = []RecentHistoryDTO{}
		}
		if cached.PointActivity == nil {
			cached.PointActivity = []CustomerPointEvent{}
		}
		return &cached, nil
	}

	cust, err := s.repo.FindByID(ctx, customerID)
	if err != nil || cust == nil {
		log.Printf("customer summary profile lookup failed customer_id=%s err=%v customer_nil=%t", customerID.String(), err, cust == nil)
		return nil, fmt.Errorf("profil pelanggan tidak ditemukan")
	}

	active, err := s.repo.GetActiveBookings(ctx, customerID, 5)
	if err != nil {
		log.Printf("customer summary active bookings failed customer_id=%s err=%v", customerID.String(), err)
		active = []RecentHistoryDTO{}
	}
	activeOrders, err := s.repo.GetActiveOrders(ctx, customerID, 3)
	if err != nil {
		log.Printf("customer summary active orders failed customer_id=%s err=%v", customerID.String(), err)
		activeOrders = []RecentHistoryDTO{}
	}
	past, err := s.repo.GetPastHistory(ctx, customerID, 3)
	if err != nil {
		log.Printf("customer summary past bookings failed customer_id=%s err=%v", customerID.String(), err)
		past = []RecentHistoryDTO{}
	}
	pointActivity, err := s.repo.ListPointActivity(ctx, customerID, nil, 3)
	if err != nil {
		log.Printf("customer summary point activity failed customer_id=%s err=%v", customerID.String(), err)
		pointActivity = []CustomerPointEvent{}
	}

	if active == nil {
		active = []RecentHistoryDTO{}
	}
	if activeOrders == nil {
		activeOrders = []RecentHistoryDTO{}
	}
	if past == nil {
		past = []RecentHistoryDTO{}
	}
	if pointActivity == nil {
		pointActivity = []CustomerPointEvent{}
	}

	result := &CustomerPortalSummaryData{
		CustomerID:        customerID.String(),
		Customer:          *cust,
		Points:            cust.LoyaltyPoints,
		PointActivity:     pointActivity,
		ProfileCompletion: calculateProfileCompletion(*cust),
		IdentityMethods:   customerIdentityMethods(*cust),
		ActiveBookings:    active,
		ActiveOrders:      activeOrders,
		PastHistory:       past,
	}
	s.portalCacheSet(ctx, cacheKey, result)
	return result, nil
}

func (s *Service) GetPortalActiveData(ctx context.Context, customerID uuid.UUID) (*CustomerPortalActiveData, error) {
	cacheKey := s.portalCacheKey("active", customerID)
	var cached CustomerPortalActiveData
	if s.portalCacheGet(ctx, cacheKey, &cached) {
		if cached.ActiveBookings == nil {
			cached.ActiveBookings = []RecentHistoryDTO{}
		}
		if cached.ActiveOrders == nil {
			cached.ActiveOrders = []RecentHistoryDTO{}
		}
		return &cached, nil
	}

	active, err := s.repo.GetActiveBookings(ctx, customerID, 0)
	if err != nil {
		log.Printf("customer active bookings failed customer_id=%s err=%v", customerID.String(), err)
		active = []RecentHistoryDTO{}
	}
	activeOrders, err := s.repo.GetActiveOrders(ctx, customerID, 0)
	if err != nil {
		log.Printf("customer active orders failed customer_id=%s err=%v", customerID.String(), err)
		activeOrders = []RecentHistoryDTO{}
	}
	if active == nil {
		active = []RecentHistoryDTO{}
	}
	if activeOrders == nil {
		activeOrders = []RecentHistoryDTO{}
	}
	result := &CustomerPortalActiveData{
		CustomerID:     customerID.String(),
		ActiveBookings: active,
		ActiveOrders:   activeOrders,
	}
	s.portalCacheSet(ctx, cacheKey, result)
	return result, nil
}

func (s *Service) GetPortalHistoryData(ctx context.Context, customerID uuid.UUID) (*CustomerPortalHistoryData, error) {
	cacheKey := s.portalCacheKey("history", customerID)
	var cached CustomerPortalHistoryData
	if s.portalCacheGet(ctx, cacheKey, &cached) {
		if cached.PastHistory == nil {
			cached.PastHistory = []RecentHistoryDTO{}
		}
		if cached.PastOrders == nil {
			cached.PastOrders = []RecentHistoryDTO{}
		}
		return &cached, nil
	}

	past, err := s.repo.GetPastHistory(ctx, customerID, 20)
	if err != nil {
		log.Printf("customer history bookings failed customer_id=%s err=%v", customerID.String(), err)
		past = []RecentHistoryDTO{}
	}
	pastOrders, err := s.repo.GetPastOrders(ctx, customerID, 20)
	if err != nil {
		log.Printf("customer history orders failed customer_id=%s err=%v", customerID.String(), err)
		pastOrders = []RecentHistoryDTO{}
	}
	if past == nil {
		past = []RecentHistoryDTO{}
	}
	if pastOrders == nil {
		pastOrders = []RecentHistoryDTO{}
	}
	result := &CustomerPortalHistoryData{
		CustomerID:  customerID.String(),
		PastHistory: past,
		PastOrders:  pastOrders,
	}
	s.portalCacheSet(ctx, cacheKey, result)
	return result, nil
}

func (s *Service) GetPortalSettingsData(ctx context.Context, customerID uuid.UUID) (*CustomerPortalSettingsData, error) {
	cacheKey := s.portalCacheKey("settings", customerID)
	var cached CustomerPortalSettingsData
	if s.portalCacheGet(ctx, cacheKey, &cached) {
		if cached.PointActivity == nil {
			cached.PointActivity = []CustomerPointEvent{}
		}
		if cached.PastHistory == nil {
			cached.PastHistory = []RecentHistoryDTO{}
		}
		return &cached, nil
	}

	cust, err := s.repo.FindByID(ctx, customerID)
	if err != nil || cust == nil {
		return nil, fmt.Errorf("profil pelanggan tidak ditemukan")
	}

	pointActivity, err := s.repo.ListPointActivity(ctx, customerID, nil, 3)
	if err != nil {
		log.Printf("customer settings point activity failed customer_id=%s err=%v", customerID.String(), err)
		pointActivity = []CustomerPointEvent{}
	}
	past, err := s.repo.GetPastHistory(ctx, customerID, 3)
	if err != nil {
		log.Printf("customer settings past bookings failed customer_id=%s err=%v", customerID.String(), err)
		past = []RecentHistoryDTO{}
	}
	if pointActivity == nil {
		pointActivity = []CustomerPointEvent{}
	}
	if past == nil {
		past = []RecentHistoryDTO{}
	}

	result := &CustomerPortalSettingsData{
		Customer:        *cust,
		Points:          cust.LoyaltyPoints,
		PointActivity:   pointActivity,
		PastHistory:     past,
		IdentityMethods: customerIdentityMethods(*cust),
		HasPassword:     cust.Password != nil && strings.TrimSpace(*cust.Password) != "",
	}
	s.portalCacheSet(ctx, cacheKey, result)
	return result, nil
}

func (s *Service) UpdateAccount(ctx context.Context, customerID string, req UpdateProfileReq) (*Customer, error) {
	cID, err := uuid.Parse(customerID)
	if err != nil {
		return nil, fmt.Errorf("id customer tidak valid")
	}

	if req.Name != nil {
		name := strings.TrimSpace(*req.Name)
		req.Name = &name
	}
	if req.Email != nil {
		email := strings.TrimSpace(*req.Email)
		req.Email = &email
		existing, err := s.repo.FindByEmail(ctx, email)
		if err != nil {
			return nil, fmt.Errorf("kami belum bisa memeriksa email saat ini")
		}
		if existing != nil && existing.ID != cID {
			return nil, fmt.Errorf("email ini sudah dipakai akun lain")
		}
	}
	if req.AvatarURL != nil {
		avatarURL := strings.TrimSpace(*req.AvatarURL)
		req.AvatarURL = &avatarURL
	}
	if req.BirthDate != nil {
		value := strings.TrimSpace(*req.BirthDate)
		if value == "" {
			req.BirthDate = nil
		} else if _, err := time.Parse("2006-01-02", value); err != nil {
			return nil, fmt.Errorf("format tanggal lahir harus YYYY-MM-DD")
		} else {
			req.BirthDate = &value
		}
	}
	if req.Gender != nil {
		gender := strings.ToLower(strings.TrimSpace(*req.Gender))
		if gender == "" {
			req.Gender = nil
		} else {
			req.Gender = &gender
		}
	}
	if req.City != nil {
		city := strings.TrimSpace(*req.City)
		req.City = &city
	}
	if req.Province != nil {
		province := strings.TrimSpace(*req.Province)
		req.Province = &province
	}
	if req.CountryCode != nil {
		code := strings.ToUpper(strings.TrimSpace(*req.CountryCode))
		if code == "" {
			req.CountryCode = nil
		} else {
			req.CountryCode = &code
		}
	}

	updated, err := s.repo.UpdateProfile(ctx, cID, req)
	if err != nil {
		return nil, err
	}
	if updated == nil {
		return nil, fmt.Errorf("customer tidak ditemukan")
	}
	return updated, nil
}

func (s *Service) UpdatePassword(ctx context.Context, customerID string, req UpdatePasswordReq) (*Customer, error) {
	cID, err := uuid.Parse(customerID)
	if err != nil {
		return nil, fmt.Errorf("id customer tidak valid")
	}

	currentPassword := strings.TrimSpace(req.CurrentPassword)
	newPassword := strings.TrimSpace(req.NewPassword)
	if currentPassword == "" || newPassword == "" {
		return nil, fmt.Errorf("password lama dan password baru wajib diisi")
	}
	if len(newPassword) < 6 {
		return nil, fmt.Errorf("password baru minimal 6 karakter")
	}

	cust, err := s.repo.FindByID(ctx, cID)
	if err != nil || cust == nil {
		return nil, fmt.Errorf("profil pelanggan tidak ditemukan")
	}
	if cust.Password == nil || strings.TrimSpace(*cust.Password) == "" {
		return nil, fmt.Errorf("akun ini belum punya password. Pakai reset via OTP untuk membuat password baru")
	}
	if err := bcrypt.CompareHashAndPassword([]byte(*cust.Password), []byte(currentPassword)); err != nil {
		return nil, fmt.Errorf("password lama belum sesuai")
	}

	hashedPassword, err := hashPassword(&newPassword)
	if err != nil || hashedPassword == nil {
		return nil, fmt.Errorf("password baru belum berhasil diamankan")
	}

	updated, err := s.repo.UpdatePasswordHash(ctx, cID, *hashedPassword)
	if err != nil {
		return nil, fmt.Errorf("password belum berhasil diperbarui")
	}
	if updated == nil {
		return nil, fmt.Errorf("profil pelanggan tidak ditemukan")
	}
	return updated, nil
}

func (s *Service) RequestPhoneChangeOTP(ctx context.Context, customerID string, newPhone string) error {
	cID, err := uuid.Parse(customerID)
	if err != nil {
		return fmt.Errorf("id customer tidak valid")
	}

	newPhone = normalizePhone(newPhone)
	if len(newPhone) < 9 {
		return fmt.Errorf("nomor WhatsApp baru belum valid")
	}

	cust, err := s.repo.FindByID(ctx, cID)
	if err != nil || cust == nil {
		return fmt.Errorf("profil pelanggan tidak ditemukan")
	}
	if normalizePhone(cust.Phone) == newPhone {
		return fmt.Errorf("nomor WhatsApp baru masih sama dengan nomor sekarang")
	}

	existing, err := s.repo.FindByPhone(ctx, newPhone)
	if err != nil {
		return fmt.Errorf("kami belum bisa memeriksa nomor WhatsApp baru saat ini")
	}
	if existing != nil && existing.ID != cust.ID {
		return fmt.Errorf("nomor WhatsApp ini sudah dipakai akun lain")
	}

	key := otpRedisKey(otpScopeChangePhone, cID.String()+":"+newPhone)
	return s.sendOTP(ctx, key, newPhone, cust.Name, "change-phone")
}

func (s *Service) VerifyPhoneChangeOTP(ctx context.Context, customerID string, req VerifyPhoneChangeReq) (*Customer, error) {
	cID, err := uuid.Parse(customerID)
	if err != nil {
		return nil, fmt.Errorf("id customer tidak valid")
	}

	newPhone := normalizePhone(req.NewPhone)
	if len(newPhone) < 9 {
		return nil, fmt.Errorf("nomor WhatsApp baru belum valid")
	}

	if err := s.consumeOTP(ctx, otpRedisKey(otpScopeChangePhone, cID.String()+":"+newPhone), strings.TrimSpace(req.Code)); err != nil {
		return nil, err
	}

	updated, err := s.repo.UpdatePhone(ctx, cID, newPhone)
	if err != nil {
		var pqErr *pq.Error
		if errors.As(err, &pqErr) && pqErr.Code == "23505" {
			return nil, fmt.Errorf("nomor WhatsApp ini sudah dipakai akun lain")
		}
		return nil, fmt.Errorf("nomor WhatsApp belum berhasil diperbarui")
	}
	if updated == nil {
		return nil, fmt.Errorf("profil pelanggan tidak ditemukan")
	}
	return updated, nil
}

func sanitizeRegisterReq(req RegisterReq) RegisterReq {
	req.Name = strings.TrimSpace(req.Name)
	req.Phone = normalizePhone(req.Phone)
	if req.Email != nil {
		email := strings.TrimSpace(*req.Email)
		if email == "" {
			req.Email = nil
		} else {
			req.Email = &email
		}
	}
	if req.Password != nil {
		password := strings.TrimSpace(*req.Password)
		if password == "" {
			req.Password = nil
		} else {
			req.Password = &password
		}
	}
	return req
}

func customerIdentityMethods(c Customer) []string {
	methods := []string{"phone"}
	if c.Email != nil && strings.TrimSpace(*c.Email) != "" {
		methods = append(methods, "email")
	}
	if c.GoogleSubject != nil && strings.TrimSpace(*c.GoogleSubject) != "" {
		methods = append(methods, "google")
	}
	return methods
}

func calculateProfileCompletion(c Customer) int {
	total := 8
	completed := 0
	if strings.TrimSpace(c.Name) != "" {
		completed++
	}
	if strings.TrimSpace(c.Phone) != "" {
		completed++
	}
	if c.Email != nil && strings.TrimSpace(*c.Email) != "" {
		completed++
	}
	if c.AvatarURL != nil && strings.TrimSpace(*c.AvatarURL) != "" {
		completed++
	}
	if c.BirthDate != nil {
		completed++
	}
	if c.Gender != nil && strings.TrimSpace(*c.Gender) != "" {
		completed++
	}
	if c.City != nil && strings.TrimSpace(*c.City) != "" {
		completed++
	}
	if c.Province != nil && strings.TrimSpace(*c.Province) != "" {
		completed++
	}
	return int(math.Round((float64(completed) / float64(total)) * 100))
}

// --- UTILITIES ---

func (s *Service) ListByTenant(ctx context.Context, tenantID string) ([]Customer, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, fmt.Errorf("id tenant tidak valid")
	}
	return s.repo.FindByTenant(ctx, tID)
}

// Segment mengembalikan pelanggan tenant yang cocok segmen RFM (Fase 3 CRM).
func (s *Service) Segment(ctx context.Context, tenantID, segType string, lapsedDays, limit int) ([]SegmentCustomer, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, fmt.Errorf("id tenant tidak valid")
	}
	switch segType {
	case "new", "loyal", "lapsed", "vip", "birthday":
	default:
		return nil, fmt.Errorf("segmen tidak dikenal")
	}
	return s.repo.SegmentByTenant(ctx, tID, segType, lapsedDays, limit)
}

func (s *Service) CountByTenant(ctx context.Context, tenantID string) (int, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return 0, fmt.Errorf("id tenant tidak valid")
	}
	return s.repo.CountByTenant(ctx, tID)
}

func (s *Service) InvalidateTenantCache(ctx context.Context, tenantID uuid.UUID) {
	s.repo.InvalidateTenantCache(ctx, tenantID)
}

func (s *Service) defaultVerifyGoogleIdentity(ctx context.Context, rawToken string) (*googleIdentity, error) {
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" {
		return nil, fmt.Errorf("token Google wajib diisi")
	}

	var lastErr error
	for _, audience := range googleAudiences() {
		payload, err := idtoken.Validate(ctx, rawToken, audience)
		if err != nil {
			lastErr = err
			continue
		}

		identity := &googleIdentity{
			Subject: payload.Subject,
		}
		if payload.Claims != nil {
			if email, _ := payload.Claims["email"].(string); strings.TrimSpace(email) != "" {
				email = strings.TrimSpace(email)
				identity.Email = &email
			}
			if name, _ := payload.Claims["name"].(string); strings.TrimSpace(name) != "" {
				identity.Name = strings.TrimSpace(name)
			}
			if picture, _ := payload.Claims["picture"].(string); strings.TrimSpace(picture) != "" {
				picture = strings.TrimSpace(picture)
				identity.AvatarURL = &picture
			}
			switch value := payload.Claims["email_verified"].(type) {
			case bool:
				identity.EmailVerified = value
			case string:
				identity.EmailVerified = strings.EqualFold(strings.TrimSpace(value), "true")
			}
		}

		if strings.TrimSpace(identity.Subject) == "" {
			return nil, fmt.Errorf("identitas Google belum valid")
		}
		if identity.Name == "" && identity.Email != nil {
			identity.Name = strings.Split(strings.TrimSpace(*identity.Email), "@")[0]
		}
		return identity, nil
	}

	if lastErr != nil {
		return nil, fmt.Errorf("token Google tidak valid")
	}
	return nil, fmt.Errorf("Google client ID belum dikonfigurasi")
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

func googleClaimRedisKey(token string) string {
	return fmt.Sprintf("customer:google-claim:%s", strings.TrimSpace(token))
}

func (s *Service) storeGoogleClaim(ctx context.Context, claimToken string, identity *googleIdentity) error {
	if s.redis == nil {
		return fmt.Errorf("redis belum siap untuk claim akun Google")
	}
	raw, err := json.Marshal(identity)
	if err != nil {
		return err
	}
	return s.redis.Set(ctx, googleClaimRedisKey(claimToken), raw, googleClaimTTL).Err()
}

func (s *Service) readGoogleClaim(ctx context.Context, claimToken string) (*googleIdentity, error) {
	if s.redis == nil {
		return nil, fmt.Errorf("claim akun Google belum tersedia")
	}
	raw, err := s.redis.Get(ctx, googleClaimRedisKey(claimToken)).Bytes()
	if err == redis.Nil {
		return nil, fmt.Errorf("claim akun Google sudah kedaluwarsa. Silakan login Google lagi")
	}
	if err != nil {
		return nil, fmt.Errorf("claim akun Google belum bisa dibaca")
	}
	var identity googleIdentity
	if err := json.Unmarshal(raw, &identity); err != nil {
		return nil, fmt.Errorf("claim akun Google tidak valid")
	}
	return &identity, nil
}

func (s *Service) GetByPhone(ctx context.Context, phone string) (*Customer, error) {
	return s.repo.FindByPhone(ctx, phone)
}

func (s *Service) GetDetail(ctx context.Context, id, tenantID string) (*Customer, error) {
	cID, err := uuid.Parse(id)
	if err != nil {
		return nil, fmt.Errorf("id customer tidak valid")
	}
	if strings.TrimSpace(tenantID) == "" {
		return s.repo.FindByID(ctx, cID)
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, fmt.Errorf("id tenant tidak valid")
	}
	return s.repo.FindByIDForTenant(ctx, cID, tID)
}

func (s *Service) GetTransactionHistory(ctx context.Context, id, tenantID string, limit int) ([]RecentHistoryDTO, error) {
	cID, err := uuid.Parse(id)
	if err != nil {
		return nil, fmt.Errorf("id customer tidak valid")
	}
	if strings.TrimSpace(tenantID) == "" {
		return nil, fmt.Errorf("id tenant tidak valid")
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, fmt.Errorf("id tenant tidak valid")
	}
	cust, err := s.repo.FindByIDForTenant(ctx, cID, tID)
	if err != nil || cust == nil {
		return nil, fmt.Errorf("customer tidak ditemukan")
	}

	if limit <= 0 || limit > 100 {
		limit = 20
	}
	// Riwayat WAJIB difilter per tenant — cegah kebocoran lintas-workspace.
	return s.repo.GetTransactionHistory(ctx, cID, tID, limit)
}

// AdminCreateCustomer — tambah customer manual (owner/CRM).
func (s *Service) AdminCreateCustomer(ctx context.Context, tenantID string, req AdminUpsertCustomerReq) (*Customer, error) {
	tID, err := uuid.Parse(strings.TrimSpace(tenantID))
	if err != nil {
		return nil, fmt.Errorf("id tenant tidak valid")
	}
	if strings.TrimSpace(req.Name) == "" {
		return nil, fmt.Errorf("nama wajib diisi")
	}
	if strings.TrimSpace(req.Phone) == "" {
		return nil, fmt.Errorf("nomor telepon wajib diisi")
	}
	// No. WA sudah terdaftar (customer global) → jangan timpa data orang lain:
	// tautkan ke tenant ini lewat aturan edit yang sama (data asli hanya bila
	// belum punya akun & eksklusif tenant ini; selain itu nama alias tenant).
	// Nomor tersimpan campur format (08… / 62…) → cek kedua bentuk.
	if local := normalizeComparePhone(req.Phone); local != "" {
		for _, cand := range []string{strings.TrimSpace(req.Phone), "0" + local, "62" + local} {
			if existing, err := s.repo.FindByPhone(ctx, cand); err == nil && existing != nil {
				return s.AdminUpdateCustomer(ctx, existing.ID.String(), tID.String(), req)
			}
		}
	}
	return s.repo.AdminCreateCustomer(ctx, tID, req)
}

// AdminUpdateCustomer — edit customer (owner/CRM).
func (s *Service) AdminUpdateCustomer(ctx context.Context, id, tenantID string, req AdminUpsertCustomerReq) (*Customer, error) {
	cID, err := uuid.Parse(strings.TrimSpace(id))
	if err != nil {
		return nil, fmt.Errorf("id customer tidak valid")
	}
	tID, err := uuid.Parse(strings.TrimSpace(tenantID))
	if err != nil {
		return nil, fmt.Errorf("id tenant tidak valid")
	}
	if strings.TrimSpace(req.Name) == "" {
		return nil, fmt.Errorf("nama wajib diisi")
	}
	// Pastikan customer terjangkau tenant ini.
	cur, err := s.repo.FindByIDForTenant(ctx, cID, tID)
	if err != nil || cur == nil {
		return nil, fmt.Errorf("customer tidak ditemukan")
	}
	// Data customer global (1 No. WA = 1 orang lintas tenant). Hanya bila
	// customer belum punya akun & cuma dipakai tenant ini, tenant boleh
	// mengubah data aslinya. Selain itu nama disimpan sbg alias tenant.
	if cur.NameScope != "global" {
		curPhone := strings.TrimSpace(cur.Phone)
		if p := strings.TrimSpace(req.Phone); p != "" && normalizeComparePhone(p) != normalizeComparePhone(curPhone) {
			return nil, fmt.Errorf("No. WA pelanggan ini terhubung ke akun Bookinaja/tenant lain, jadi tidak bisa diubah")
		}
		// Baris alias juga jadi penaut pelanggan ke tenant (muncul di daftar
		// walau belum bertransaksi); nama sama dgn asli tetap disimpan.
		if err := s.repo.SetTenantName(ctx, cID, tID, strings.TrimSpace(req.Name), req.Notes); err != nil {
			return nil, err
		}
		return s.repo.FindByIDForTenant(ctx, cID, tID)
	}
	// Tenant pemilik data: ubah data asli; baris alias diselaraskan (penaut).
	_ = s.repo.SetTenantName(ctx, cID, tID, strings.TrimSpace(req.Name), nil)
	return s.repo.AdminUpdateCustomer(ctx, cID, tID, req)
}

// GetMyPointActivity mengembalikan riwayat poin lintas-tenant untuk customer
// yang sedang login (dipakai layar loyalty mobile).
func (s *Service) GetMyPointActivity(ctx context.Context, customerID string, limit int) ([]CustomerPointEvent, error) {
	cid, err := uuid.Parse(customerID)
	if err != nil {
		return nil, errors.New("ID pelanggan tidak valid")
	}
	events, err := s.repo.ListPointActivity(ctx, cid, nil, limit)
	if err != nil {
		return nil, err
	}
	if events == nil {
		events = []CustomerPointEvent{}
	}
	return events, nil
}

func (s *Service) GetPointSummary(ctx context.Context, id, tenantID string, limit int) (*CustomerPointSummary, error) {
	cID, err := uuid.Parse(id)
	if err != nil {
		return nil, fmt.Errorf("id customer tidak valid")
	}

	cust, err := s.repo.FindByID(ctx, cID)
	if err != nil || cust == nil {
		return nil, fmt.Errorf("customer tidak ditemukan")
	}

	var tenantUUID *uuid.UUID
	earnedAtTenant := 0
	if strings.TrimSpace(tenantID) != "" {
		tID, err := uuid.Parse(tenantID)
		if err != nil {
			return nil, fmt.Errorf("id tenant tidak valid")
		}
		tenantUUID = &tID
		earnedAtTenant, _ = s.repo.SumEarnedPointsAtTenant(ctx, cID, tID)
	}

	activity, err := s.repo.ListPointActivity(ctx, cID, tenantUUID, limit)
	if err != nil {
		return nil, err
	}

	return &CustomerPointSummary{
		Balance:          cust.LoyaltyPoints,
		EarnedAtTenant:   earnedAtTenant,
		Activity:         activity,
		EarningRuleLabel: "1 poin setiap Rp10.000 pembayaran lunas",
	}, nil
}

func (s *Service) sendOTP(ctx context.Context, key, phone, name, purpose string) error {
	if err := s.enforceOTPSendLimit(ctx, key); err != nil {
		return err
	}

	otpCode, err := generateOTPCode()
	if err != nil {
		return fmt.Errorf("sistem verifikasi sedang sibuk. Silakan coba lagi sebentar")
	}
	if err := s.redis.Set(ctx, key, otpCode, 5*time.Minute).Err(); err != nil {
		return fmt.Errorf("sistem verifikasi sedang sibuk. Silakan coba lagi sebentar")
	}

	actionLabel := mapOTPPurposeLabel(purpose)
	msg := fmt.Sprintf(
		"Halo *%s*,\n\nKode OTP %s Anda adalah: *%s*\n\nKode ini berlaku selama 5 menit. Jangan berikan kode ini kepada siapapun termasuk pihak staff.",
		name,
		actionLabel,
		otpCode,
	)

	// Jalur utama: WhatsApp resmi (WABA) demi kredibilitas di sentuhan pertama —
	// dibatasi cap harian agar biaya kategori authentication terkendali. Di atas
	// cap atau bila WABA gagal → fallback ke Fonnte.
	var (
		success  bool
		provider = "fonnte"
		waMsgID  string
	)
	useWA := s.otpWA != nil
	if useWA && s.otpDailyCap > 0 {
		if n, cErr := s.otpWA.OTPSentTodayCount(ctx); cErr == nil && n >= s.otpDailyCap {
			useWA = false // cap harian tercapai → hemat biaya, pakai Fonnte
		}
	}
	err = nil
	if useWA {
		if id, wErr := s.otpWA.SendOTP(ctx, phone, otpCode); wErr == nil {
			success, provider, waMsgID = true, "whatsapp_waba", id
		} else {
			err = wErr // catat, lalu fallback ke Fonnte
		}
	}
	if !success {
		if ok, fErr := fonnte.SendMessage(phone, msg); ok {
			success, provider, err = true, "fonnte", nil
		} else if fErr != nil {
			err = fErr
		}
	}
	_ = waMsgID

	if strings.ToLower(strings.TrimSpace(os.Getenv("GIN_MODE"))) != "release" {
		fmt.Printf("[WA OTP] purpose=%s phone=%s provider=%s success=%v message_len=%d\n",
			purpose, phone, provider, success, len(msg))
	}

	// Audit pengiriman OTP (metadata saja, tanpa kode) untuk observability &
	// anti-abuse di platform admin. Best-effort; kegagalan log tidak menggagalkan.
	if s.emailAudit != nil {
		status := "sent"
		errMsg := ""
		if err != nil || !success {
			status = "failed"
			if err != nil {
				errMsg = err.Error()
			} else {
				errMsg = "provider menolak pengiriman (fonnte returned false)"
			}
		}
		_ = s.emailAudit.CreateOtpLog(ctx, platformadmin.CreateOtpLogInput{
			Channel:      "whatsapp",
			Scope:        purpose,
			Phone:        phone,
			Recipient:    name,
			Status:       status,
			ErrorMessage: errMsg,
		})
	}

	if err != nil || !success {
		if strings.ToLower(strings.TrimSpace(os.Getenv("GIN_MODE"))) != "release" {
			fmt.Printf("[WA OTP] send_failed purpose=%s phone=%s err=%v\n", purpose, phone, err)
		}
		return fmt.Errorf("kode verifikasi belum berhasil dikirim ke WhatsApp. Silakan coba lagi")
	}

	return nil
}

func (s *Service) consumeOTP(ctx context.Context, key, code string) error {
	savedCode, err := s.redis.Get(ctx, key).Result()
	if err == redis.Nil {
		return fmt.Errorf("kode verifikasi sudah kedaluwarsa. Silakan kirim ulang OTP")
	}
	if err != nil {
		return fmt.Errorf("verifikasi sedang mengalami kendala. Silakan coba lagi sebentar")
	}
	if savedCode != code {
		if s.tooManyOTPAttempts(ctx, key) {
			s.redis.Del(ctx, key)
			return fmt.Errorf("terlalu banyak percobaan kode. Silakan kirim ulang OTP")
		}
		return fmt.Errorf("kode verifikasi belum sesuai. Coba periksa lagi")
	}
	s.redis.Del(ctx, key, otpAttemptKey(key))
	return nil
}

func (s *Service) enforceOTPSendLimit(ctx context.Context, key string) error {
	if s.redis == nil {
		return nil
	}

	cooldownKey := key + ":cooldown"
	allowed, err := s.redis.SetNX(ctx, cooldownKey, "1", otpSendCooldown).Result()
	if err != nil {
		return fmt.Errorf("sistem verifikasi sedang sibuk. Silakan coba lagi sebentar")
	}
	if !allowed {
		return fmt.Errorf("tunggu sebentar sebelum meminta kode baru")
	}

	countKey := key + ":send-count"
	count, err := s.redis.Incr(ctx, countKey).Result()
	if err != nil {
		return fmt.Errorf("sistem verifikasi sedang sibuk. Silakan coba lagi sebentar")
	}
	if count == 1 {
		s.redis.Expire(ctx, countKey, otpSendWindow)
	}
	if count > otpMaxSends {
		return fmt.Errorf("terlalu banyak permintaan OTP. Coba lagi beberapa menit")
	}
	return nil
}

func (s *Service) tooManyOTPAttempts(ctx context.Context, key string) bool {
	if s.redis == nil {
		return false
	}
	attemptKey := otpAttemptKey(key)
	count, err := s.redis.Incr(ctx, attemptKey).Result()
	if err != nil {
		return false
	}
	if count == 1 {
		s.redis.Expire(ctx, attemptKey, otpAttemptWindow)
	}
	return count >= otpMaxAttempts
}

func generateOTPCode() (string, error) {
	n, err := cryptorand.Int(cryptorand.Reader, big.NewInt(1000000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

func otpRedisKey(scope, subject string) string {
	return fmt.Sprintf("otp:%s:%s", scope, subject)
}

func otpAttemptKey(key string) string {
	return key + ":attempts"
}

func emailActionRedisKey(action, token string) string {
	return fmt.Sprintf("email-action:%s:%s", strings.TrimSpace(action), strings.TrimSpace(token))
}

func (s *Service) storeEmailAction(ctx context.Context, action, token string, payload map[string]any) error {
	if s.redis == nil {
		return fmt.Errorf("sistem email sedang belum siap")
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return s.redis.Set(ctx, emailActionRedisKey(action, token), raw, emailActionTTL).Err()
}

func (s *Service) consumeEmailAction(ctx context.Context, action, token string) (map[string]any, error) {
	if s.redis == nil {
		return nil, fmt.Errorf("verifikasi email sedang mengalami kendala")
	}

	key := emailActionRedisKey(action, token)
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
	if err == redis.Nil {
		return nil, fmt.Errorf("link sudah kedaluwarsa atau tidak valid")
	}
	if errors.Is(err, redis.TxFailedErr) {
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

func (s *Service) sendAppEmail(ctx context.Context, to, subject, html, text, eventKey, templateKey string) error {
	if s.mailer == nil || !s.mailer.Enabled() {
		return fmt.Errorf("layanan email belum dikonfigurasi")
	}

	req := mailer.SendRequest{
		To:      []string{strings.TrimSpace(to)},
		Subject: strings.TrimSpace(subject),
		HTML:    strings.TrimSpace(html),
		Text:    strings.TrimSpace(text),
		Tags: map[string]string{
			"source":       "customer_auth",
			"event_key":    strings.TrimSpace(eventKey),
			"template_key": strings.TrimSpace(templateKey),
		},
	}

	var logID string
	var err error
	if s.emailAudit != nil {
		logID, err = s.emailAudit.CreateEmailLog(ctx, platformadmin.CreateEmailLogInput{
			Provider:       "resend",
			Source:         "customer_auth",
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
		return fmt.Errorf("email belum berhasil dikirim")
	}
	if s.emailAudit != nil && logID != "" {
		_ = s.emailAudit.UpdateEmailLogDispatch(ctx, logID, resp.ID, "accepted", "")
	}
	return nil
}

func mapOTPPurposeLabel(purpose string) string {
	switch purpose {
	case "register":
		return "aktivasi akun"
	case "reset-password":
		return "reset password"
	case "change-phone":
		return "pergantian nomor WhatsApp"
	default:
		return "login"
	}
}

func hashPassword(password *string) (*string, error) {
	if password == nil || strings.TrimSpace(*password) == "" {
		return nil, nil
	}

	hashed, err := bcrypt.GenerateFromPassword([]byte(*password), bcrypt.DefaultCost)
	if err != nil {
		return nil, fmt.Errorf("service: gagal mengamankan password pelanggan: %w", err)
	}

	hash := string(hashed)
	return &hash, nil
}

func timePtr(t time.Time) *time.Time {
	return &t
}

func normalizePhone(phone string) string {
	var builder strings.Builder
	builder.Grow(len(phone))
	for _, ch := range strings.TrimSpace(phone) {
		if ch >= '0' && ch <= '9' {
			builder.WriteRune(ch)
		}
	}
	return builder.String()
}

// localizePhone mengubah nomor ke bentuk lokal kanonik (digit tanpa satu prefix
// 62/0) supaya perbandingan cocok lintas format (+62 / 08 / 62). Harus sinkron
// dengan normalisasi di Repository.PhoneIsTenantBusinessNumber.
func localizePhone(phone string) string {
	d := normalizePhone(phone)
	if strings.HasPrefix(d, "62") {
		return d[2:]
	}
	if strings.HasPrefix(d, "0") {
		return d[1:]
	}
	return d
}

// ensurePhoneNotTenantBusiness menolak nomor yang terdaftar sebagai
// whatsapp_number tenant manapun — satu nomor HP hanya boleh satu peran, dan
// nomor bisnis milik tenant tak boleh dipakai membuat akun customer.
func (s *Service) ensurePhoneNotTenantBusiness(ctx context.Context, phone string) error {
	used, err := s.repo.PhoneIsTenantBusinessNumber(ctx, localizePhone(phone))
	if err != nil {
		return fmt.Errorf("kami belum bisa memverifikasi nomor WhatsApp saat ini")
	}
	if used {
		return fmt.Errorf("nomor ini terdaftar sebagai nomor bisnis tenant, tidak bisa dipakai untuk akun pelanggan. Gunakan nomor pribadi")
	}
	return nil
}

func translateGoogleClaimPersistError(err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("nomor WhatsApp ini sudah dipakai akun aktif. Masuk dulu lalu hubungkan Google dari profil akun yang sama")
	}
	if isUniqueConstraint(err, "uniq_customers_google_subject") {
		return fmt.Errorf("akun Google ini sudah pernah terhubung ke akun Bookinaja lain. Coba login Google lagi atau masuk ke akun yang sudah terhubung")
	}
	return fmt.Errorf("claim akun Google belum berhasil disimpan. Coba login Google lagi sebentar lagi")
}

func translateGoogleLinkError(err error) error {
	if isUniqueConstraint(err, "uniq_customers_google_subject") {
		return fmt.Errorf("akun Google ini sudah terhubung ke akun Bookinaja lain")
	}
	return fmt.Errorf("akun Google belum berhasil dihubungkan")
}

func isUniqueConstraint(err error, constraint string) bool {
	var pqErr *pq.Error
	if !errors.As(err, &pqErr) || pqErr.Code != "23505" {
		return false
	}
	return strings.EqualFold(strings.TrimSpace(pqErr.Constraint), strings.TrimSpace(constraint))
}

func maskPhone(phone string) string {
	phone = normalizePhone(phone)
	if len(phone) <= 4 {
		return phone
	}
	return strings.Repeat("*", len(phone)-4) + phone[len(phone)-4:]
}

func safeHTMLText(value string) string {
	replacer := strings.NewReplacer(
		"&", "&amp;",
		"<", "&lt;",
		">", "&gt;",
		`"`, "&quot;",
		"'", "&#39;",
	)
	return replacer.Replace(strings.TrimSpace(value))
}

func normalizeComparePhone(p string) string {
	d := strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, p)
	switch {
	case strings.HasPrefix(d, "62"):
		d = d[2:]
	case strings.HasPrefix(d, "0"):
		d = d[1:]
	}
	return d
}

// GetForTenant: customer dgn statistik & nama alias tenant (bila ada).
func (s *Service) GetForTenant(ctx context.Context, customerID uuid.UUID, tenantID string) (*Customer, error) {
	tID, err := uuid.Parse(strings.TrimSpace(tenantID))
	if err != nil {
		return nil, err
	}
	return s.repo.FindByIDForTenant(ctx, customerID, tID)
}

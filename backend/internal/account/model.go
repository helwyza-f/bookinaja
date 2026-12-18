package account

import (
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/lib/pq"
)

type Account struct {
	ID              uuid.UUID  `db:"id" json:"id"`
	Name            string     `db:"name" json:"name"`
	Email           string     `db:"email" json:"email"`
	Phone           string     `db:"phone" json:"phone,omitempty"`
	PasswordHash    string     `db:"password_hash" json:"-"`
	GoogleSubject   *string    `db:"google_subject" json:"google_subject,omitempty"`
	AppleSubject    *string    `db:"apple_subject" json:"-"`
	EmailVerifiedAt *time.Time `db:"email_verified_at" json:"email_verified_at,omitempty"`
	// PasswordSetupRequired = akun ini belum pernah set password sendiri (mis.
	// baru daftar via Google). App memakainya untuk menuntun "Buat password".
	PasswordSetupRequired bool      `db:"password_setup_required" json:"password_setup_required"`
	CreatedAt             time.Time `db:"created_at" json:"created_at"`
	UpdatedAt             time.Time `db:"updated_at" json:"updated_at"`

	// Attribution akuisisi (diisi saat daftar; kosong bila organik).
	UTMSource           string `db:"utm_source" json:"-"`
	UTMMedium           string `db:"utm_medium" json:"-"`
	UTMCampaign         string `db:"utm_campaign" json:"-"`
	UTMContent          string `db:"utm_content" json:"-"`
	UTMTerm             string `db:"utm_term" json:"-"`
	AcquisitionReferrer string `db:"acquisition_referrer" json:"-"`
	AcquisitionLanding  string `db:"acquisition_landing" json:"-"`
}

// Attribution = payload UTM/asal traffic yang dikirim klien saat daftar.
type Attribution struct {
	UTMSource   string `json:"utm_source"`
	UTMMedium   string `json:"utm_medium"`
	UTMCampaign string `json:"utm_campaign"`
	UTMContent  string `json:"utm_content"`
	UTMTerm     string `json:"utm_term"`
	Referrer    string `json:"referrer"`
	LandingPath string `json:"landing_path"`
}

// applyTo menuangkan attribution ke Account (dipangkas agar aman ke kolom DB).
func (a *Attribution) applyTo(acc *Account) {
	if a == nil {
		return
	}
	clip := func(s string, n int) string {
		s = strings.TrimSpace(s)
		if len(s) > n {
			return s[:n]
		}
		return s
	}
	acc.UTMSource = clip(a.UTMSource, 200)
	acc.UTMMedium = clip(a.UTMMedium, 200)
	acc.UTMCampaign = clip(a.UTMCampaign, 200)
	acc.UTMContent = clip(a.UTMContent, 200)
	acc.UTMTerm = clip(a.UTMTerm, 200)
	acc.AcquisitionReferrer = clip(a.Referrer, 500)
	acc.AcquisitionLanding = clip(a.LandingPath, 300)
}

type Workspace struct {
	ID                 uuid.UUID  `db:"id" json:"id"`
	TenantID           uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	OwnerUserID        uuid.UUID  `db:"owner_user_id" json:"owner_user_id"`
	Name               string     `db:"name" json:"name"`
	Slug               string     `db:"slug" json:"slug"`
	BusinessCategory   string     `db:"business_category" json:"business_category"`
	BusinessType       string     `db:"business_type" json:"business_type"`
	Status             string     `db:"status" json:"status"`
	Plan               string     `db:"plan" json:"plan"`
	SubscriptionStatus string     `db:"subscription_status" json:"subscription_status"`
	Timezone           string     `db:"timezone" json:"timezone"`
	WhatsappNumber     string     `db:"whatsapp_number" json:"whatsapp_number"`
	ReferredByTenantID *uuid.UUID `db:"referred_by_tenant_id" json:"referred_by_tenant_id,omitempty"`
	CreatedAt          time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt          time.Time  `db:"updated_at" json:"updated_at"`
}

type WorkspaceMembership struct {
	ID             uuid.UUID      `db:"id" json:"id"`
	AccountID      uuid.UUID      `db:"account_id" json:"account_id"`
	WorkspaceID    uuid.UUID      `db:"workspace_id" json:"workspace_id"`
	AdminUserID    uuid.UUID      `db:"admin_user_id" json:"admin_user_id"`
	Role           string         `db:"role" json:"role"`
	PermissionKeys pq.StringArray `db:"permission_keys" json:"permission_keys"`
	Status         string         `db:"status" json:"status"`
	CreatedAt      time.Time      `db:"created_at" json:"created_at"`
	UpdatedAt      time.Time      `db:"updated_at" json:"updated_at"`
}

type OnboardingState struct {
	WorkspaceID       uuid.UUID       `db:"workspace_id" json:"workspace_id"`
	CurrentStep       string          `db:"current_step" json:"current_step"`
	CompletedSteps    pq.StringArray  `db:"completed_steps" json:"completed_steps"`
	SelectedStartMode string          `db:"selected_start_mode" json:"selected_start_mode"`
	IsCompleted       bool            `db:"is_completed" json:"is_completed"`
	StartedAt         time.Time       `db:"started_at" json:"started_at"`
	CompletedAt       *time.Time      `db:"completed_at" json:"completed_at,omitempty"`
	UpdatedAt         time.Time       `db:"updated_at" json:"updated_at"`
	Seed              *OnboardingSeed `db:"-" json:"seed,omitempty"`
}

type OnboardingSeed struct {
	Resource       OnboardingResourceSeed `json:"resource"`
	Business       OnboardingBusinessSeed `json:"business"`
	PaymentMethods PaymentOnboardingReq   `json:"payment_methods"`
}

type OnboardingResourceSeed struct {
	ResourceName     string `db:"resource_name" json:"resource_name"`
	ResourceCategory string `db:"resource_category" json:"resource_category"`
	ResourceDesc     string `db:"resource_description" json:"resource_description"`
	ResourceImageURL string `db:"resource_image_url" json:"resource_image_url"`
	PriceName        string `db:"price_name" json:"price_name"`
	Price            int64  `db:"price" json:"price"`
	PriceUnit        string `db:"price_unit" json:"price_unit"`
	UnitDuration     int    `db:"unit_duration" json:"unit_duration"`
}

type OnboardingBusinessSeed struct {
	OpenTime       string `db:"open_time" json:"open_time"`
	CloseTime      string `db:"close_time" json:"close_time"`
	WhatsappNumber string `db:"whatsapp_number" json:"whatsapp_number"`
}

type SignupReq struct {
	Name         string       `json:"name"`
	Email        string       `json:"email" binding:"required,email"`
	Phone        string       `json:"phone"`
	Password     string       `json:"password" binding:"required,min=6"`
	ReferralCode string       `json:"referral_code"`
	Attribution  *Attribution `json:"attribution"`
}

type SignupResponse struct {
	Account              Account `json:"account"`
	VerificationRequired bool    `json:"verification_required"`
	EmailSent            bool    `json:"email_sent"`
	Message              string  `json:"message"`
	// Token sesi diterbitkan langsung saat daftar (verifikasi DITUNDA): owner
	// bisa langsung masuk & menyiapkan bisnis; verifikasi email menjadi syarat
	// sebelum Terbitkan, bukan tembok di depan.
	Token        string `json:"token,omitempty"`
	RefreshToken string `json:"refresh_token,omitempty"`
}

type LoginReq struct {
	Email    string `json:"email" binding:"required,email"`
	Password string `json:"password" binding:"required"`
}

type GoogleAuthReq struct {
	IDToken     string       `json:"id_token" binding:"required"`
	Attribution *Attribution `json:"attribution"`
}

type EmailVerificationRequestReq struct {
	Email string `json:"email" binding:"required,email"`
}

type EmailVerificationVerifyReq struct {
	Token string `json:"token" binding:"required"`
}

type PasswordResetRequestReq struct {
	Email string `json:"email" binding:"required,email"`
}

type PasswordResetVerifyReq struct {
	Token       string `json:"token" binding:"required"`
	NewPassword string `json:"new_password" binding:"required,min=6"`
}

type AuthResponse struct {
	Token        string  `json:"token"`
	RefreshToken string  `json:"refresh_token,omitempty"`
	Account      Account `json:"account"`
	// IsNewAccount = akun baru dibuat pada request ini (Google signup pertama).
	// Klien memakainya untuk trigger konversi CompleteRegistration sekali saja.
	IsNewAccount bool `json:"is_new_account,omitempty"`
}

// PasswordSetupReq = buat password pertama kali (tanpa password lama). Hanya
// boleh saat Account.PasswordSetupRequired == true (mis. akun Google).
type PasswordSetupReq struct {
	NewPassword string `json:"new_password" binding:"required,min=6"`
}

type EmailVerificationResponse struct {
	Email   string `json:"email,omitempty"`
	Message string `json:"message"`
}

type AuthMeResponse struct {
	Account    Account             `json:"account"`
	Workspaces []WorkspaceListItem `json:"workspaces"`
}

type CreateWorkspaceReq struct {
	Name             string `json:"name" binding:"required"`
	Slug             string `json:"slug"`
	BusinessCategory string `json:"business_category"`
	AppMode          string `json:"app_mode"` // booking_pos | booking_only | pos_only
	ReferralCode     string `json:"referral_code"`
	// WhatsappNumber = nomor yang dihubungi pelanggan (admin/toko). Kosong =
	// sama dengan No. WA owner (accounts.phone), termasuk klien versi lama.
	WhatsappNumber string `json:"whatsapp_number"`
}

type OnboardingStepUpdateReq struct {
	SelectedStartMode string               `json:"selected_start_mode"`
	NextStep          string               `json:"next_step"`
	Complete          bool                 `json:"complete"`
	ResourceName      string               `json:"resource_name"`
	ResourceCategory  string               `json:"resource_category"`
	ResourceDesc      string               `json:"resource_description"`
	ResourceImageURL  string               `json:"resource_image_url"`
	PriceName         string               `json:"price_name"`
	Price             int64                `json:"price"`
	PriceUnit         string               `json:"price_unit"`
	UnitDuration      int                  `json:"unit_duration"`
	OpenTime          string               `json:"open_time"`
	CloseTime         string               `json:"close_time"`
	WhatsappNumber    string               `json:"whatsapp_number"`
	PaymentMethods    PaymentOnboardingReq `json:"payment_methods"`
	FirstBooking      FirstBookingReq      `json:"first_booking"`
}

type PaymentOnboardingReq struct {
	BankTransferEnabled bool   `json:"bank_transfer_enabled"`
	BankName            string `json:"bank_name"`
	BankAccountName     string `json:"bank_account_name"`
	BankAccountNumber   string `json:"bank_account_number"`
	BankInstructions    string `json:"bank_instructions"`
	QRISStaticEnabled   bool   `json:"qris_static_enabled"`
	QRISImageURL        string `json:"qris_image_url"`
	QRISInstructions    string `json:"qris_instructions"`
}

type FirstBookingReq struct {
	CustomerName  string `json:"customer_name"`
	CustomerPhone string `json:"customer_phone"`
	BookingDate   string `json:"booking_date"`
	BookingTime   string `json:"booking_time"`
	BookingMode   string `json:"booking_mode"`
	Quantity      int    `json:"quantity"`
}

type WorkspaceListItem struct {
	Workspace
	Role string `json:"role"`
	// Sumber langganan dari tenants (kebenaran), untuk badge plan/grace di picker.
	SubscriptionPeriodEnd *time.Time `db:"subscription_current_period_end" json:"subscription_period_end,omitempty"`
	LifetimeDeal          bool       `db:"lifetime_deal" json:"lifetime_deal"`
	GracePhase            int        `db:"-" json:"grace_phase"`
	// IsPublished (dari tenants) = tenant sudah tayang ke customer = onboarding
	// tuntas & live. Dipakai untuk merekonsiliasi OnboardingState.IsCompleted yang
	// bisa basi (flag wizard web tak ikut ter-set saat setup lewat mobile).
	IsPublished     bool             `db:"is_published" json:"-"`
	OnboardingState *OnboardingState `json:"onboarding_state,omitempty"`
}

type CreateWorkspaceResponse struct {
	Workspace       Workspace           `json:"workspace"`
	Membership      WorkspaceMembership `json:"membership"`
	OnboardingState OnboardingState     `json:"onboarding_state"`
	// Token sesi yang SUDAH ter-scope ke tenant/workspace baru. Client adopsi
	// token ini setelah membuat workspace agar endpoint admin (mis.
	// /admin/profile) langsung jalan tanpa perlu switch/relogin. Token akun
	// (Google/email) tidak membawa tenant_id sehingga profil 404 tanpa ini.
	Token string `json:"token,omitempty"`
	// Kode undangan dikirim tapi tidak dipasang (mis. kode bisnis sendiri).
	ReferralNote string `json:"referral_note,omitempty"`
}

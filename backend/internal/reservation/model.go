package reservation

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"github.com/helwiza/backend/internal/bookingform"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/pricing"
)

type Booking struct {
	ID                    uuid.UUID  `db:"id" json:"id"`
	TenantID              uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	CustomerID            uuid.UUID  `db:"customer_id" json:"customer_id"`
	ResourceID            uuid.UUID  `db:"resource_id" json:"resource_id"`
	StartTime             time.Time  `db:"start_time" json:"start_time"`
	EndTime               time.Time  `db:"end_time" json:"end_time"`
	AccessToken           uuid.UUID  `db:"access_token" json:"access_token"`
	Status                string     `db:"status" json:"status"` // pending, active, ongoing, completed, cancelled
	PromoID               *uuid.UUID `db:"promo_id" json:"promo_id,omitempty"`
	PromoCode             *string    `db:"promo_code" json:"promo_code,omitempty"`
	OriginalGrandTotal    *float64   `db:"original_grand_total" json:"original_grand_total,omitempty"`
	DiscountAmount        float64    `db:"discount_amount" json:"discount_amount"`
	PromoSnapshot         JSONB      `db:"promo_snapshot" json:"promo_snapshot"`
	GrandTotal            float64    `db:"grand_total" json:"grand_total"`
	DepositAmount         float64    `db:"deposit_amount" json:"deposit_amount"`
	PaidAmount            float64    `db:"paid_amount" json:"paid_amount"`
	BalanceDue            float64    `db:"balance_due" json:"balance_due"`
	PaymentStatus         string     `db:"payment_status" json:"payment_status"`
	PaymentMethod         string     `db:"payment_method" json:"payment_method"`
	PaymentMode           string     `db:"payment_mode" json:"payment_mode"`
	DepositOverrideActive bool       `db:"deposit_override_active" json:"deposit_override_active"`
	DepositOverrideReason *string    `db:"deposit_override_reason" json:"deposit_override_reason"`
	DepositOverrideBy     *string    `db:"deposit_override_by" json:"deposit_override_by"`
	DepositOverrideAt     *time.Time `db:"deposit_override_at" json:"deposit_override_at"`
	Reminder20MSentAt     *time.Time `db:"reminder_20m_sent_at" json:"reminder_20m_sent_at"`
	Reminder5MSentAt      *time.Time `db:"reminder_5m_sent_at" json:"reminder_5m_sent_at"`
	SessionActivatedAt    *time.Time `db:"session_activated_at" json:"session_activated_at"`
	CompletedAt           *time.Time `db:"completed_at" json:"completed_at"`
	CancelledAt           *time.Time `db:"cancelled_at" json:"cancelled_at"`
	CancellationReason    *string    `db:"cancellation_reason" json:"cancellation_reason,omitempty"`
	CancelledBy           *string    `db:"cancelled_by" json:"cancelled_by,omitempty"`
	SettledAt             *time.Time `db:"settled_at" json:"settled_at"`
	LastStatusChangedAt   *time.Time `db:"last_status_changed_at" json:"last_status_changed_at"`
	CreatedAt             time.Time  `db:"created_at" json:"created_at"`
	InternalNote          *string    `db:"internal_note" json:"internal_note,omitempty"`
	RescheduledAt         *time.Time `db:"rescheduled_at" json:"rescheduled_at,omitempty"`
	RescheduleCount       int        `db:"reschedule_count" json:"reschedule_count"`
	NoShowAt              *time.Time `db:"no_show_at" json:"no_show_at,omitempty"`
	NeedsRefund           bool       `db:"needs_refund" json:"needs_refund"`
	NeedsRefundReason     string     `db:"needs_refund_reason" json:"needs_refund_reason"`
	HoldUntil             *time.Time `db:"hold_until" json:"hold_until,omitempty"`
	// Jawaban pertanyaan booking (snapshot label+jawaban, migration 000175).
	// WAJIB dipetakan: banyak query memakai SELECT * / b.* FROM bookings.
	FormAnswers JSONB `db:"form_answers" json:"form_answers"`
	// Pesan/request khusus dari customer saat booking (migr 000196; wajib
	// dipetakan krn SELECT *).
	CustomerNote *string `db:"customer_note" json:"customer_note,omitempty"`
	// Soft-delete (kolom baru; wajib dipetakan karena banyak query SELECT *).
	DeletedAt     *time.Time `db:"deleted_at" json:"deleted_at,omitempty"`
	DeletedBy     *string    `db:"deleted_by" json:"deleted_by,omitempty"`
	DeletedReason *string    `db:"deleted_reason" json:"deleted_reason,omitempty"`
	// Snapshot aturan harga fleksibel (kolom baru; wajib dipetakan karena
	// SELECT * bookings). BaseSubtotal = harga dasar sebelum aturan;
	// PricingRuleDiscount = delta aturan (negatif = turun); PricingRuleSnapshot
	// = jejak aturan terpakai ([{name, delta}]).
	BaseSubtotal        float64 `db:"base_subtotal" json:"base_subtotal"`
	PricingRuleDiscount float64 `db:"pricing_rule_discount" json:"pricing_rule_discount"`
	PricingRuleSnapshot JSONB   `db:"pricing_rule_snapshot" json:"pricing_rule_snapshot"`
	// Tukar poin loyalti (kolom baru migrasi 000145; wajib dipetakan krn SELECT *).
	// LoyaltyPointsUsed = poin ditukar jadi diskon (di DiscountAmount, XOR promo);
	// LoyaltyPointsRedeemedAt = penanda ledger negatif sudah ditulis saat completed+lunas.
	LoyaltyPointsUsed       int        `db:"loyalty_points_used" json:"loyalty_points_used"`
	LoyaltyPointsRedeemedAt *time.Time `db:"loyalty_points_redeemed_at" json:"loyalty_points_redeemed_at,omitempty"`
	// Tebus hadiah stempel saat booking (kolom baru migrasi 000147; wajib dipetakan
	// krn SELECT *). LoyaltyRewardValue = nilai diskon hadiah (di DiscountAmount,
	// XOR promo/poin); LoyaltyRewardCardID = kartu sumber; LoyaltyRewardRedeemedAt =
	// penanda stempel sudah dipotong (ledger redeem_reward) saat completed+lunas.
	LoyaltyRewardValue      int        `db:"loyalty_reward_value" json:"loyalty_reward_value"`
	LoyaltyRewardCardID     *uuid.UUID `db:"loyalty_reward_card_id" json:"loyalty_reward_card_id,omitempty"`
	LoyaltyRewardRedeemedAt *time.Time `db:"loyalty_reward_redeemed_at" json:"loyalty_reward_redeemed_at,omitempty"`
}

type BookingOption struct {
	ID             uuid.UUID `db:"id" json:"id"`
	BookingID      uuid.UUID `db:"booking_id" json:"booking_id"`
	ResourceItemID uuid.UUID `db:"resource_item_id" json:"resource_item_id"`
	Quantity       int       `db:"quantity" json:"quantity"`
	PriceAtBooking float64   `db:"price_at_booking" json:"price_at_booking"`
}

type CreateBookingReq struct {
	ResourceID    string   `json:"resource_id" binding:"required"`
	CustomerName  string   `json:"customer_name"` // opsional bila nomor sudah terdaftar
	CustomerPhone string   `json:"customer_phone" binding:"required"`
	ItemIDs       []string `json:"item_ids"`
	StartTime     string   `json:"start_time" binding:"required"`
	Duration      int      `json:"duration" binding:"required,min=1"`
	PromoCode     string   `json:"promo_code"`
	LoyaltyPoints int      `json:"loyalty_points"` // tukar poin → diskon (XOR promo, Fase 1b)
	LoyaltyReward bool     `json:"loyalty_reward"` // tebus hadiah stempel (XOR promo/poin) saat kartu penuh
	Status        string   `json:"status"`         // Tambahkan ini: opsional (pending, active, confirmed)
	BookingMode   string   `json:"booking_mode"`
	// Jawaban pertanyaan booking. nil (klien lama) = wajib tak ditegakkan.
	FormAnswers *[]bookingform.AnswerInput `json:"form_answers"`
	// Pesan/request khusus customer (opsional, maks 500 karakter).
	CustomerNote string `json:"customer_note"`
}

// PreviewBookingReq - permintaan hitung harga+DP tanpa membuat booking.
// Dipakai app customer untuk menampilkan "bayar sekarang (DP)" sebelum commit.
type PreviewBookingReq struct {
	ResourceID    string   `json:"resource_id" binding:"required"`
	ItemIDs       []string `json:"item_ids"`
	StartTime     string   `json:"start_time"`
	Duration      int      `json:"duration" binding:"required,min=1"`
	PromoCode     string   `json:"promo_code"`
	LoyaltyPoints int      `json:"loyalty_points"` // opsional: pratinjau diskon tukar poin (XOR promo)
	LoyaltyReward bool     `json:"loyalty_reward"` // opsional: pratinjau diskon tebus hadiah stempel (XOR promo/poin)
	CustomerPhone string   `json:"customer_phone"` // opsional: resolve harga member
}

// BookingPreviewResult - hasil hitung server-authoritative untuk satu pilihan.
type BookingPreviewResult struct {
	GrandTotal         float64 `json:"grand_total"`
	OriginalGrandTotal float64 `json:"original_grand_total"`
	DiscountAmount     float64 `json:"discount_amount"`
	DepositAmount      float64 `json:"deposit_amount"`
	BalanceDue         float64 `json:"balance_due"`
	AmountDueNow       float64 `json:"amount_due_now"`
	PaymentMode        string  `json:"payment_mode"`
	Timezone           string  `json:"timezone"`
	// Aturan harga fleksibel (Pro). BaseSubtotal = harga baris dasar sebelum
	// aturan; PricingRuleDiscount = delta aturan (negatif = turun);
	// AppliedPricingRules = jejak aturan terpakai untuk ditampilkan.
	BaseSubtotal        float64           `json:"base_subtotal"`
	PricingRuleDiscount float64           `json:"pricing_rule_discount"`
	AppliedPricingRules []pricing.Applied `json:"applied_pricing_rules,omitempty"`
	// Promo BOGO (beli 1 gratis 1 lintas-booking). BogoFree = lapangan ini gratis
	// karena melengkapi pasangan di slot sama; BogoPromoName = nama promo pemicu;
	// BogoNextFree = lapangan ini bayar, tapi 1 booking identik berikutnya gratis
	// (nudge "pesan 1 lagi di jam ini"). BogoPromoName terisi juga saat NextFree.
	BogoFree      bool   `json:"bogo_free"`
	BogoNextFree  bool   `json:"bogo_next_free"`
	BogoPromoName string `json:"bogo_promo_name,omitempty"`
	// RangeAvailable = rentang start..end (sepanjang durasi, termasuk lintas
	// hari untuk paket hari/minggu/bulan/tahun) bebas bentrok. Nil bila preview
	// tanpa jam mulai. Dipakai web & mobile utk memberi tahu sebelum submit.
	RangeAvailable *bool `json:"range_available,omitempty"`
}

type OrderItem struct {
	ID              uuid.UUID `db:"id" json:"id"`
	BookingID       uuid.UUID `db:"booking_id" json:"booking_id"`
	FnbItemID       uuid.UUID `db:"fnb_item_id" json:"fnb_item_id"`
	ItemName        string    `db:"item_name" json:"item_name"`
	Quantity        int       `db:"quantity" json:"quantity"`
	PriceAtPurchase float64   `db:"price_at_purchase" json:"price_at_purchase"`
	Subtotal        float64   `db:"subtotal" json:"subtotal"`
	// Snapshot opsi menu ({"options":[...]}) - paritas sales_order_items.metadata.
	Metadata *json.RawMessage `db:"metadata" json:"metadata,omitempty"`
}

type ControllerFeatureFlags struct {
	EnableFnb    bool `json:"enable_fnb"`
	EnableAddons bool `json:"enable_addons"`
}

type BookingDetail struct {
	Booking
	TenantName          string `db:"tenant_name" json:"tenant_name"`
	TenantSlug          string `db:"tenant_slug" json:"tenant_slug"`
	TenantGooglePlaceID string `db:"tenant_google_place_id" json:"tenant_google_place_id,omitempty"`
	Timezone            string `db:"timezone" json:"timezone"`
	// CreatedByName hanya terisi di daftar booking tenant (siapa yang membuat).
	CreatedByName      string                 `db:"created_by_name" json:"created_by_name,omitempty"`
	BookingFormConfig  JSONB                  `db:"booking_form_config" json:"-"`
	ControllerFeatures ControllerFeatureFlags `json:"controller_features"`
	CustomerName       string                 `db:"customer_name" json:"customer_name"`
	CustomerPhone      string                 `db:"customer_phone" json:"customer_phone"`
	ResourceName       string                 `db:"resource_name" json:"resource_name"`
	UnitPrice          float64                `db:"unit_price" json:"unit_price"`
	UnitDuration       int                    `db:"unit_duration" json:"unit_duration"`
	TotalResource      float64                `db:"total_resource" json:"total_resource"`
	TotalFnb           float64                `db:"total_fnb" json:"total_fnb"`
	GrandTotal         float64                `db:"grand_total" json:"grand_total"`
	DiscountAmount     float64                `db:"discount_amount" json:"discount_amount"`
	ResourceAddons     []ResourceItemSimple   `json:"resource_addons"`
	// Paket utama resource yang bisa dipakai utk perpanjang sesi (mis. sesi
	// pagi 4 jam diperpanjang dgn "Sesi 1 jam").
	ResourceExtendOptions []ResourceExtendOption `json:"resource_extend_options"`
	// Paket utama yang dipakai booking (default pilihan perpanjang).
	CurrentExtendItemID   *uuid.UUID `json:"current_extend_item_id"`
	CanCustomerCancel     bool       `db:"-" json:"can_customer_cancel"`
	CanCustomerReschedule bool       `db:"-" json:"can_customer_reschedule"`
	CancelRequireReason   bool       `db:"-" json:"cancel_require_reason"`
	// Pembatalan mandiri aktif tapi batas waktu (jam sebelum jadwal) sudah lewat.
	CancelCutoffPassed bool `db:"-" json:"cancel_cutoff_passed"`
	CancelCutoffHours  int  `db:"-" json:"cancel_cutoff_hours"`
	// Nomor WA bisnis (diisi saat batas batal lewat → tombol hubungi bisnis).
	TenantWhatsapp  string                         `db:"-" json:"tenant_whatsapp,omitempty"`
	PaymentMethods  []BookingPaymentMethod         `json:"payment_methods"`
	PaymentAttempts []BookingPaymentAttemptSummary `json:"payment_attempts"`
	Options         []BookingOptionDetail          `json:"options"`
	Orders          []OrderItem                    `json:"orders"`
	Events          []BookingEvent                 `json:"events"`
	// AllowedActions: aksi admin yang SAH menurut state booking (sumber tunggal
	// gating web + mobile; izin role tetap dicek klien & middleware).
	AllowedActions *BookingAllowedActions `db:"-" json:"allowed_actions,omitempty"`
	// CustomerLink: link login-otomatis ke detail booking (sama dgn link di WA
	// konfirmasi) - untuk disalin admin & dikirim manual ke pelanggan.
	CustomerLink string `db:"-" json:"customer_link,omitempty"`
}

type BookingAllowedActions struct {
	Confirm           bool `json:"confirm"`
	Start             bool `json:"start"`
	Complete          bool `json:"complete"`
	CompleteAndSettle bool `json:"complete_and_settle"` // sesi aktif + ada sisa → akhiri lalu lunasi
	Cancel            bool `json:"cancel"`
	Reschedule        bool `json:"reschedule"`
	NoShow            bool `json:"no_show"`
	RecordDeposit     bool `json:"record_deposit"`
	OverrideDeposit   bool `json:"override_deposit"`
	Settle            bool `json:"settle"`
	Extend            bool `json:"extend"`
	SendReceipt       bool `json:"send_receipt"`        // nota boleh dibagikan (lunas)
	SendReceiptServer bool `json:"send_receipt_server"` // boleh lewat server (lihat fonnte.ServerReceiptAllowed)
	NeedsRefund       bool `json:"needs_refund"`
	// Rincian bisa ditambah/dikurangi: sesi berjalan/selesai, belum lunas,
	// tak menunggu verifikasi.
	EditItems bool `json:"edit_items"`
}

type BookingPaymentMethod struct {
	Code             string `json:"code" db:"code"`
	DisplayName      string `json:"display_name" db:"display_name"`
	Category         string `json:"category" db:"category"`
	VerificationType string `json:"verification_type" db:"verification_type"`
	Channel          string `json:"channel" db:"channel"` // 'online' | 'offline'
	Provider         string `json:"provider" db:"provider"`
	Instructions     string `json:"instructions" db:"instructions"`
	IsActive         bool   `json:"is_active" db:"is_active"`
	SortOrder        int    `json:"sort_order" db:"sort_order"`
	Metadata         JSONB  `json:"metadata" db:"metadata"`
}

type BookingPaymentAttemptSummary struct {
	ID               uuid.UUID  `json:"id" db:"id"`
	MethodCode       string     `json:"method_code" db:"method_code"`
	MethodLabel      string     `json:"method_label" db:"method_label"`
	VerificationType string     `json:"verification_type" db:"verification_type"`
	PaymentScope     string     `json:"payment_scope" db:"payment_scope"`
	Amount           int64      `json:"amount" db:"amount"`
	Status           string     `json:"status" db:"status"`
	ReferenceCode    string     `json:"reference_code" db:"reference_code"`
	PayerNote        string     `json:"payer_note" db:"payer_note"`
	AdminNote        string     `json:"admin_note" db:"admin_note"`
	ProofURL         string     `json:"proof_url" db:"proof_url"`
	CreatedAt        time.Time  `json:"created_at" db:"created_at"`
	SubmittedAt      *time.Time `json:"submitted_at" db:"submitted_at"`
	VerifiedAt       *time.Time `json:"verified_at" db:"verified_at"`
	RejectedAt       *time.Time `json:"rejected_at" db:"rejected_at"`
}

type BookingEvent struct {
	ID          uuid.UUID  `db:"id" json:"id"`
	BookingID   uuid.UUID  `db:"booking_id" json:"booking_id"`
	TenantID    uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	CustomerID  *uuid.UUID `db:"customer_id" json:"customer_id,omitempty"`
	ActorUserID *uuid.UUID `db:"actor_user_id" json:"actor_user_id,omitempty"`
	ActorType   string     `db:"actor_type" json:"actor_type"`
	ActorName   string     `db:"actor_name" json:"actor_name,omitempty"`
	ActorEmail  string     `db:"actor_email" json:"actor_email,omitempty"`
	ActorRole   string     `db:"actor_role" json:"actor_role,omitempty"`
	EventType   string     `db:"event_type" json:"event_type"`
	Title       string     `db:"title" json:"title"`
	Description string     `db:"description" json:"description"`
	Metadata    []byte     `db:"metadata" json:"metadata"`
	CreatedAt   time.Time  `db:"created_at" json:"created_at"`
}

type JSONB []byte

func (j JSONB) Value() (driver.Value, error) {
	if len(j) == 0 {
		return []byte("{}"), nil
	}
	if !json.Valid(j) {
		return nil, fmt.Errorf("invalid jsonb payload")
	}
	return []byte(j), nil
}

func (j *JSONB) Scan(src any) error {
	switch value := src.(type) {
	case nil:
		*j = JSONB(`{}`)
		return nil
	case []byte:
		*j = append((*j)[:0], value...)
		return nil
	case string:
		*j = append((*j)[:0], value...)
		return nil
	default:
		return fmt.Errorf("unsupported jsonb source %T", src)
	}
}

func (j JSONB) MarshalJSON() ([]byte, error) {
	if len(j) == 0 {
		return []byte(`{}`), nil
	}
	if json.Valid(j) {
		return j, nil
	}
	return json.Marshal(string(j))
}

func (j *JSONB) UnmarshalJSON(data []byte) error {
	if len(data) == 0 {
		*j = JSONB(`{}`)
		return nil
	}
	if !json.Valid(data) {
		return fmt.Errorf("invalid jsonb payload")
	}
	*j = append((*j)[:0], data...)
	return nil
}

type ActorContext struct {
	Type   string
	UserID *uuid.UUID
	Name   string
	Email  string
	Role   string
}

// CancellationPolicy = kebijakan pembatalan tenant (dibaca saat customer cancel).
type CancellationPolicy struct {
	CustomerCancelEnabled bool   `db:"customer_cancel_enabled"`
	CutoffHours           int    `db:"cutoff_hours"`
	RefundMode            string `db:"refund_mode"`
	RequireReason         bool   `db:"require_reason"`
	AllowedStatuses       string `db:"allowed_statuses"`
}

func defaultControllerFeatures() ControllerFeatureFlags {
	return ControllerFeatureFlags{
		EnableFnb:    true,
		EnableAddons: true,
	}
}

func resolveControllerFeatures(raw JSONB) ControllerFeatureFlags {
	features := defaultControllerFeatures()
	if len(raw) == 0 || string(raw) == "{}" {
		return features
	}

	var payload struct {
		ControllerFeatures struct {
			EnableFnb    *bool `json:"enable_fnb"`
			EnableAddons *bool `json:"enable_addons"`
		} `json:"controller_features"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return features
	}
	if payload.ControllerFeatures.EnableFnb != nil {
		features.EnableFnb = *payload.ControllerFeatures.EnableFnb
	}
	if payload.ControllerFeatures.EnableAddons != nil {
		features.EnableAddons = *payload.ControllerFeatures.EnableAddons
	}
	return features
}

type ReceiptDeliveryResult struct {
	Message string `json:"message"`
	Target  string `json:"target"`
}

type PromoRedemptionInput struct {
	PromoID         uuid.UUID
	CustomerID      uuid.UUID
	PromoCode       string
	DiscountAmount  float64
	OriginalAmount  float64
	FinalAmount     float64
	SnapshotPayload []byte
}

type ReceiptContext struct {
	Booking
	TenantName          string  `db:"tenant_name"`
	TenantPlan          string  `db:"tenant_plan"`
	TenantStatus        string  `db:"tenant_status"`
	ReceiptHideWordmark bool    `db:"receipt_hide_wordmark"`
	Timezone            string  `db:"timezone"`
	CashierName         string  `db:"cashier_name"`
	ReceiptTitle        string  `db:"receipt_title"`
	ReceiptSubtitle     string  `db:"receipt_subtitle"`
	ReceiptFooter       string  `db:"receipt_footer"`
	ReceiptWhatsAppText string  `db:"receipt_whatsapp_text"`
	ReceiptTemplate     string  `db:"receipt_template"`
	ReceiptShowAddons   bool    `db:"receipt_show_addons"`
	PaymentMethodLabel  string  `db:"payment_method_label"`
	CustomerName        string  `db:"customer_name"`
	CustomerPhone       string  `db:"customer_phone"`
	ResourceName        string  `db:"resource_name"`
	TotalResource       float64 `db:"total_resource"`
	TotalFnb            float64 `db:"total_fnb"`
	Options             []BookingOptionDetail
	Orders              []OrderItem
}

type BookingOptionDetail struct {
	ID             uuid.UUID `json:"id"`
	ItemName       string    `db:"item_name" json:"item_name"`
	ItemType       string    `db:"item_type" json:"item_type"`
	Quantity       int       `db:"quantity" json:"quantity"`
	UnitPrice      float64   `db:"unit_price" json:"unit_price"`
	PriceAtBooking float64   `db:"price_at_booking" json:"price_at_booking"`
	// Ditambah setelah sesi selesai (bisa dihapus selama belum lunas).
	PostSession bool `db:"post_session" json:"post_session"`
	// Unit paket AWAL (tak bisa dikurangi; ganti lewat "Ganti paket").
	BaseQuantity   int        `db:"base_quantity" json:"base_quantity"`
	ResourceItemID *uuid.UUID `db:"resource_item_id" json:"resource_item_id,omitempty"`
}

type ResourceItemSimple struct {
	ID       uuid.UUID `json:"id" db:"id"`
	Name     string    `json:"name" db:"name"`
	Price    float64   `json:"price" db:"price"`
	ItemType string    `db:"item_type"`
}

type ResourceExtendOption struct {
	ID           uuid.UUID        `json:"id" db:"id"`
	Name         string           `json:"name" db:"name"`
	Price        float64          `json:"price" db:"price"`
	UnitDuration int              `json:"unit_duration" db:"unit_duration"`
	PriceUnit    string           `json:"price_unit" db:"price_unit"`
	Metadata     *json.RawMessage `json:"-" db:"metadata"`
	// Aturan paket (dari metadata) utk UI: jam & hari yang diizinkan.
	TimeFrom string `json:"time_from,omitempty" db:"-"`
	TimeTo   string `json:"time_to,omitempty" db:"-"`
	Days     []int  `json:"days,omitempty" db:"-"`
}

type AddOrderReq struct {
	FnbItemID uuid.UUID `json:"fnb_item_id" binding:"required"`
	Quantity  int       `json:"quantity" binding:"required,min=1"`
	// Pilihan opsi menu; harga & snapshot dihitung server (grup wajib → default).
	ChoiceIDs []string `json:"choice_ids"`
}

type BookingAnalyticsSummary struct {
	Revenue         float64                         `json:"revenue"`
	AddonRevenue    float64                         `json:"addon_revenue"`
	BookingsCount   int                             `json:"bookings_count"`
	AverageTicket   float64                         `json:"average_ticket"`
	DailySeries     []BookingAnalyticsDailyPoint    `json:"daily_series"`
	ResourceLeaders []BookingAnalyticsResourceStat  `json:"resource_leaders"`
	RecentBookings  []BookingAnalyticsRecentBooking `json:"recent_bookings"`
	AddonBookings   []BookingAnalyticsRecentBooking `json:"addon_bookings"`
}

type BookingAnalyticsDailyPoint struct {
	Date          string  `db:"date" json:"date"`
	Label         string  `db:"label" json:"label"`
	Revenue       float64 `db:"revenue" json:"revenue"`
	BookingsCount int     `db:"bookings_count" json:"bookings_count"`
}

type BookingAnalyticsResourceStat struct {
	ID            uuid.UUID  `db:"id" json:"id"`
	Name          string     `db:"name" json:"name"`
	BookingsCount int        `db:"bookings_count" json:"bookings_count"`
	Revenue       float64    `db:"revenue" json:"revenue"`
	LastBookingAt *time.Time `db:"last_booking_at" json:"last_booking_at,omitempty"`
}

type BookingAnalyticsRecentBooking struct {
	ID            uuid.UUID  `db:"id" json:"id"`
	CustomerName  string     `db:"customer_name" json:"customer_name"`
	ResourceName  string     `db:"resource_name" json:"resource_name"`
	StartTime     *time.Time `db:"start_time" json:"start_time,omitempty"`
	CreatedAt     time.Time  `db:"created_at" json:"created_at"`
	PaymentStatus string     `db:"payment_status" json:"payment_status"`
	GrandTotal    float64    `db:"grand_total" json:"grand_total"`
	TotalFnb      float64    `db:"total_fnb" json:"total_fnb"`
}

// ── Analitik lanjutan (fitur Pro: advanced_analytics) ───────────────────────
// Metrik tambahan di atas ringkasan dasar: jam sibuk, hari sibuk, retensi.
type BookingAnalyticsAdvanced struct {
	PeakHours []BookingAnalyticsBucket  `json:"peak_hours"`
	PeakDays  []BookingAnalyticsBucket  `json:"peak_days"`
	Retention BookingAnalyticsRetention `json:"retention"`
	// Fase 1 analitik lanjutan (booking + kasir). Lihat analytics_insights.go.
	Heatmap     []AnalyticsHeatCell       `json:"heatmap"`
	Utilization []AnalyticsUtilization    `json:"utilization"`
	MenuMix     []AnalyticsMenuItem       `json:"menu_mix"`
	AtRisk      []AnalyticsAtRiskCustomer `json:"at_risk"`
	Insights    []string                  `json:"insights"`
}

type BookingAnalyticsBucket struct {
	Key           string  `db:"key" json:"key"`
	Label         string  `db:"label" json:"label"`
	BookingsCount int     `db:"bookings_count" json:"bookings_count"`
	Revenue       float64 `db:"revenue" json:"revenue"`
}

type BookingAnalyticsRetention struct {
	TotalCustomers     int     `db:"total_customers" json:"total_customers"`
	ReturningCustomers int     `db:"returning_customers" json:"returning_customers"`
	NewCustomers       int     `json:"new_customers"`
	RepeatRate         float64 `json:"repeat_rate"` // 0..1
}

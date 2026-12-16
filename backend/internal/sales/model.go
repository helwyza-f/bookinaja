package sales

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"

	"github.com/helwiza/backend/internal/pricing"
)

type Order struct {
	ID           uuid.UUID  `db:"id" json:"id"`
	TenantID     uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	CustomerID   *uuid.UUID `db:"customer_id" json:"customer_id,omitempty"`
	ResourceID   *uuid.UUID `db:"resource_id" json:"resource_id,omitempty"`
	OrderKind    string     `db:"order_kind" json:"order_kind"`
	Channel      string     `db:"channel" json:"channel"`
	TableID      *uuid.UUID `db:"table_id" json:"table_id,omitempty"`
	TableLabel   string     `db:"table_label" json:"table_label"`
	AccessToken  uuid.UUID  `db:"access_token" json:"access_token,omitempty"`
	ResourceName string     `db:"resource_name" json:"resource_name,omitempty"`
	// CustomerName/CustomerPhone hanya terisi di GetByID (detail) via LEFT JOIN
	// customers - agar kasir tahu siapa & kontak pemesan. List lain biarkan kosong.
	CustomerName  string `db:"customer_name" json:"customer_name,omitempty"`
	CustomerPhone string `db:"customer_phone" json:"customer_phone,omitempty"`
	OrderNumber   string `db:"order_number" json:"order_number"`
	Status        string `db:"status" json:"status"`
	// FulfillmentStatus = progres penyiapan self-order (placed/preparing/ready),
	// terpisah dari status bayar. Wajib ada field ini karena kolom baru di
	// sales_orders ikut di setiap SELECT so.* (sqlx safe-mode).
	FulfillmentStatus string  `db:"fulfillment_status" json:"fulfillment_status"`
	Subtotal          float64 `db:"subtotal" json:"subtotal"`
	DiscountAmount    float64 `db:"discount_amount" json:"discount_amount"`
	GrandTotal        float64 `db:"grand_total" json:"grand_total"`
	// Promo POS (kolom baru migrasi 000129; wajib dipetakan krn SELECT so.*).
	// PromoID/PromoCode = kode promo terpakai di order kasir; LoyaltyAppliedAt =
	// penanda accrual CRM idempoten (lihat sales.LoyaltyHook).
	PromoID   *uuid.UUID `db:"promo_id" json:"promo_id,omitempty"`
	PromoCode *string    `db:"promo_code" json:"promo_code,omitempty"`
	// PromoName = nama promo utk tampilan (diisi service, bukan kolom).
	PromoName        *string    `db:"-" json:"promo_name,omitempty"`
	LoyaltyAppliedAt *time.Time `db:"loyalty_applied_at" json:"-"`
	// Reward membership (kolom baru migrasi 000131; wajib dipetakan krn SELECT so.*).
	// MembershipID terisi bila order memakai reward (diskon di DiscountAmount, XOR
	// promo); RewardRedeemedAt = penanda credit sudah ditebus saat lunas.
	MembershipID     *uuid.UUID `db:"membership_id" json:"membership_id,omitempty"`
	RewardRedeemedAt *time.Time `db:"reward_redeemed_at" json:"reward_redeemed_at,omitempty"`
	// Tukar poin loyalti di kasir (kolom baru migrasi 000144; wajib dipetakan krn
	// SELECT so.*). LoyaltyPointsUsed = poin dipotong (diskon di DiscountAmount, XOR
	// promo/reward); LoyaltyPointsRedeemedAt = penanda ledger negatif sudah ditulis
	// saat lunas.
	LoyaltyPointsUsed       int        `db:"loyalty_points_used" json:"loyalty_points_used"`
	LoyaltyPointsRedeemedAt *time.Time `db:"loyalty_points_redeemed_at" json:"loyalty_points_redeemed_at,omitempty"`
	// Snapshot aturan harga fleksibel (kolom baru; wajib dipetakan karena setiap
	// SELECT so.*). BaseSubtotal = jumlah baris sebelum aturan; PricingRuleDiscount
	// = delta aturan (negatif = turun); PricingRuleSnapshot = jejak ([{name,delta}]).
	BaseSubtotal              float64       `db:"base_subtotal" json:"base_subtotal"`
	PricingRuleDiscount       float64       `db:"pricing_rule_discount" json:"pricing_rule_discount"`
	PricingRuleSnapshot       pricing.JSONB `db:"pricing_rule_snapshot" json:"pricing_rule_snapshot,omitempty"`
	PricingRuleConfigSnapshot pricing.JSONB `db:"pricing_rule_config_snapshot" json:"-"`
	PricingRuleTimezone       *string       `db:"pricing_rule_timezone" json:"-"`
	PaidAmount                float64       `db:"paid_amount" json:"paid_amount"`
	// Total dikembalikan ke pelanggan (migrasi 000201; wajib dipetakan krn SELECT so.*).
	RefundedAmount float64 `db:"refunded_amount" json:"refunded_amount"`
	BalanceDue     float64 `db:"balance_due" json:"balance_due"`
	PaymentStatus  string  `db:"payment_status" json:"payment_status"`
	PaymentMethod  string  `db:"payment_method" json:"payment_method"`
	// Nama tampil metode bayar (display_name tenant), diisi query detail via
	// LEFT JOIN tenant_payment_methods - agar klien tak menampilkan kode mentah
	// mis. "custom_xxxx". Fallback ke kode bila metode sudah dihapus.
	PaymentMethodLabel string     `db:"payment_method_label" json:"payment_method_label"`
	Notes              string     `db:"notes" json:"notes"`
	CreatedByUserID    *uuid.UUID `db:"created_by_user_id" json:"created_by_user_id,omitempty"`
	// Nama staf pembuat (detail admin saja; kosong di query lain).
	CreatedByName string     `db:"created_by_name" json:"created_by_name,omitempty"`
	CompletedAt   *time.Time `db:"completed_at" json:"completed_at,omitempty"`
	CreatedAt     time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt     time.Time  `db:"updated_at" json:"updated_at"`
	// Soft-delete (kolom baru; wajib dipetakan karena SELECT so.*). null = aktif.
	DeletedAt       *time.Time            `db:"deleted_at" json:"deleted_at,omitempty"`
	DeletedBy       *string               `db:"deleted_by" json:"deleted_by,omitempty"`
	DeletedReason   *string               `db:"deleted_reason" json:"deleted_reason,omitempty"`
	PaymentMethods  []OrderPaymentMethod  `db:"-" json:"payment_methods"`
	PaymentAttempts []OrderPaymentAttempt `db:"-" json:"payment_attempts"`
	Items           []OrderItem           `db:"-" json:"items"`
	Events          []OrderEvent          `db:"-" json:"events"`
	// SelfOrderPaymentTiming = konfig alur bayar self-order tenant
	// ('pay_first' | 'pay_later'). Diisi hanya pada detail customer agar app
	// tahu kapan mengarahkan pembayaran. Bukan kolom sales_orders.
	SelfOrderPaymentTiming string `db:"-" json:"self_order_payment_timing,omitempty"`
	// TenantSlug = slug tenant, diisi pada detail (customer/staff) agar app bisa
	// "Pesan lagi" balik ke tenant landing. Bukan kolom sales_orders.
	TenantSlug string `db:"-" json:"tenant_slug,omitempty"`
}

// OrderEvent adalah satu entri timeline riwayat sebuah sales order.
type OrderEvent struct {
	ID           uuid.UUID `db:"id" json:"id"`
	SalesOrderID uuid.UUID `db:"sales_order_id" json:"sales_order_id"`
	TenantID     uuid.UUID `db:"tenant_id" json:"tenant_id"`
	EventType    string    `db:"event_type" json:"event_type"`
	Description  string    `db:"description" json:"description"`
	Amount       int64     `db:"amount" json:"amount"`
	MethodCode   string    `db:"method_code" json:"method_code"`
	// Pelaku: admin (staf) | customer | system, plus nama tampil.
	ActorType   string     `db:"actor_type" json:"actor_type"`
	ActorUserID *uuid.UUID `db:"actor_user_id" json:"actor_user_id,omitempty"`
	ActorName   string     `db:"actor_name" json:"actor_name"`
	CreatedAt   time.Time  `db:"created_at" json:"created_at"`
}

type OrderItem struct {
	ID             uuid.UUID        `db:"id" json:"id"`
	SalesOrderID   uuid.UUID        `db:"sales_order_id" json:"sales_order_id"`
	ResourceItemID *uuid.UUID       `db:"resource_item_id" json:"resource_item_id,omitempty"`
	FnbItemID      *uuid.UUID       `db:"fnb_item_id" json:"fnb_item_id,omitempty"`
	ItemName       string           `db:"item_name" json:"item_name"`
	ItemType       string           `db:"item_type" json:"item_type"`
	Quantity       int              `db:"quantity" json:"quantity"`
	UnitPrice      float64          `db:"unit_price" json:"unit_price"`
	Subtotal       float64          `db:"subtotal" json:"subtotal"`
	Metadata       *json.RawMessage `db:"metadata" json:"metadata,omitempty"`
	CreatedAt      time.Time        `db:"created_at" json:"created_at"`
	UpdatedAt      time.Time        `db:"updated_at" json:"updated_at"`
}

type AddItemInput struct {
	ResourceItemID string  `json:"resource_item_id"`
	FnbItemID      string  `json:"fnb_item_id"`
	ItemName       string  `json:"item_name"`
	ItemType       string  `json:"item_type"`
	Quantity       int     `json:"quantity"`
	UnitPrice      float64 `json:"unit_price"`
	// Pilihan opsi menu (grup opsi bersama). Harga & snapshot dihitung server.
	ChoiceIDs []string `json:"choice_ids"`
	// Internal: metadata baris yg sudah di-resolve (mis. snapshot opsi) - bukan input klien.
	Metadata *json.RawMessage `json:"-"`
}

type UpdateItemInput = AddItemInput

// MenuOrderItemInput adalah baris keranjang kasir Menu (F&B standalone).
type MenuOrderItemInput struct {
	FnbItemID string   `json:"fnb_item_id"`
	Quantity  int      `json:"quantity"`
	ChoiceIDs []string `json:"choice_ids"`
}

// CreateMenuOrderInput membuat sales order jenis "menu" tanpa resource.
// Pelanggan opsional: pakai CustomerID (existing) ATAU CustomerName+CustomerPhone
// (find-or-create by phone, sama seperti flow booking). Kosong = walk-in anonim.
type CreateMenuOrderInput struct {
	CustomerID    string `json:"customer_id"`
	CustomerName  string `json:"customer_name"`
	CustomerPhone string `json:"customer_phone"`
	// TableID opsional: mengikat order kasir ke meja tenant (label di-snapshot).
	// Kosong = tanpa meja (perilaku lama). Meja hanya relasi/label; channel tetap
	// "kasir" (order walk-in staff, bukan self-order dine-in customer).
	TableID string               `json:"table_id"`
	Notes   string               `json:"notes"`
	Items   []MenuOrderItemInput `json:"items"`
	// PromoCode opsional: promo yg sudah dicek di keranjang (pricing-preview)
	// dipasang begitu order dibuat.
	PromoCode string `json:"promo_code"`
	// UseReward / Points: reward membership / tukar poin yg sudah dicek di
	// keranjang, dipasang begitu order dibuat (XOR dgn promo).
	UseReward bool  `json:"use_reward"`
	Points    int64 `json:"points"`
}

// CreateDineInOrderInput membuat sales order self-order dine-in dari customer:
// item F&B, terikat ke meja (channel=dinein). tenant_id & table_id di-resolve
// dari QR; customer diambil dari sesi login.
type CreateDineInOrderInput struct {
	TableToken string               `json:"table_token"`
	TenantID   string               `json:"tenant_id"`
	TableID    string               `json:"table_id"`
	Notes      string               `json:"notes"`
	Items      []MenuOrderItemInput `json:"items"`
}

// CreateGuestDineInOrderInput: self-order dine-in TANPA login. Customer disiapkan
// dari nama+nomor WA (provisioned). Dipakai publik saat scan QR meja.
type CreateGuestDineInOrderInput struct {
	TableToken string               `json:"table_token"`
	TenantID   string               `json:"tenant_id"`
	TableID    string               `json:"table_id"`
	Name       string               `json:"name"`
	Phone      string               `json:"phone"`
	Notes      string               `json:"notes"`
	Items      []MenuOrderItemInput `json:"items"`
}

type CheckoutInput struct {
	PaymentMethod string `json:"payment_method"`
	Notes         string `json:"notes"`
}

type CashSettleInput struct {
	PaymentMethod string `json:"payment_method"`
	Notes         string `json:"notes"`
	// KeepOpen: catat pembayaran (prabayar/di depan) tapi biarkan bon tetap
	// terbuka agar item masih bisa ditambah. Hanya berlaku untuk menu/direct_sale;
	// tanpa ini walk-in F&B langsung tertutup (perilaku default).
	KeepOpen bool `json:"keep_open"`
}

type PaymentCheckoutInput struct {
	guestOrder bool
	Method     string `json:"method"`
	// CloseOnPaid (kasir): saat QR lunas, server langsung menutup bon - tetap
	// beres walau HP kasir tertutup/mati sebelum layar QR tahu lunas.
	CloseOnPaid bool `json:"close_on_paid"`
}

type ManualPaymentInput struct {
	Method   string `json:"method"`
	Note     string `json:"note"`
	ProofURL string `json:"proof_url"`
	// AutoVerify: pembayaran dicatat langsung oleh staff di kasir (bukan
	// diajukan customer), jadi settle seketika tanpa menunggu verifikasi.
	AutoVerify bool `json:"auto_verify"`
	// KeepOpen: sama seperti CashSettleInput - settle tapi bon tetap terbuka
	// (prabayar). Hanya diperhatikan pada jalur AutoVerify menu/direct_sale.
	KeepOpen bool `json:"keep_open"`
}

type PaymentVerificationInput struct {
	Notes string `json:"notes"`
}

type OrderPaymentMethod struct {
	Code             string `json:"code" db:"code"`
	DisplayName      string `json:"display_name" db:"display_name"`
	Category         string `json:"category" db:"category"`
	VerificationType string `json:"verification_type" db:"verification_type"`
	Channel          string `json:"channel" db:"channel"` // 'online' | 'offline' - klien saring offline dari panel bayar online
	Provider         string `json:"provider" db:"provider"`
	Instructions     string `json:"instructions" db:"instructions"`
	IsActive         bool   `json:"is_active" db:"is_active"`
	SortOrder        int    `json:"sort_order" db:"sort_order"`
	Metadata         JSONB  `json:"metadata" db:"metadata"`
}

type OrderPaymentAttempt struct {
	ID                uuid.UUID  `json:"id" db:"id"`
	MethodCode        string     `json:"method_code" db:"method_code"`
	MethodLabel       string     `json:"method_label" db:"method_label"`
	VerificationType  string     `json:"verification_type" db:"verification_type"`
	VerificationOwner string     `json:"verification_owner" db:"verification_owner"`
	SettlementStatus  string     `json:"settlement_status" db:"settlement_status"`
	PaymentScope      string     `json:"payment_scope" db:"payment_scope"`
	Amount            int64      `json:"amount" db:"amount"`
	Status            string     `json:"status" db:"status"`
	ReferenceCode     string     `json:"reference_code" db:"reference_code"`
	PayerNote         string     `json:"payer_note" db:"payer_note"`
	AdminNote         string     `json:"admin_note" db:"admin_note"`
	ProofURL          string     `json:"proof_url" db:"proof_url"`
	CreatedAt         time.Time  `json:"created_at" db:"created_at"`
	SubmittedAt       *time.Time `json:"submitted_at" db:"submitted_at"`
	VerifiedAt        *time.Time `json:"verified_at" db:"verified_at"`
	RejectedAt        *time.Time `json:"rejected_at" db:"rejected_at"`
	// Laporan pelanggan "sudah bayar QRIS tapi belum terdeteksi" (lapor ke kasir).
	ReportedAt     *time.Time `json:"reported_at,omitempty" db:"reported_at"`
	ReportProofURL string     `json:"report_proof_url,omitempty" db:"report_proof_url"`
	ReportNote     string     `json:"report_note,omitempty" db:"report_note"`
	// Nominal persis yg dibayar (termasuk kode verifikasi QRIS) - dicari di mutasi.
	PayAmount int64 `json:"pay_amount" db:"pay_amount"`
}

type paymentAttemptRecord struct {
	ID                   uuid.UUID  `db:"id"`
	SalesOrderID         uuid.UUID  `db:"sales_order_id"`
	TenantID             uuid.UUID  `db:"tenant_id"`
	CustomerID           *uuid.UUID `db:"customer_id"`
	MethodCode           string     `db:"method_code"`
	MethodLabel          string     `db:"method_label"`
	Category             string     `db:"category"`
	VerificationType     string     `db:"verification_type"`
	VerificationOwner    string     `db:"verification_owner"`
	SettlementStatus     string     `db:"settlement_status"`
	PlatformVerifiedBy   string     `db:"platform_verified_by"`
	PlatformVerifiedAt   *time.Time `db:"platform_verified_at"`
	PaymentScope         string     `db:"payment_scope"`
	Amount               int64      `db:"amount"`
	Status               string     `db:"status"`
	ReferenceCode        string     `db:"reference_code"`
	GatewayOrderID       string     `db:"gateway_order_id"`
	GatewayTransactionID string     `db:"gateway_transaction_id"`
	PayerNote            string     `db:"payer_note"`
	AdminNote            string     `db:"admin_note"`
	ProofURL             string     `db:"proof_url"`
	Metadata             JSONB      `db:"metadata"`
	SubmittedAt          *time.Time `db:"submitted_at"`
	VerifiedAt           *time.Time `db:"verified_at"`
	RejectedAt           *time.Time `db:"rejected_at"`
	ExpiresAt            *time.Time `db:"expires_at"`
	CreatedAt            time.Time  `db:"created_at"`
	UpdatedAt            time.Time  `db:"updated_at"`
}

type PaymentCheckoutRes struct {
	OrderID      string  `json:"order_id"`
	SnapToken    string  `json:"snap_token"`
	RedirectURL  string  `json:"redirect_url"`
	Amount       float64 `json:"amount"`
	Currency     string  `json:"currency"`
	SalesOrderID string  `json:"sales_order_id"`
	DisplayLabel string  `json:"display_label"`
	MethodCode   string  `json:"method_code"`
	MethodLabel  string  `json:"method_label"`
	Status       string  `json:"status"`
	Instructions string  `json:"instructions,omitempty"`
	Reference    string  `json:"reference,omitempty"`
	ProofUpload  bool    `json:"proof_upload"`
	// QRIS dinamis (Bookinaja Pay): dirender klien, lunas otomatis via webhook.
	QRString   string `json:"qr_string,omitempty"`
	QRURL      string `json:"qr_url,omitempty"`
	ExpiryTime string `json:"expiry_time,omitempty"`
	PayAmount  int64  `json:"pay_amount,omitempty"` // QRIS: tagihan + kode unik
	UniqueCode int64  `json:"unique_code,omitempty"`
}

type POSActionFeedItem struct {
	Kind          string     `db:"kind" json:"kind"`
	ID            uuid.UUID  `db:"id" json:"id"`
	TenantID      uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	OrderNumber   string     `db:"order_number" json:"order_number"`
	ResourceID    *uuid.UUID `db:"resource_id" json:"resource_id,omitempty"`
	ResourceName  string     `db:"resource_name" json:"resource_name"`
	CustomerID    *uuid.UUID `db:"customer_id" json:"customer_id,omitempty"`
	CustomerName  string     `db:"customer_name" json:"customer_name,omitempty"`
	CustomerPhone string     `db:"customer_phone" json:"customer_phone,omitempty"`
	Status        string     `db:"status" json:"status"`
	PaymentStatus string     `db:"payment_status" json:"payment_status"`
	Channel       string     `db:"channel" json:"channel"`
	TableLabel    string     `db:"table_label" json:"table_label"`
	ActionLabel   string     `db:"action_label" json:"action_label"`
	Priority      int        `db:"priority" json:"priority"`
	ScheduledAt   *time.Time `db:"scheduled_at" json:"scheduled_at,omitempty"`
	EndTime       *time.Time `db:"end_time" json:"end_time,omitempty"`
	CreatedAt     time.Time  `db:"created_at" json:"created_at"`
	CompletedAt   *time.Time `db:"completed_at" json:"completed_at,omitempty"`
	Total         float64    `db:"total" json:"total"`
	BalanceDue    float64    `db:"balance_due" json:"balance_due"`
	OperatingMode string     `db:"operating_mode" json:"operating_mode"`
	// FulfillmentStatus = progres penyiapan self-order (placed/preparing/ready);
	// kosong untuk booking & order non-self-order.
	FulfillmentStatus string `db:"fulfillment_status" json:"fulfillment_status"`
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

package billing

import (
	"time"

	"github.com/google/uuid"
)

type CheckoutReq struct {
	Plan     string `json:"plan" binding:"required"`     // starter | pro
	Interval string `json:"interval" binding:"required"` // monthly | annual
	// Method: "qris" = Core API QRIS (web & app baru). Kosong = Snap hosted
	// (app mobile lama di Play Store hanya mengerti redirect_url).
	Method string `json:"method"`
}

type BookingCheckoutReq struct {
	BookingID string `json:"booking_id" binding:"required"`
	Mode      string `json:"mode"`
	Method    string `json:"method"`
}

type CheckoutRes struct {
	OrderID     string `json:"order_id"`
	SnapToken   string `json:"snap_token"`
	RedirectURL string `json:"redirect_url"`
	// QRIS (Core API): string QR mentah untuk dirender klien + URL gambar QR
	// Midtrans + waktu kedaluwarsa. Dipakai menggantikan Snap untuk langganan.
	QRString     string `json:"qr_string,omitempty"`
	QRURL        string `json:"qr_url,omitempty"`
	ExpiryTime   string `json:"expiry_time,omitempty"`
	Amount       int64  `json:"amount"`
	Currency     string `json:"currency"`
	Plan         string `json:"plan"`
	Interval     string `json:"interval"`
	DisplayLabel string `json:"display_label"`
	// Prorata upgrade Starter→Pro: harga penuh Pro, potongan sisa Starter.
	BaseAmount      int64 `json:"base_amount,omitempty"`
	ProrationCredit int64 `json:"proration_credit,omitempty"`
	CreditDays      int   `json:"credit_days,omitempty"`
}

type BookingCheckoutRes struct {
	OrderID      string  `json:"order_id"`
	SnapToken    string  `json:"snap_token"`
	RedirectURL  string  `json:"redirect_url"`
	Amount       float64 `json:"amount"`
	Currency     string  `json:"currency"`
	BookingID    string  `json:"booking_id"`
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
	// Nominal QRIS yg dibayar pelanggan (tagihan + kode unik verifikasi).
	PayAmount  int64 `json:"pay_amount,omitempty"`
	UniqueCode int64 `json:"unique_code,omitempty"`
}

type PaymentMethodOption struct {
	Code             string `db:"code" json:"code"`
	DisplayName      string `db:"display_name" json:"display_name"`
	Category         string `db:"category" json:"category"`
	VerificationType string `db:"verification_type" json:"verification_type"`
	Channel          string `db:"channel" json:"channel"` // 'online' | 'offline'
	Provider         string `db:"provider" json:"provider"`
	Instructions     string `db:"instructions" json:"instructions"`
	IsActive         bool   `db:"is_active" json:"is_active"`
	SortOrder        int    `db:"sort_order" json:"sort_order"`
	Metadata         []byte `db:"metadata" json:"metadata"`
}

type BookingPaymentAttempt struct {
	ID                   uuid.UUID  `db:"id" json:"id"`
	BookingID            uuid.UUID  `db:"booking_id" json:"booking_id"`
	TenantID             uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	CustomerID           *uuid.UUID `db:"customer_id" json:"customer_id,omitempty"`
	MethodCode           string     `db:"method_code" json:"method_code"`
	MethodLabel          string     `db:"method_label" json:"method_label"`
	Category             string     `db:"category" json:"category"`
	VerificationType     string     `db:"verification_type" json:"verification_type"`
	VerificationOwner    string     `db:"verification_owner" json:"verification_owner"`
	SettlementStatus     string     `db:"settlement_status" json:"settlement_status"`
	PlatformVerifiedBy   string     `db:"platform_verified_by" json:"platform_verified_by,omitempty"`
	PlatformVerifiedAt   *time.Time `db:"platform_verified_at" json:"platform_verified_at,omitempty"`
	PaymentScope         string     `db:"payment_scope" json:"payment_scope"`
	Amount               int64      `db:"amount" json:"amount"`
	Status               string     `db:"status" json:"status"`
	ReferenceCode        string     `db:"reference_code" json:"reference_code"`
	GatewayOrderID       string     `db:"gateway_order_id" json:"gateway_order_id"`
	GatewayTransactionID string     `db:"gateway_transaction_id" json:"gateway_transaction_id"`
	PayerNote            string     `db:"payer_note" json:"payer_note"`
	AdminNote            string     `db:"admin_note" json:"admin_note"`
	ProofURL             string     `db:"proof_url" json:"proof_url"`
	Metadata             []byte     `db:"metadata" json:"metadata"`
	SubmittedAt          *time.Time `db:"submitted_at" json:"submitted_at"`
	VerifiedAt           *time.Time `db:"verified_at" json:"verified_at"`
	RejectedAt           *time.Time `db:"rejected_at" json:"rejected_at"`
	ExpiresAt            *time.Time `db:"expires_at" json:"expires_at"`
	CreatedAt            time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt            time.Time  `db:"updated_at" json:"updated_at"`
}

type BookingPaymentManualSubmitReq struct {
	// Opsional di body: handler mengisi dari path param (:id) bila kosong.
	// Jangan `required` - customer web hanya mengirim {method,note,proof_url,scope}.
	BookingID string `json:"booking_id"`
	Scope     string `json:"scope"`
	Method    string `json:"method" binding:"required"`
	Note      string `json:"note"`
	ProofURL  string `json:"proof_url"`
	// Amount: override nominal DP (khusus admin, scope deposit). 0 = DP booking.
	Amount float64 `json:"amount"`
}

type BookingPaymentVerificationReq struct {
	Notes string `json:"notes"`
}

type SubscriptionInfo struct {
	TenantID           uuid.UUID  `json:"tenant_id"`
	Plan               string     `json:"plan"`
	Status             string     `json:"status"`
	CurrentPeriodStart *time.Time `json:"current_period_start"`
	CurrentPeriodEnd   *time.Time `json:"current_period_end"`
	// LifetimeDeal: tampil Lifetime; CurrentPeriodEnd terisi = batas pelunasan.
	LifetimeDeal bool     `json:"lifetime_deal"`
	PlanFeatures []string `json:"plan_features,omitempty"`
}

type BillingOrder struct {
	ID                    uuid.UUID  `db:"id"`
	TenantID              uuid.UUID  `db:"tenant_id"`
	OrderID               string     `db:"order_id"`
	Plan                  string     `db:"plan"`
	BillingInterval       string     `db:"billing_interval"`
	Amount                int64      `db:"amount"`
	Currency              string     `db:"currency"`
	Status                string     `db:"status"`
	MidtransTransactionID *string    `db:"midtrans_transaction_id"`
	MidtransPaymentType   *string    `db:"midtrans_payment_type"`
	MidtransRaw           []byte     `db:"midtrans_raw"`
	PaymentMethod         string     `db:"payment_method"`
	ProofURL              string     `db:"proof_url"`
	PayerNote             string     `db:"payer_note"`
	ReviewedBy            string     `db:"reviewed_by"`
	ReviewNote            string     `db:"review_note"`
	ReviewedAt            *time.Time `db:"reviewed_at"`
	CreatedAt             time.Time  `db:"created_at"`
	UpdatedAt             time.Time  `db:"updated_at"`
}

type BookingPaymentSnapshot struct {
	ID            uuid.UUID `db:"id"`
	TenantID      uuid.UUID `db:"tenant_id"`
	GrandTotal    float64   `db:"grand_total"`
	DepositAmount float64   `db:"deposit_amount"`
	PaidAmount    float64   `db:"paid_amount"`
	BalanceDue    float64   `db:"balance_due"`
	PaymentStatus string    `db:"payment_status"`
	Status        string    `db:"status"`
}

type BookingNotificationContext struct {
	BookingID     uuid.UUID `db:"booking_id"`
	TenantID      uuid.UUID `db:"tenant_id"`
	CustomerID    uuid.UUID `db:"customer_id"`
	AccessToken   uuid.UUID `db:"access_token"`
	CustomerName  string    `db:"customer_name"`
	CustomerPhone string    `db:"customer_phone"`
	TenantSlug    string    `db:"tenant_slug"`
	ResourceName  string    `db:"resource_name"`
	GrandTotal    float64   `db:"grand_total"`
	DepositAmount float64   `db:"deposit_amount"`
	PaidAmount    float64   `db:"paid_amount"`
	BalanceDue    float64   `db:"balance_due"`
	PaymentStatus string    `db:"payment_status"`
	Status        string    `db:"status"`
}

type TenantLedgerEntry struct {
	ID                    uuid.UUID  `db:"id" json:"id"`
	TenantID              uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	SourceType            string     `db:"source_type" json:"source_type"`
	SourceID              *uuid.UUID `db:"source_id" json:"source_id"`
	SourceRef             string     `db:"source_ref" json:"source_ref"`
	MidtransOrderID       string     `db:"midtrans_order_id" json:"midtrans_order_id"`
	MidtransTransactionID string     `db:"midtrans_transaction_id" json:"midtrans_transaction_id"`
	TransactionStatus     string     `db:"transaction_status" json:"transaction_status"`
	PaymentType           string     `db:"payment_type" json:"payment_type"`
	Direction             string     `db:"direction" json:"direction"`
	GrossAmount           int64      `db:"gross_amount" json:"gross_amount"`
	PlatformFee           int64      `db:"platform_fee" json:"platform_fee"`
	NetAmount             int64      `db:"net_amount" json:"net_amount"`
	BalanceAfter          int64      `db:"balance_after" json:"balance_after"`
	Status                string     `db:"status" json:"status"`
	DedupeKey             string     `db:"dedupe_key" json:"dedupe_key"`
	RawPayload            []byte     `db:"raw_payload" json:"raw_payload"`
	CreatedAt             time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt             time.Time  `db:"updated_at" json:"updated_at"`
}

type MidtransNotificationLog struct {
	ID                uuid.UUID  `db:"id" json:"id"`
	TenantID          *uuid.UUID `db:"tenant_id" json:"tenant_id"`
	BookingID         *uuid.UUID `db:"booking_id" json:"booking_id"`
	OrderID           string     `db:"order_id" json:"order_id"`
	TransactionID     string     `db:"transaction_id" json:"transaction_id"`
	TransactionStatus string     `db:"transaction_status" json:"transaction_status"`
	FraudStatus       string     `db:"fraud_status" json:"fraud_status"`
	PaymentType       string     `db:"payment_type" json:"payment_type"`
	GrossAmount       int64      `db:"gross_amount" json:"gross_amount"`
	SignatureValid    bool       `db:"signature_valid" json:"signature_valid"`
	ProcessingStatus  string     `db:"processing_status" json:"processing_status"`
	ErrorMessage      string     `db:"error_message" json:"error_message"`
	RawPayload        []byte     `db:"raw_payload" json:"raw_payload"`
	ReceivedAt        time.Time  `db:"received_at" json:"received_at"`
	ProcessedAt       *time.Time `db:"processed_at" json:"processed_at"`
}

type TenantLedgerSummary struct {
	Balance       int64 `db:"balance" json:"balance"`
	SettledCredit int64 `db:"settled_credit" json:"settled_credit"`
	SettledDebit  int64 `db:"settled_debit" json:"settled_debit"`
	PendingCredit int64 `db:"pending_credit" json:"pending_credit"`
	PendingDebit  int64 `db:"pending_debit" json:"pending_debit"`
	Entries       int64 `db:"entries" json:"entries"`
}

type TenantLedgerReportRes struct {
	Items   []TenantLedgerEntry `json:"items"`
	Total   int                 `json:"total"`
	Summary TenantLedgerSummary `json:"summary"`
}

type TenantMidtransNotificationReportRes struct {
	Items []MidtransNotificationLog `json:"items"`
	Total int                       `json:"total"`
}

type TenantReportRowsRes struct {
	Items   []map[string]any `json:"items"`
	Total   int              `json:"total"`
	Summary map[string]any   `json:"summary,omitempty"`
}

type ReportQuery struct {
	Page     int
	PageSize int
	From     string
	To       string
	Status   string
	Method   string
	Source   string
	Search   string
	// PrevFrom/PrevTo (opsional) - bila diisi, summary revenue menyertakan
	// prev_summary (ringkasan periode sebelumnya) untuk Δ% tanpa request kedua.
	PrevFrom string
	PrevTo   string
	// Bucket granularitas timeseries (day; default day).
	Bucket string
	// Filter drill-down (opsional) untuk daftar transaksi: kanal (booking/kasir/
	// dinein/takeaway), kasir (nama user), jam (0-23), resource (nama).
	Channel  string
	Kasir    string
	Hour     string
	Resource string
	Category string // filter kategori biaya (drill Laba/Rugi & Biaya)
	// Discount (opsional) memfilter daftar transaksi: "promo" = hanya yang pakai
	// promo; "any" = ada potongan apa pun (promo/reward/poin/lainnya).
	Discount string
	// Promo (opsional) = kode promo; hanya transaksi yang memakai kode itu.
	// Legacy/rapuh thd rename - utamakan PromoID.
	Promo string
	// PromoID (opsional) = id promo (kunci stabil); hanya transaksi promo itu.
	PromoID string
	// Timezone tenant (IANA, mis. "Asia/Jakarta"). Batas tanggal from/to
	// diinterpretasi pada zona ini - kolom waktu disimpan TIMESTAMPTZ (UTC),
	// jadi tanpa ini "hari ini" meleset ke hari UTC (transaksi dini hari/larut
	// malam WIB terbuang dari laporan). Default via reportTZ().
	Timezone string
}

// TenantSeriesRes - hasil endpoint agregat tanpa pagination (timeseries,
// product-mix, payment-breakdown). Items berisi seluruh baris.
type TenantSeriesRes struct {
	Items []map[string]any `json:"items"`
}

// ProfitLossRes - laporan Laba-Rugi (basis omzet/akrual) satu periode:
// penjualan kotor − diskon = penjualan bersih; − HPP = laba kotor;
// − biaya operasional − susut stok = laba bersih. Trend = 6 bulan terakhir.
type ProfitLossRes struct {
	GrossSales        float64          `json:"gross_sales"`
	Discounts         float64          `json:"discounts"`
	NetSales          float64          `json:"net_sales"`
	Received          float64          `json:"received"`
	Outstanding       float64          `json:"outstanding"`
	COGS              float64          `json:"cogs"`
	GrossProfit       float64          `json:"gross_profit"`
	Expenses          float64          `json:"expenses"`
	Shrinkage         float64          `json:"shrinkage"` // susut: waste + selisih opname
	NetProfit         float64          `json:"net_profit"`
	InventoryEnabled  bool             `json:"inventory_enabled"`
	ItemsWithoutCost  int              `json:"items_without_cost"` // item terjual tanpa harga beli
	ExpenseByCategory []map[string]any `json:"expense_by_category"`
	// StockPurchases = belanja stok periode ini (info arus kas, BUKAN pengurang
	// laba - biayanya sudah masuk HPP saat barang terjual).
	StockPurchases float64          `json:"stock_purchases"`
	Trend          []map[string]any `json:"trend,omitempty"`
}

// TransactionFilterOptionsRes - pilihan filter dinamis daftar transaksi.
type TransactionFilterOptionsRes struct {
	Kasir   []string         `json:"kasir"`
	Methods []map[string]any `json:"methods"`
}

// CancellationInsightRes - ringkasan alasan batal & pelanggan no-show.
type CancellationInsightRes struct {
	Reasons         []map[string]any `json:"reasons"`
	NoShowCustomers []map[string]any `json:"noshow_customers"`
}

// SalesInsightRes - gabungan tiga agregat section Penjualan dalam satu respons
// (dulu 3 request terpisah dari mobile: timeseries + payment-breakdown +
// product-mix). Dijalankan paralel di server → satu round-trip untuk klien.
type SalesInsightRes struct {
	Series           TenantSeriesRes `json:"series"`
	PaymentBreakdown TenantSeriesRes `json:"payment_breakdown"`
	ProductMix       TenantSeriesRes `json:"product_mix"`
	// OptionMix = pilihan opsi menu terlaris (mis. Wadah: Cup vs Gelas).
	OptionMix TenantSeriesRes `json:"option_mix"`
}

// SalesBreakdownRes - gabungan breakdown dimensi (kanal, kasir, jam) untuk
// drill-down Ringkasan Penjualan dalam satu respons.
type SalesBreakdownRes struct {
	ByChannel TenantSeriesRes `json:"by_channel"`
	ByStaff   TenantSeriesRes `json:"by_staff"`
	ByHour    TenantSeriesRes `json:"by_hour"`
}

// UtilizationRes - okupansi per resource (booking) & per meja (POS dine-in).
type UtilizationRes struct {
	ByResource TenantSeriesRes `json:"by_resource"`
	ByTable    TenantSeriesRes `json:"by_table"`
}

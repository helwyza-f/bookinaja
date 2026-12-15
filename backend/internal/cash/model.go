package cash

import (
	"time"

	"github.com/google/uuid"
)

// Settings = setelan cash drawer & sesi kas per-tenant. Semua opt-in; default
// menonaktifkan fitur sehingga POS berjalan seperti tanpa laci kas.
type Settings struct {
	DrawerEnabled     bool  `db:"cash_drawer_enabled" json:"cash_drawer_enabled"`
	DrawerPin         int16 `db:"cash_drawer_pin" json:"cash_drawer_pin"` // 2 atau 5
	DrawerOpenOnCash  bool  `db:"cash_drawer_open_on_cash" json:"cash_drawer_open_on_cash"`
	DrawerOpenOnPrint bool  `db:"cash_drawer_open_on_print" json:"cash_drawer_open_on_print"`
	SessionEnabled    bool  `db:"cash_session_enabled" json:"cash_session_enabled"`
	// RequireDailyClose = owner mewajibkan tutup buku (tutup sesi) tiap hari buka.
	RequireDailyClose bool `db:"cash_session_require_daily_close" json:"cash_session_require_daily_close"`
	// PinCode = PIN laci ter-hash "len:saltHex:sha256Hex" (migration 000150).
	// RAHASIA: tak pernah dikirim ke klien (PIN 4/6 digit mudah di-brute-force
	// offline dari hash). Verifikasi lewat POST /drawer/pin/verify. '' = tanpa PIN.
	PinCode string `db:"cash_drawer_pin_code" json:"-"`
	// PinSet & PinLength = info non-rahasia untuk UI (keypad auto-submit).
	PinSet    bool `db:"-" json:"cash_drawer_pin_set"`
	PinLength int  `db:"-" json:"cash_drawer_pin_length"`
	// ActionsRaw = aksi berpelindung PIN Manajer (koma). Actions = versi list utk UI.
	ActionsRaw string   `db:"manager_pin_actions" json:"-"`
	Actions    []string `db:"-" json:"manager_pin_actions"`
}

// Session = satu shift kas. Hanya satu yang berstatus 'open' per tenant.
type Session struct {
	ID             uuid.UUID  `db:"id" json:"id"`
	TenantID       uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	OpenedBy       uuid.UUID  `db:"opened_by" json:"opened_by"`
	ClosedBy       *uuid.UUID `db:"closed_by" json:"closed_by,omitempty"`
	OpeningFloat   int64      `db:"opening_float" json:"opening_float"`
	ExpectedAmount int64      `db:"expected_amount" json:"expected_amount"`
	CountedAmount  *int64     `db:"counted_amount" json:"counted_amount,omitempty"`
	Variance       *int64     `db:"variance" json:"variance,omitempty"`
	Status         string     `db:"status" json:"status"`
	OpenedAt       time.Time  `db:"opened_at" json:"opened_at"`
	ClosedAt       *time.Time `db:"closed_at" json:"closed_at,omitempty"`
	CloseReminderSentAt *time.Time `db:"close_reminder_sent_at" json:"close_reminder_sent_at,omitempty"`
	Note           string     `db:"note" json:"note"`
}

// Movement = mutasi kas dalam sebuah shift.
type Movement struct {
	ID        uuid.UUID  `db:"id" json:"id"`
	SessionID uuid.UUID  `db:"session_id" json:"session_id"`
	TenantID  uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	Kind      string     `db:"kind" json:"kind"` // sale | cash_in | cash_out | drawer_open
	Amount    int64      `db:"amount" json:"amount"`
	BookingID *uuid.UUID `db:"booking_id" json:"booking_id,omitempty"`
	Reason    string     `db:"reason" json:"reason"`
	CreatedBy uuid.UUID  `db:"created_by" json:"created_by"`
	// Nama staf yang mencatat mutasi (dari users.name via created_by). Kosong
	// untuk baris 'sale' sintesis. Dipakai riwayat "buka laci manual" (jam+siapa).
	CreatedByName string    `db:"created_by_name" json:"created_by_name,omitempty"`
	CreatedAt     time.Time `db:"created_at" json:"created_at"`
}

// DailyReport = ringkasan penjualan satu business-day (tak bergantung sesi kas).
// Sumber: sales_orders + sales_order_events (pembayaran) + sales_order_items.
type DailyReport struct {
	Date               string        `json:"date"` // YYYY-MM-DD (business-day tenant)
	Payments           []PaymentLine `json:"payments"`
	TotalReceived      int64         `json:"total_received"`
	Products           []ProductLine `json:"products"`
	TotalItems         int64         `json:"total_items"`
	TransactionsDone   int64         `json:"transactions_completed"`
	TransactionsUnpaid int64         `json:"transactions_unpaid"`
}

// PaymentLine = penerimaan per metode bayar dalam business-day.
type PaymentLine struct {
	MethodCode string `db:"method_code" json:"method_code"`
	Label      string `db:"label" json:"label"`
	Amount     int64  `db:"amount" json:"amount"`
}

// ProductLine = kuantitas produk/menu terjual dalam business-day.
type ProductLine struct {
	Name string `db:"name" json:"name"`
	Qty  int64  `db:"qty" json:"qty"`
}

// Kind mutasi kas yang valid.
const (
	KindSale       = "sale"
	KindCashIn     = "cash_in"
	KindCashOut    = "cash_out"
	KindDrawerOpen = "drawer_open"
	// KindRefund = uang dikembalikan tunai ke pelanggan dari laci (ditulis
	// otomatis oleh refund pesanan/booking, bukan lewat RecordMovement).
	KindRefund = "refund"
)

// Totals = ringkasan agregat mutasi tunai dalam satu shift (untuk expected & Z-report).
type Totals struct {
	Sales      int64 `db:"sales" json:"sales"`
	CashIn     int64 `db:"cash_in" json:"cash_in"`
	CashOut    int64 `db:"cash_out" json:"cash_out"`
	Refund     int64 `db:"refund" json:"refund"` // refund tunai ke pelanggan (keluar laci)
	DrawerOpen int64 `db:"drawer_open" json:"drawer_open"` // jumlah kali laci dibuka manual
}

// SessionHistoryRow = satu sesi untuk daftar riwayat "Rekap Kas & Shift":
// kolom sesi inti + agregat mutasi + nama staff (opened_by/closed_by) + expected
// live. Sengaja flat (bukan embed Session) supaya SELECT eksplisit aman di
// sqlx safe-mode. Label Pagi/Siang/Malam diturunkan klien dari opened_at.
type SessionHistoryRow struct {
	ID             uuid.UUID  `db:"id" json:"id"`
	OpeningFloat   int64      `db:"opening_float" json:"opening_float"`
	ExpectedAmount int64      `db:"expected_amount" json:"expected_amount"`
	CountedAmount  *int64     `db:"counted_amount" json:"counted_amount,omitempty"`
	Variance       *int64     `db:"variance" json:"variance,omitempty"`
	Status         string     `db:"status" json:"status"`
	OpenedAt       time.Time  `db:"opened_at" json:"opened_at"`
	ClosedAt       *time.Time `db:"closed_at" json:"closed_at,omitempty"`
	Note           string     `db:"note" json:"note"`
	OpenedByName   string     `db:"opened_by_name" json:"opened_by_name"`
	ClosedByName   string     `db:"closed_by_name" json:"closed_by_name"`
	Sales          int64      `db:"sales" json:"sales"`
	CashIn         int64      `db:"cash_in" json:"cash_in"`
	CashOut        int64      `db:"cash_out" json:"cash_out"`
	Refund         int64      `db:"refund" json:"refund"`
	TxnCount       int64      `db:"txn_count" json:"txn_count"`
	ExpectedLive   int64      `db:"expected_live" json:"expected_live"` // float + sales + cash_in − cash_out − refund
}

// SessionView = shift + ringkasan, dikembalikan ke client.
type SessionView struct {
	Session
	Totals   Totals `json:"totals"`
	Expected int64  `json:"expected"` // float + sales + cash_in - cash_out - refund (shift terbuka)
	// NeedsDailyClose = sesi ini terbuka & sudah melewati batas hari (business-day
	// timezone tenant) sementara owner mewajibkan tutup buku harian. Dipakai
	// client untuk banner pengingat & gerbang "tutup buku kemarin dulu".
	NeedsDailyClose bool `json:"needs_daily_close"`
	// Stale = sesi terbuka yang dibuka pada hari kalender sebelumnya (timezone
	// tenant), TERLEPAS dari setelan wajib-tutup-harian. Dipakai client untuk
	// awareness (badge + prompt) agar kasir sadar sesi kemarin belum ditutup.
	Stale bool `json:"stale"`
	// Payments = penerimaan shift PER METODE (Tunai/QRIS/dll) pada rentang
	// [opened_at, closed_at/now) - inti rekonsiliasi (Tunai = yang masuk laci).
	// Sales = detail item terjual (Produk sales_order_items + Resource bookings),
	// mode-aware. Keduanya di-scope ke shift, BEDA dari Laporan Penjualan (periode).
	Payments []PaymentLine     `json:"payments"`
	Sales    []SessionSaleLine `json:"sales"`
	// UnrecordedCashSales = penjualan TUNAI yang terjadi di celah SEBELUM shift
	// ini dibuka (tak ada sesi terbuka → tak jadi cash_movement). Diatribusikan
	// ke tutup buku shift ini & sudah termasuk dalam Expected, ditampilkan
	// terpisah agar selisih laci terjelaskan (bukan surplus misterius).
	UnrecordedCashSales int64 `json:"unrecorded_cash_sales"`
}

// SessionSaleLine: satu baris agregasi item terjual pada shift (per nama item +
// metode bayar entitasnya, biar jelas mana produk/resource dibayar dgn apa).
type SessionSaleLine struct {
	Name   string `db:"name" json:"name"`
	Type   string `db:"type" json:"type"`
	Method string `db:"method" json:"method"`
	Qty    int64  `db:"qty" json:"qty"`
	Amount int64  `db:"amount" json:"amount"`
}

// OpenBill = order kasir yang belum ditutup saat shift akan ditutup.
type OpenBill struct {
	ID          uuid.UUID `db:"id" json:"id"`
	OrderNumber string    `db:"order_number" json:"order_number"`
	Label       string    `db:"label" json:"label"` // meja/resource atau nama pelanggan
	Status      string    `db:"status" json:"status"`
	Total       int64     `db:"total" json:"total"`
	BalanceDue  int64     `db:"balance_due" json:"balance_due"`
	CreatedAt   time.Time `db:"created_at" json:"created_at"`
}

// OpenBillsSummary = peringatan sebelum tutup shift: bon terbuka & pembayaran
// yang masih menunggu verifikasi. Hanya peringatan - shift tetap boleh ditutup.
type OpenBillsSummary struct {
	Count               int        `json:"count"`
	Total               int64      `json:"total"`
	Outstanding         int64      `json:"outstanding"`
	PendingVerification int        `json:"pending_verification"`
	Items               []OpenBill `json:"items"`
}

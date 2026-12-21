// Package bookinajapay = sisi tenant & admin platform untuk "Bookinaja Pay"
// (QRIS dinamis Midtrans akun platform, skema Aggregator): pendaftaran
// penerima dana (S&K, identitas, rekening), verifikasi platform, dan saldo
// tenant yang dihitung dari tenant_ledger_entries (source bpay_*).
package bookinajapay

import "time"

// TermsVersion = versi S&K yang disetujui tenant (naikkan bila isi berubah →
// tenant diminta setuju ulang).
const TermsVersion = "2026-12-v2"

// Terms = ringkasan S&K yang ditampilkan & disetujui tenant. {fee} diganti
// persentase biaya aktual dari setelan platform (lihat termsFor).
var Terms = []string{
	"Pembayaran pelanggan lewat QRIS Bookinaja Pay diterima di rekening Bookinaja, lalu dicatat sebagai saldo milik bisnismu.",
	"Biaya {fee} per transaksi yang lunas. Tidak ada biaya daftar, bulanan, atau pencairan.",
	"Uang cair otomatis H+1 (sehari setelah transaksi): transaksi hari ini dicairkan ke tujuan cairmu besok, paling lambat pukul 12.00 WIB.",
	"Kamu juga bisa menarik saldo kapan saja, termasuk transaksi hari ini, tanpa biaya. Satu penarikan diproses dulu sebelum bisa mengajukan lagi.",
	"Minimal pencairan Rp10.000 (otomatis maupun tarik). Saldo di bawah itu tetap milikmu dan ikut pencairan berikutnya.",
	"Pembatalan atau pengembalian dana ke pelanggan dilakukan langsung oleh bisnismu (tunai/transfer) dan dicatat dari detail pesanan. Biaya transaksi tidak dikembalikan.",
	"Pastikan nomor tujuan cair benar. Setiap perubahan nomor dicek ulang tim Bookinaja sebelum pencairan berikutnya.",
	"Bookinaja dapat menahan pencairan bila ada indikasi penipuan atau sengketa pembayaran.",
}

const (
	StatusNone      = "none" // belum pernah mengisi (tak ada baris)
	StatusDraft     = "draft"
	StatusSubmitted = "submitted"
	StatusVerified  = "verified"
	StatusRejected  = "rejected"
	StatusSuspended = "suspended"
)

// accountRow = baris tenant_bpay_accounts (NIK terenkripsi).
type accountRow struct {
	TenantID          string     `db:"tenant_id"`
	Status            string     `db:"status"`
	OwnerName         string     `db:"owner_name"`
	OwnerNIKEnc       []byte     `db:"owner_nik_enc"`
	OwnerNIKLast4     string     `db:"owner_nik_last4"`
	OwnerPhone        string     `db:"owner_phone"`
	BusinessName      string     `db:"business_name"`
	BusinessNIB       string     `db:"business_nib"`
	BusinessAddress   string     `db:"business_address"`
	BankName          string     `db:"bank_name"`
	BankAccountNumber string     `db:"bank_account_number"`
	BankAccountName   string     `db:"bank_account_name"`
	PayoutType        string     `db:"payout_type"`
	PendingType       string     `db:"pending_payout_type"`
	PendingBank       string     `db:"pending_bank_name"`
	PendingNumber     string     `db:"pending_account_number"`
	PendingAt         *time.Time `db:"pending_submitted_at"`
	TermsVersion      string     `db:"terms_version"`
	TermsAcceptedAt   *time.Time `db:"terms_accepted_at"`
	SubmittedAt       *time.Time `db:"submitted_at"`
	VerifiedAt        *time.Time `db:"verified_at"`
	VerifiedBy        string     `db:"verified_by"`
	RejectionReason   string     `db:"rejection_reason"`
	UpdatedAt         time.Time  `db:"updated_at"`
}

// AccountView = data akun untuk tenant (NIK hanya 4 digit terakhir).
type AccountView struct {
	Status            string         `json:"status"`
	OwnerName         string         `json:"owner_name"`
	OwnerNIKLast4     string         `json:"owner_nik_last4"`
	OwnerPhone        string         `json:"owner_phone"`
	BusinessName      string         `json:"business_name"`
	BusinessNIB       string         `json:"business_nib"`
	BusinessAddress   string         `json:"business_address"`
	BankName          string         `json:"bank_name"`
	BankAccountNumber string         `json:"bank_account_number"`
	BankAccountName   string         `json:"bank_account_name"`
	PayoutType        string         `json:"payout_type"`              // bank | ewallet
	MaskedName        string         `json:"masked_name,omitempty"`    // nama penerima tersamar (diisi admin)
	PendingChange     *PendingChange `json:"pending_change,omitempty"` // ganti nomor menunggu cek
	TermsVersion      string         `json:"terms_version"`
	TermsAcceptedAt   *time.Time     `json:"terms_accepted_at,omitempty"`
	TermsCurrent      bool           `json:"terms_current"` // sudah setuju versi terbaru
	SubmittedAt       *time.Time     `json:"submitted_at,omitempty"`
	VerifiedAt        *time.Time     `json:"verified_at,omitempty"`
	RejectionReason   string         `json:"rejection_reason,omitempty"`
}

// PendingChange = nomor tujuan cair baru yang menunggu dicek admin.
type PendingChange struct {
	PayoutType    string     `json:"payout_type"`
	BankName      string     `json:"bank_name"`
	AccountNumber string     `json:"account_number"`
	SubmittedAt   *time.Time `json:"submitted_at,omitempty"`
}

// Balance = ringkasan saldo tenant dari ledger bpay_*.
type Balance struct {
	Available   int64 `db:"available" json:"available"`       // bisa ditarik
	Pending     int64 `db:"pending" json:"pending"`           // menunggu settlement (H+N)
	TotalGross  int64 `db:"total_gross" json:"total_gross"`   // total dibayar pelanggan
	TotalMDR    int64 `db:"total_mdr" json:"total_mdr"`       // total biaya QRIS
	TotalFee    int64 `db:"total_fee" json:"total_fee"`       // total biaya layanan Bookinaja
	TotalNet    int64 `db:"total_net" json:"total_net"`       // total masuk ke tenant
	TotalPayout int64 `db:"total_payout" json:"total_payout"` // total sudah ditarik/dipotong
	TxCount     int64 `db:"tx_count" json:"tx_count"`
	Reserved    int64 `db:"-" json:"reserved"` // penarikan sedang diproses
}

// LedgerItem = satu baris riwayat saldo.
type LedgerItem struct {
	ID          string    `db:"id" json:"id"`
	SourceType  string    `db:"source_type" json:"source_type"`
	SourceID    *string   `db:"source_id" json:"source_id,omitempty"`
	Reference   string    `db:"source_ref" json:"reference"`
	Direction   string    `db:"direction" json:"direction"`
	Gross       int64     `db:"gross_amount" json:"gross"`
	MDR         int64     `db:"provider_fee" json:"mdr"`
	Fee         int64     `db:"platform_fee" json:"fee"`
	Net         int64     `db:"net_amount" json:"net"`
	Status      string    `db:"status" json:"status"`
	PaymentType string    `db:"payment_type" json:"payment_type"`
	CreatedAt   time.Time `db:"created_at" json:"created_at"`
	AvailableAt time.Time `db:"-" json:"available_at"`
	Label       string    `db:"label" json:"label"`
	Refunded    int64     `db:"refunded" json:"refunded"` // utk kredit: total sudah di-refund
	CumCredit   int64     `db:"cum_credit" json:"-"`
	// Settlement (kredit saja): paid = sudah dicairkan, processing = masuk
	// penarikan yg sedang ditransfer, pending = menunggu cair. Dihitung FIFO:
	// pencairan menutup transaksi terlama lebih dulu.
	Settlement string `db:"-" json:"settlement,omitempty"`
}

// Stats = ringkasan periode (WIB) untuk layar Bookinaja Pay tenant.
type Stats struct {
	TodayNet         int64      `db:"today_net" json:"today_net"`
	TodayCount       int64      `db:"today_count" json:"today_count"`
	MonthGross       int64      `db:"month_gross" json:"month_gross"`
	MonthNet         int64      `db:"month_net" json:"month_net"`
	MonthCount       int64      `db:"month_count" json:"month_count"`
	MonthFee         int64      `db:"month_fee" json:"month_fee"`
	MonthPaidOut     int64      `db:"month_paid_out" json:"month_paid_out"`
	LastPayoutAt     *time.Time `db:"last_payout_at" json:"last_payout_at,omitempty"`
	LastPayoutAmount int64      `db:"last_payout_amount" json:"last_payout_amount"`
}

// Overview = respons GET /admin/bookinaja-pay.
type Overview struct {
	ProgramEnabled bool        `json:"program_enabled"` // tenant ada di program (flag)
	Active         bool        `json:"active"`          // terverifikasi & masuk program
	OnlineEnabled  bool        `json:"online_enabled"`  // toggle: tampil di bayar online pelanggan
	KasirEnabled   bool        `json:"kasir_enabled"`   // toggle: tampil di kasir
	MDRBps         int64       `json:"mdr_bps"`
	FeeBps         int64       `json:"fee_bps"`
	SettleDays     int         `json:"settle_days"`
	MinWithdraw    int64       `json:"min_withdraw"`
	TermsVersion   string      `json:"terms_version"`
	Terms          []string    `json:"terms"`
	Account        AccountView `json:"account"`
	Balance        Balance     `json:"balance"`
	Stats          Stats       `json:"stats"`
}

// SaveAccountReq = simpan draft / ajukan verifikasi.
// Tenant cukup isi tujuan cair (tanpa nama/NIK - data pribadi).
type SaveAccountReq struct {
	PayoutType        string `json:"payout_type"` // bank | ewallet
	BankName          string `json:"bank_name"`   // BCA / DANA / ...
	BankAccountNumber string `json:"bank_account_number"`
	AcceptTerms       bool   `json:"accept_terms"`
}

// AdminAccount = tampilan akun untuk admin platform (NIK lengkap).
type AdminAccount struct {
	TenantID   string      `json:"tenant_id"`
	TenantName string      `json:"tenant_name"`
	TenantSlug string      `json:"tenant_slug"`
	Account    AccountView `json:"account"`
	Balance    Balance     `json:"balance"`
}

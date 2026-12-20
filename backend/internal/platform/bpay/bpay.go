package bpay

// Paket netral "Bookinaja Pay" (QRIS dinamis akun platform) - dipakai billing,
// sales, & webhook tanpa siklus import. Provider default QiosPay (mode My PG:
// dana masuk QRIS platform, tenant dicairkan manual H+1); "midtrans" = jalur
// lama (Aggregator, ditolak 2026-11) yang tetap dipertahankan.
//
// Diatur dari platform_feature_settings key 'bookinaja_pay':
//
//	{"enabled": true, "all_tenants": false, "tenant_ids": ["<uuid>"],
//	 "provider": "qiospay", "fee_bps": 70, "settle_days": 1}
//
// Default (baris belum ada) = MATI untuk semua tenant. fee_bps -1 = gratis.
// QiosPay: tanpa MDR ke tenant (biaya QiosPay ditanggung platform).

import (
	"context"
	"database/sql"
	"encoding/json"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// MethodBookinajaQRIS = kode metode virtual (tak disimpan di tenant_payment_methods).
const Method = "bookinaja_qris"

// Source type ledger utk dana Bookinaja Pay (dipisah dari BYO lama yg
// tercatat 'booking_payment'/'sales_order_payment' - dana BYO bukan saldo kita).
const (
	LedgerSourceBooking = "bpay_booking"
	LedgerSourceOrder   = "bpay_order"
)

// BalanceSQL = subquery saldo Bookinaja Pay (kredit − debit net, hanya
// entri bpay_* 'settled') utk tenant pada ekspresi SQL tenantExpr. Dipakai
// mengisi tenant_ledger_entries.balance_after: rumusnya harus sama dgn
// saldo di panel (bookinajapay.balanceWith).
func BalanceSQL(tenantExpr string) string {
	return `(SELECT COALESCE(SUM(CASE WHEN bl.direction = 'credit' THEN bl.net_amount ELSE -bl.net_amount END), 0)
		FROM tenant_ledger_entries bl
		WHERE bl.tenant_id = ` + tenantExpr + ` AND bl.source_type LIKE 'bpay_%' AND bl.status = 'settled')`
}

type Config struct {
	Enabled     bool     `json:"enabled"`
	Provider    string   `json:"provider"` // qiospay (default) | midtrans
	AllTenants  bool     `json:"all_tenants"`
	TenantIDs   []string `json:"tenant_ids"`
	MDRBps      int64    `json:"mdr_bps"`      // midtrans saja: potongan MDR, default 70 = 0,7%
	FeeBps      int64    `json:"fee_bps"`      // fee Bookinaja; default qiospay 70, midtrans 30
	SettleDays  int      `json:"settle_days"`  // dana tersedia H+N, default 1
	MinWithdraw int64    `json:"min_withdraw"` // selalu MinPayout
	// AccountLabel = nama rekening penampung dana QRIS (mis. "Livin", "GoPay
	// Merchant") - hanya label di panel admin & pesan WA ops; tak memengaruhi
	// alur bayar. Default "Livin".
	AccountLabel string `json:"account_label"`
}

// MinPayout = minimum pencairan (tarik manual & otomatis): saldo di bawah
// ini menunggu sampai cukup.
const MinPayout int64 = 10000

// Provider QRIS Bookinaja Pay.
const (
	ProviderQiosPay  = "qiospay"
	ProviderMidtrans = "midtrans"
)

func (c Config) withDefaults() Config {
	c.Provider = strings.ToLower(strings.TrimSpace(c.Provider))
	if c.Provider != ProviderMidtrans {
		c.Provider = ProviderQiosPay
	}
	if c.MDRBps <= 0 {
		c.MDRBps = 70
	}
	if c.Provider == ProviderQiosPay {
		c.MDRBps = 0 // biaya QiosPay ditanggung platform, bukan tenant
	}
	if c.FeeBps == 0 {
		// belum diatur; -1 = gratis (tetap -1, dihitung 0)
		c.FeeBps = 30
		if c.Provider == ProviderQiosPay {
			c.FeeBps = 70
		}
	}
	if c.SettleDays <= 0 {
		c.SettleDays = 1
	}
	c.MinWithdraw = MinPayout // aturan tetap, tidak dari setelan
	c.AccountLabel = strings.TrimSpace(c.AccountLabel)
	if r := []rune(c.AccountLabel); len(r) > 40 {
		c.AccountLabel = string(r[:40])
	}
	if c.AccountLabel == "" {
		c.AccountLabel = "Livin"
	}
	return c
}

// wib = zona jadwal pencairan.
var wib = time.FixedZone("WIB", 7*3600)

// SettleCutoff = batas dana "siap cair": transaksi SEBELUM jam 00.00 WIB hari
// ini (settle_days=1 → transaksi s.d. kemarin 23.59 cair hari ini ≤ 12.00).
func (c Config) SettleCutoff(now time.Time) time.Time {
	c = c.withDefaults()
	n := now.In(wib)
	start := time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, wib)
	return start.AddDate(0, 0, -(c.SettleDays - 1))
}

// Normalized = config dgn default terisi (utk ditampilkan/disimpan).
func (c Config) Normalized() Config { return c.withDefaults() }

// EnabledFor: fitur nyala global DAN (semua tenant ATAU tenant ada di allowlist).
func (c Config) EnabledFor(tenantID uuid.UUID) bool {
	if !c.Enabled {
		return false
	}
	if c.AllTenants {
		return true
	}
	id := tenantID.String()
	for _, t := range c.TenantIDs {
		if strings.EqualFold(strings.TrimSpace(t), id) {
			return true
		}
	}
	return false
}

// Fees memecah gross → (MDR, fee Bookinaja, net tenant). Pembulatan ke atas
// per komponen (rupiah utuh) agar platform tak pernah nombok MDR.
func (c Config) Fees(gross int64) (mdr, fee, net int64) {
	c = c.withDefaults()
	if gross <= 0 {
		return 0, 0, 0
	}
	if c.MDRBps > 0 {
		mdr = int64(math.Ceil(float64(gross) * float64(c.MDRBps) / 10000))
	}
	if c.FeeBps > 0 {
		fee = int64(math.Ceil(float64(gross) * float64(c.FeeBps) / 10000))
	}
	net = gross - mdr - fee
	if net < 0 {
		net = 0
	}
	return mdr, fee, net
}

var (
	bpayMu    sync.Mutex
	bpayCache Config
	bpayAt    time.Time
)

const bpayTTL = 30 * time.Second

// LoadBookinajaPay membaca konfigurasi (cache 30 dtk). Error/kosong → mati.
func Load(ctx context.Context, db *sqlx.DB) Config {
	bpayMu.Lock()
	defer bpayMu.Unlock()
	if !bpayAt.IsZero() && time.Since(bpayAt) < bpayTTL {
		return bpayCache
	}
	var cfg Config
	if db != nil {
		var raw sql.NullString
		if err := db.GetContext(ctx, &raw,
			`SELECT value_json::text FROM platform_feature_settings WHERE key = 'bookinaja_pay' LIMIT 1`); err == nil && raw.Valid {
			_ = json.Unmarshal([]byte(raw.String), &cfg)
		}
	}
	cfg = cfg.withDefaults()
	bpayCache, bpayAt = cfg, time.Now()
	return cfg
}

// InvalidateBookinajaPay membuang cache (dipanggil saat setelan diubah).
func Invalidate() {
	bpayMu.Lock()
	bpayAt = time.Time{}
	bpayMu.Unlock()
}

// Label & instruksi metode virtual QRIS (dipakai semua daftar metode customer).
const (
	MethodDisplayName  = "QRIS"
	MethodInstructions = "Scan QRIS dengan aplikasi e-wallet atau m-banking. Status lunas otomatis."
)

// Save menyimpan setelan program & membuang cache.
func Save(ctx context.Context, db *sqlx.DB, cfg Config) error {
	raw, err := json.Marshal(cfg)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ('bookinaja_pay', $1::jsonb, NOW())
		ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`, string(raw))
	Invalidate()
	return err
}

// Ready = QRIS Bookinaja Pay boleh dipakai pelanggan tenant ini: program
// menyala untuk tenant (flag/allowlist) DAN akun penerima dana terverifikasi.
func Ready(ctx context.Context, db *sqlx.DB, tenantID uuid.UUID) bool {
	if !Load(ctx, db).EnabledFor(tenantID) {
		return false
	}
	var status string
	if err := db.GetContext(ctx, &status,
		`SELECT status FROM tenant_bpay_accounts WHERE tenant_id = $1`, tenantID); err != nil {
		return false
	}
	return status == "verified"
}

// Channel tempat QRIS otomatis ditampilkan (toggle tenant).
const (
	ChannelOnline = "online" // halaman bayar pelanggan (booking & pesanan)
	ChannelKasir  = "kasir"  // sheet pembayaran kasir
)

// ReadyFor = Ready DAN tenant tak mematikan channel tsb.
func ReadyFor(ctx context.Context, db *sqlx.DB, tenantID uuid.UUID, channel string) bool {
	if !Load(ctx, db).EnabledFor(tenantID) {
		return false
	}
	var row struct {
		Status string `db:"status"`
		Online bool   `db:"online_enabled"`
		Kasir  bool   `db:"kasir_enabled"`
	}
	if err := db.GetContext(ctx, &row,
		`SELECT status, online_enabled, kasir_enabled FROM tenant_bpay_accounts WHERE tenant_id = $1`, tenantID); err != nil {
		return false
	}
	if row.Status != "verified" {
		return false
	}
	if channel == ChannelKasir {
		return row.Kasir
	}
	return row.Online
}

// LedgerSourceRefund = debit ledger saat dana dikembalikan ke pelanggan.
const LedgerSourceRefund = "bpay_refund"

// RecordTenantRefundTx mencatat refund yg dibayar tenant SENDIRI (tunai dari
// laci / transfer) atas pembayaran QRIS Bookinaja Pay. Hanya jejak: saldo
// tenant tak dipotong (dana QRIS tetap milik tenant & ikut dicairkan).
// Nominal dialokasikan ke kredit (creditSource, sourceID) yg masih bisa direfund.
func RecordTenantRefundTx(ctx context.Context, tx *sqlx.Tx, tenantID, sourceID uuid.UUID, creditSource string, amount float64, method, reason, idField string) error {
	var credits []struct {
		Ref   string  `db:"source_ref"`
		Gross float64 `db:"gross_amount"`
	}
	if err := tx.SelectContext(ctx, &credits, `SELECT source_ref, gross_amount FROM tenant_ledger_entries
		WHERE tenant_id = $1 AND source_id = $2 AND source_type = $3 AND direction = 'credit'
		ORDER BY created_at`, tenantID, sourceID, creditSource); err != nil {
		return err
	}
	left := amount
	for _, c := range credits {
		if left <= 0 {
			break
		}
		var done float64
		if err := tx.GetContext(ctx, &done, `SELECT COALESCE(SUM(gross_amount),0) FROM tenant_ledger_entries
			WHERE tenant_id = $1 AND source_type = $2 AND source_ref = $3`, tenantID, LedgerSourceRefund, c.Ref); err != nil {
			return err
		}
		room := c.Gross - done
		if room <= 0 {
			continue
		}
		amt := math.Min(left, room)
		payload, _ := json.Marshal(map[string]string{"mode": "tenant_paid", "method": method, "reason": reason, idField: sourceID.String()})
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO tenant_ledger_entries (tenant_id, source_type, source_id, source_ref, midtrans_order_id, direction,
				gross_amount, platform_fee, provider_fee, net_amount, balance_after, status, dedupe_key, raw_payload)
			VALUES ($1, $2, $3, $4, $4, 'debit', $5, 0, 0, 0, `+BalanceSQL("$1")+`, 'settled', $6, $7::jsonb)
			ON CONFLICT (dedupe_key) DO NOTHING`, tenantID, LedgerSourceRefund, sourceID, c.Ref, amt,
			"tenant-refund:"+uuid.NewString(), string(payload)); err != nil {
			return err
		}
		left -= amt
	}
	return nil
}

package bookinajapay

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/opsnotify"
	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/helwiza/backend/internal/platform/qiospay"
)

// Pencairan Bookinaja Pay (QiosPay My PG): dana pelanggan masuk rekening
// platform; admin mentransfer manual ke tenant H+1 ≤ 12.00 WIB. Tiap
// pencairan = 1 baris tenant_bpay_withdrawals (langsung 'paid') + debit
// ledger bpay_payout. Salah tandai bisa dibatalkan ≤ 24 jam (debit di-void).

const (
	PayoutKindScheduled = "scheduled"
	PayoutKindManual    = "manual"
	undoWindow          = 24 * time.Hour
)

var wib = time.FixedZone("WIB", 7*3600)

// PayoutDue = satu tenant di antrean "Pencairan hari ini".
type PayoutDue struct {
	TenantID      string `json:"tenant_id"`
	TenantName    string `json:"tenant_name"`
	TenantSlug    string `json:"tenant_slug"`
	PayoutType    string `json:"payout_type"`
	BankName      string `json:"bank_name"`
	AccountNumber string `json:"account_number"`
	AccountName   string `json:"account_name"`
	Due           int64  `json:"due"`        // siap cair (transaksi s.d. kemarin)
	Processing    int64  `json:"processing"` // transaksi hari ini (cair besok)
	DueTxCount    int64  `json:"due_tx_count"`
	Hold          bool   `json:"hold"` // ganti nomor menunggu dicek → jangan transfer
	HoldReason    string `json:"hold_reason,omitempty"`
}

type dueRow struct {
	TenantID    string `db:"tenant_id"`
	TenantName  string `db:"tenant_name"`
	TenantSlug  string `db:"tenant_slug"`
	PayoutType  string `db:"payout_type"`
	BankName    string `db:"bank_name"`
	Number      string `db:"bank_account_number"`
	Name        string `db:"bank_account_name"`
	PendingNum  string `db:"pending_account_number"`
	AccountStat string `db:"status"`
}

// PayoutsDue = semua tenant yang punya saldo (siap cair / diproses).
func (s *Service) PayoutsDue(ctx context.Context) ([]PayoutDue, error) {
	cfg := bpay.Load(ctx, s.db)
	cutoff := cfg.SettleCutoff(time.Now())
	rows := []dueRow{}
	if err := s.db.SelectContext(ctx, &rows, `
		SELECT a.tenant_id::text AS tenant_id, t.name AS tenant_name, t.slug AS tenant_slug, a.payout_type,
			a.bank_name, a.bank_account_number, a.bank_account_name, a.pending_account_number, a.status
		FROM tenant_bpay_accounts a JOIN tenants t ON t.id = a.tenant_id
		WHERE EXISTS (SELECT 1 FROM tenant_ledger_entries l WHERE l.tenant_id = a.tenant_id AND l.source_type LIKE 'bpay_%')
		ORDER BY t.name`); err != nil {
		return nil, err
	}
	out := []PayoutDue{}
	for _, r := range rows {
		id, err := uuid.Parse(r.TenantID)
		if err != nil {
			continue
		}
		bal, err := balanceWith(ctx, s.db, id, cutoff)
		if err != nil {
			return nil, err
		}
		if bal.Available <= 0 && bal.Pending <= 0 {
			continue
		}
		if bal.Available > 0 && bal.Available < cfg.MinWithdraw {
			// Di bawah minimum: belum dicairkan, menunggu saldo cukup.
			bal.Pending += bal.Available
			bal.Available = 0
		}
		d := PayoutDue{TenantID: r.TenantID, TenantName: r.TenantName, TenantSlug: r.TenantSlug,
			PayoutType: payoutTypeOr(r.PayoutType), BankName: r.BankName, AccountNumber: r.Number,
			AccountName: r.Name, Due: bal.Available, Processing: bal.Pending}
		_ = s.db.GetContext(ctx, &d.DueTxCount, `
			SELECT COUNT(*) FROM tenant_ledger_entries
			WHERE tenant_id = $1 AND source_type IN ($2, $3) AND direction = 'credit' AND status = 'settled'
			  AND created_at < $4
			  AND created_at > COALESCE((SELECT MAX(period_end) FROM tenant_bpay_withdrawals
			                             WHERE tenant_id = $1 AND status = 'paid'), 'epoch')`,
			id, bpay.LedgerSourceBooking, bpay.LedgerSourceOrder, cutoff)
		switch {
		case r.AccountStat != StatusVerified:
			d.Hold, d.HoldReason = true, "Tujuan cair belum terverifikasi"
		case r.PendingNum != "":
			d.Hold, d.HoldReason = true, "Ganti nomor menunggu dicek"
		}
		out = append(out, d)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Due > out[j].Due })
	return out, nil
}

// MarkPayoutReq = admin menandai transfer ke tenant sudah dikirim.
type MarkPayoutReq struct {
	Kind        string `json:"kind"` // scheduled (siap cair) | manual (semua saldo, di luar jadwal)
	TransferRef string `json:"transfer_ref"`
	ProofURL    string `json:"proof_url"`
}

// MarkPayoutPaid mencatat pencairan yang SUDAH ditransfer admin.
func (s *Service) MarkPayoutPaid(ctx context.Context, tenantID uuid.UUID, by string, req MarkPayoutReq) (*Withdrawal, error) {
	cfg := bpay.Load(ctx, s.db)
	kind := PayoutKindScheduled
	if req.Kind == PayoutKindManual {
		kind = PayoutKindManual
	}
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, "bpay-withdraw:"+tenantID.String()); err != nil {
		return nil, err
	}
	var acc accountRow
	if err := tx.GetContext(ctx, &acc, `SELECT `+accountCols+` FROM tenant_bpay_accounts WHERE tenant_id = $1`, tenantID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, invalid("tenant belum mendaftar Bookinaja Pay")
		}
		return nil, err
	}
	if acc.Status != StatusVerified {
		return nil, invalid("tujuan cair tenant belum terverifikasi")
	}
	if acc.PendingNumber != "" {
		return nil, invalid("tenant sedang ganti nomor tujuan cair - verifikasi dulu")
	}
	now := time.Now()
	cutoff := cfg.SettleCutoff(now)
	periodEnd := cutoff
	if kind == PayoutKindManual {
		cutoff, periodEnd = now.Add(time.Second), now
	}
	bal, err := balanceWith(ctx, tx, tenantID, cutoff)
	if err != nil {
		return nil, err
	}
	amount := bal.Available
	if amount <= 0 {
		return nil, invalid("tidak ada saldo yang perlu dicairkan")
	}
	if amount < cfg.MinWithdraw {
		return nil, invalid(fmt.Sprintf("saldo Rp%s di bawah minimum pencairan Rp%s", rupiah(amount), rupiah(cfg.MinWithdraw)))
	}
	var id string
	if err := tx.GetContext(ctx, &id, `
		INSERT INTO tenant_bpay_withdrawals (tenant_id, amount, status, bank_name, bank_account_number,
			bank_account_name, processed_by, processed_at, transfer_ref, proof_url, kind, payout_type, period_end)
		VALUES ($1,$2,'paid',$3,$4,$5,$6,NOW(),$7,$8,$9,$10,$11) RETURNING id::text`,
		tenantID, amount, acc.BankName, acc.BankAccountNumber, acc.BankAccountName, by,
		strings.TrimSpace(req.TransferRef), strings.TrimSpace(req.ProofURL), kind, payoutTypeOr(acc.PayoutType), periodEnd); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO tenant_ledger_entries (tenant_id, source_type, source_id, source_ref, direction,
			gross_amount, platform_fee, provider_fee, net_amount, balance_after, status, dedupe_key, raw_payload)
		VALUES ($1, $2, $3, $4, 'debit', $5, 0, 0, $5, `+bpay.BalanceSQL("$1")+` - $5::bigint, 'settled', $6, $7::jsonb)`,
		tenantID, LedgerSourcePayout, id, strings.TrimSpace(req.TransferRef), amount, "bpay-payout:"+id,
		fmt.Sprintf(`{"bank":%q,"account":%q,"kind":%q}`, acc.BankName, acc.BankAccountNumber, kind)); err != nil {
		return nil, err
	}
	if err := audit(ctx, tx, tenantID, by, "payout.paid", map[string]any{"withdrawal_id": id, "amount": amount, "kind": kind}); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	s.notifyTenant(ctx, tenantID, "Dana sudah dikirim",
		fmt.Sprintf("Rp%s sudah dikirim ke %s •••%s a.n. %s.", rupiah(amount), acc.BankName, last4(acc.BankAccountNumber), MaskName(acc.BankAccountName)))
	return s.getWithdrawal(ctx, id)
}

// UndoPayout membatalkan pencairan yang salah ditandai (≤ 24 jam).
func (s *Service) UndoPayout(ctx context.Context, id, by string) error {
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var w struct {
		TenantID    string     `db:"tenant_id"`
		Status      string     `db:"status"`
		Amount      int64      `db:"amount"`
		ProcessedAt *time.Time `db:"processed_at"`
	}
	if err := tx.GetContext(ctx, &w, `SELECT tenant_id::text AS tenant_id, status, amount, processed_at
		FROM tenant_bpay_withdrawals WHERE id = $1 FOR UPDATE`, id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return invalid("pencairan tidak ditemukan")
		}
		return err
	}
	if w.Status != WStatusPaid || w.ProcessedAt == nil || time.Since(*w.ProcessedAt) > undoWindow {
		return invalid("hanya pencairan terkirim ≤ 24 jam yang bisa dibatalkan")
	}
	if _, err := tx.ExecContext(ctx, `UPDATE tenant_bpay_withdrawals SET status = 'cancelled', reason = 'dibatalkan admin', updated_at = NOW() WHERE id = $1`, id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE tenant_ledger_entries SET status = 'void', updated_at = NOW() WHERE dedupe_key = $1`, "bpay-payout:"+id); err != nil {
		return err
	}
	tid, _ := uuid.Parse(w.TenantID)
	if err := audit(ctx, tx, tid, by, "payout.undone", map[string]any{"withdrawal_id": id, "amount": w.Amount}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	// Tenant sempat dikabari "Dana sudah dikirim" - kabari juga pembatalannya.
	s.notifyTenant(ctx, tid, "Pencairan dibatalkan",
		fmt.Sprintf("Pencairan Rp%s dibatalkan (tidak jadi dikirim). Saldo dikembalikan dan ikut pencairan berikutnya.", rupiah(w.Amount)))
	return nil
}

// PayoutTransactions = rincian transaksi yang tercakup satu pencairan.
func (s *Service) PayoutTransactions(ctx context.Context, tenantID *uuid.UUID, id string) ([]LedgerItem, error) {
	var w struct {
		TenantID  string     `db:"tenant_id"`
		PeriodEnd *time.Time `db:"period_end"`
	}
	if err := s.db.GetContext(ctx, &w, `SELECT tenant_id::text AS tenant_id, period_end FROM tenant_bpay_withdrawals WHERE id = $1`, id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, invalid("pencairan tidak ditemukan")
		}
		return nil, err
	}
	if tenantID != nil && tenantID.String() != w.TenantID {
		return nil, invalid("pencairan tidak ditemukan")
	}
	if w.PeriodEnd == nil {
		return []LedgerItem{}, nil
	}
	items := []LedgerItem{}
	err := s.db.SelectContext(ctx, &items, `
		SELECT l.id::text AS id, l.source_type, l.source_id::text AS source_id, l.source_ref, l.direction,
			l.gross_amount, l.provider_fee, l.platform_fee, l.net_amount, l.status, l.payment_type, l.created_at,
			0::bigint AS refunded, `+ledgerLabelSQL+` AS label
		FROM tenant_ledger_entries l
		WHERE l.tenant_id = $1 AND l.source_type IN ($2, $3) AND l.direction = 'credit' AND l.status = 'settled'
		  AND l.created_at < $4
		  AND l.created_at >= COALESCE((SELECT MAX(p.period_end) FROM tenant_bpay_withdrawals p
		        WHERE p.tenant_id = $1 AND p.status = 'paid' AND p.period_end < $4), 'epoch')
		ORDER BY l.created_at`, w.TenantID, bpay.LedgerSourceBooking, bpay.LedgerSourceOrder, *w.PeriodEnd)
	return items, err
}

// ledgerLabelSQL = label baris ledger (booking/pesanan) - $2 booking, $3 order.
const ledgerLabelSQL = `COALESCE(CASE l.source_type
		WHEN $2 THEN (SELECT 'Booking · ' || COALESCE(c.name, '') FROM bookings b LEFT JOIN customers c ON c.id = b.customer_id WHERE b.id = l.source_id)
		WHEN $3 THEN (SELECT CASE WHEN so.table_label ~ '^[0-9]+$' THEN 'Meja ' || so.table_label || ' · '
			WHEN COALESCE(so.table_label, '') <> '' THEN so.table_label || ' · '
			WHEN so.channel = 'takeaway' THEN 'Bawa pulang · ' ELSE 'Pesanan · ' END || COALESCE(so.order_number, '')
			FROM sales_orders so WHERE so.id = l.source_id)
	END, 'Pembayaran')`

// ---- Buku kas & ringkasan platform ----

// CashbookDay = satu baris buku kas harian (WIB).
type CashbookDay struct {
	Date       string `json:"date"`    // YYYY-MM-DD
	QRISIn     int64  `json:"qris_in"` // uang masuk rekening (tagihan + kode unik) → cocokkan dgn mutasi
	TxCount    int64  `json:"tx_count"`
	PaidOut    int64  `json:"paid_out"`    // ditransfer ke tenant
	Revenue    int64  `json:"revenue"`     // fee 0,7% + kode unik
	QiosFee    int64  `json:"qios_fee"`    // perkiraan biaya QiosPay (dari Saldo Aktif)
	NetRevenue int64  `json:"net_revenue"` // revenue − qios_fee
}

type creditRow struct {
	CreatedAt time.Time `db:"created_at"`
	Gross     int64     `db:"gross_amount"`
	Fee       int64     `db:"platform_fee"`
	Unique    int64     `db:"unique_code"`
	Total     int64     `db:"total_amount"`
}

func (s *Service) credits(ctx context.Context, from, to time.Time) ([]creditRow, error) {
	rows := []creditRow{}
	err := s.db.SelectContext(ctx, &rows, `
		SELECT created_at, gross_amount, platform_fee,
			COALESCE(NULLIF(raw_payload->'data'->>'unique_code', '')::bigint, 0) AS unique_code,
			COALESCE(NULLIF(raw_payload->'data'->>'total_amount', '')::bigint, gross_amount) AS total_amount
		FROM tenant_ledger_entries
		WHERE source_type IN ($1, $2) AND direction = 'credit' AND status = 'settled'
		  AND created_at >= $3 AND created_at < $4`, bpay.LedgerSourceBooking, bpay.LedgerSourceOrder, from, to)
	return rows, err
}

// Cashbook = buku kas harian untuk bulan (YYYY-MM, WIB).
func (s *Service) Cashbook(ctx context.Context, month string) ([]CashbookDay, error) {
	start, err := time.ParseInLocation("2006-01", strings.TrimSpace(month), wib)
	if err != nil {
		n := time.Now().In(wib)
		start = time.Date(n.Year(), n.Month(), 1, 0, 0, 0, 0, wib)
	}
	end := start.AddDate(0, 1, 0)
	days := map[string]*CashbookDay{}
	day := func(t time.Time) *CashbookDay {
		k := t.In(wib).Format("2006-01-02")
		if days[k] == nil {
			days[k] = &CashbookDay{Date: k}
		}
		return days[k]
	}
	credits, err := s.credits(ctx, start, end)
	if err != nil {
		return nil, err
	}
	for _, c := range credits {
		d := day(c.CreatedAt)
		d.QRISIn += c.Total
		d.TxCount++
		d.Revenue += c.Fee + c.Unique
		d.QiosFee += qiospay.ServiceFee(c.Total)
	}
	var payouts []struct {
		At     time.Time `db:"processed_at"`
		Amount int64     `db:"amount"`
	}
	if err := s.db.SelectContext(ctx, &payouts, `SELECT processed_at, amount FROM tenant_bpay_withdrawals
		WHERE status = 'paid' AND processed_at >= $1 AND processed_at < $2`, start, end); err != nil {
		return nil, err
	}
	for _, p := range payouts {
		day(p.At).PaidOut += p.Amount
	}
	out := make([]CashbookDay, 0, len(days))
	for _, d := range days {
		d.NetRevenue = d.Revenue - d.QiosFee
		out = append(out, *d)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date > out[j].Date })
	return out, nil
}

// MoneyPosition = posisi uang di rekening penampung (sejak awal).
type MoneyPosition struct {
	InAccount       int64  `json:"in_account"`       // total masuk − total dicairkan
	OwedToTenants   int64  `json:"owed_to_tenants"`  // milik tenant, belum cair
	PlatformRevenue int64  `json:"platform_revenue"` // fee + kode unik (sejak awal)
	QiosFeeTotal    int64  `json:"qios_fee_total"`   // perkiraan biaya QiosPay (sejak awal)
	DueToday        int64  `json:"due_today"`        // pencairan hari ini
	DueTenants      int64  `json:"due_tenants"`
	RequestedTotal  int64  `json:"requested_total"`  // permintaan tarik tenant menunggu transfer
	RequestedCount  int64  `json:"requested_count"`
	AccountsPending int64  `json:"accounts_pending"` // tujuan cair menunggu verifikasi
	QiosBalance     *int64 `json:"qios_balance"`     // Saldo Aktif QiosPay (nil = tak terbaca)
	QiosDaysLeft    *int64 `json:"qios_days_left"`   // estimasi cukup berapa hari
	Deadline        string `json:"deadline"`         // batas cair hari ini
}

func (s *Service) MoneyPosition(ctx context.Context) (MoneyPosition, error) {
	var p MoneyPosition
	credits, err := s.credits(ctx, time.Unix(0, 0), time.Now().Add(time.Minute))
	if err != nil {
		return p, err
	}
	var totalIn, net int64
	var fee30 int64
	since30 := time.Now().AddDate(0, 0, -30)
	for _, c := range credits {
		totalIn += c.Total
		net += c.Gross - c.Fee
		p.PlatformRevenue += c.Fee + c.Unique
		f := qiospay.ServiceFee(c.Total)
		p.QiosFeeTotal += f
		if c.CreatedAt.After(since30) {
			fee30 += f
		}
	}
	var paidOut int64
	_ = s.db.GetContext(ctx, &paidOut, `SELECT COALESCE(SUM(net_amount),0) FROM tenant_ledger_entries
		WHERE source_type = $1 AND direction = 'debit' AND status = 'settled'`, LedgerSourcePayout)
	p.InAccount = totalIn - paidOut
	p.OwedToTenants = net - paidOut
	due, err := s.PayoutsDue(ctx)
	if err != nil {
		return p, err
	}
	for _, d := range due {
		if d.Due > 0 {
			p.DueToday += d.Due
			p.DueTenants++
		}
	}
	_ = s.db.QueryRowxContext(ctx, `SELECT COALESCE(SUM(amount),0), COUNT(*) FROM tenant_bpay_withdrawals
		WHERE status IN ('requested','approved')`).Scan(&p.RequestedTotal, &p.RequestedCount)
	_ = s.db.GetContext(ctx, &p.AccountsPending, `SELECT COUNT(*) FROM tenant_bpay_accounts
		WHERE status = 'submitted' OR pending_account_number <> ''`)
	if bal, ok := qiospay.Balance(ctx, nil); ok {
		p.QiosBalance = &bal
		if perDay := fee30 / 30; perDay > 0 {
			left := bal / perDay
			p.QiosDaysLeft = &left
		}
	}
	p.Deadline = "12.00 WIB"
	return p, nil
}

// StartPayoutReminder mengirim ringkasan pencairan ke grup ops tiap 08.00 WIB.
func (s *Service) StartPayoutReminder() {
	go func() {
		for {
			now := time.Now().In(wib)
			next := time.Date(now.Year(), now.Month(), now.Day(), 8, 0, 0, 0, wib)
			if !next.After(now) {
				next = next.AddDate(0, 0, 1)
			}
			time.Sleep(time.Until(next))
			s.sendPayoutReminder(context.Background())
		}
	}()
}

func (s *Service) sendPayoutReminder(ctx context.Context) {
	due, err := s.PayoutsDue(ctx)
	if err != nil {
		log.Printf("[BPAY] reminder: %v", err)
		return
	}
	var b strings.Builder
	var total int64
	ready := []PayoutDue{}
	for _, d := range due {
		if d.Due <= 0 {
			continue
		}
		total += d.Due
		if d.Hold {
			fmt.Fprintf(&b, "\n• ⚠️ %s · Rp%s - DITAHAN: %s", d.TenantName, rupiah(d.Due), d.HoldReason)
			continue
		}
		ready = append(ready, d)
		fmt.Fprintf(&b, "\n• %s · Rp%s", d.TenantName, rupiah(d.Due))
	}
	if total == 0 {
		return
	}
	msg := fmt.Sprintf("💸 *Pencairan hari ini · batas 12.00*\nTotal Rp%s · %d siap transfer%s\n\nData transfer menyusul per tenant (tinggal salin ke m-banking). Setelah transfer, tandai di panel:\n%s",
		rupiah(total), len(ready), b.String(), adminLink(uuid.Nil))
	if bal, ok := qiospay.Balance(ctx, nil); ok && bal < 15000 {
		msg += fmt.Sprintf("\n\n⚠️ Saldo Aktif QiosPay tinggal Rp%s - top up agar QRIS tetap bisa dibuat.", rupiah(bal))
	}
	msgs := []string{msg + "\n" + time.Now().In(wib).Format("02/01 15.04")}
	// Satu pesan per tenant: tiap baris bisa disalin langsung (nomor & nominal
	// polos tanpa titik) - tujuan cair sudah terverifikasi saat aktivasi.
	date := time.Now().In(wib).Format("02/01")
	for _, d := range ready {
		msgs = append(msgs, fmt.Sprintf("🏦 *%s* · %s\n%s\n%s\n%d\nBerita: Bookinaja %s %s",
			d.BankName, d.TenantName, d.AccountNumber, d.AccountName, d.Due, date, d.TenantSlug))
	}
	opsnotify.NotifyMany(opsnotify.EventBookinajaPay, msgs)
}

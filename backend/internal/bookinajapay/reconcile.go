package bookinajapay

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/helwiza/backend/internal/platform/platformmidtrans"
	"github.com/helwiza/backend/internal/platform/qiospay"
)

// Rekonsiliasi: cocokkan transaksi QRIS Bookinaja Pay kita dgn status di
// Midtrans (Status API). Lunas di Midtrans tapi belum tercatat (webhook
// terlewat) → status dari Midtrans diproses ulang lewat pipeline webhook yg
// sama (verifikasi signature + idempoten). Selisih nominal ditandai.

// NotificationHandler = midtrans.Service.HandleNotification (diinjeksi di main
// agar paket ini tak bergantung langsung ke paket midtrans).
type NotificationHandler func(ctx context.Context, payload map[string]any) error

func (s *Service) SetNotificationHandler(fn NotificationHandler) { s.notify = fn }

// QiosPayHandler = midtrans.Service.HandleQiosPayNotification (cek ulang status
// ke API QiosPay lalu settle lewat pipeline yg sama, idempoten).
type QiosPayHandler func(ctx context.Context, event string, payload map[string]any) error

func (s *Service) SetQiosPayHandler(fn QiosPayHandler) { s.notifyQios = fn }

type ReconcileItem struct {
	OrderID        string `json:"order_id"`
	TenantName     string `json:"tenant_name"`
	Kind           string `json:"kind"` // booking | order
	OurStatus      string `json:"our_status"`
	MidtransStatus string `json:"midtrans_status"`
	Amount         int64  `json:"amount"`
	MidtransAmount int64  `json:"midtrans_amount"`
	LedgerGross    int64  `json:"ledger_gross"`
	Result         string `json:"result"` // ok | recovered | mismatch | unpaid | not_found | error
	Note           string `json:"note,omitempty"`
}

type ReconcileReport struct {
	RanAt     time.Time       `json:"ran_at"`
	Days      int             `json:"days"`
	Checked   int             `json:"checked"`
	OK        int             `json:"ok"`
	Recovered int             `json:"recovered"`
	Mismatch  int             `json:"mismatch"`
	Errors    int             `json:"errors"`
	Items     []ReconcileItem `json:"items"`
}

type attemptRow struct {
	OrderID    string `db:"gateway_order_id"`
	Kind       string `db:"kind"`
	Status     string `db:"status"`
	Amount     int64  `db:"amount"`
	TenantName string `db:"tenant_name"`
}

var (
	lastReportMu sync.Mutex
	lastReport   *ReconcileReport
)

// LastReconcile = laporan terakhir (otomatis/manual) untuk admin panel.
func LastReconcile() *ReconcileReport {
	lastReportMu.Lock()
	defer lastReportMu.Unlock()
	return lastReport
}

func (s *Service) Reconcile(ctx context.Context, days int) (ReconcileReport, error) {
	if days <= 0 || days > 31 {
		days = 3
	}
	rep := ReconcileReport{RanAt: time.Now().UTC(), Days: days, Items: []ReconcileItem{}}
	rows := []attemptRow{}
	if err := s.db.SelectContext(ctx, &rows, `
		SELECT a.gateway_order_id, 'booking' AS kind, a.status, a.amount::bigint AS amount, t.name AS tenant_name
		FROM booking_payment_attempts a JOIN tenants t ON t.id = a.tenant_id
		WHERE a.method_code = $1 AND a.gateway_order_id <> '' AND a.created_at > NOW() - make_interval(days => $2)
		UNION ALL
		SELECT a.gateway_order_id, 'order' AS kind, a.status, a.amount::bigint AS amount, t.name AS tenant_name
		FROM sales_order_payment_attempts a JOIN tenants t ON t.id = a.tenant_id
		WHERE a.method_code = $1 AND a.gateway_order_id <> '' AND a.created_at > NOW() - make_interval(days => $2)
		ORDER BY 1`, bpay.Method, days); err != nil {
		return rep, err
	}
	creds := platformmidtrans.AllCreds(ctx, s.db)
	for _, r := range rows {
		item := ReconcileItem{OrderID: r.OrderID, Kind: r.Kind, OurStatus: r.Status, Amount: r.Amount, TenantName: r.TenantName}
		rep.Checked++
		// QiosPay dulu (provider default); tak dikenal di sana → coba Midtrans
		// (transaksi lama / provider midtrans).
		if qiospay.Configured() {
			inv, qerr := qiospay.GetInvoice(ctx, nil, r.OrderID)
			// Gangguan sesaat (timeout/jaringan) → coba ulang sekali sebelum
			// dianggap gagal.
			if qerr != nil && !errors.Is(qerr, qiospay.ErrNotFound) && ctx.Err() == nil {
				select {
				case <-ctx.Done():
				case <-time.After(3 * time.Second):
					inv, qerr = qiospay.GetInvoice(ctx, nil, r.OrderID)
				}
			}
			if qerr == nil {
				s.reconcileQiosPay(ctx, &rep, item, inv)
				continue
			}
			if !errors.Is(qerr, qiospay.ErrNotFound) {
				item.Result, item.Note = "error", qerr.Error()
				rep.Errors++
				rep.Items = append(rep.Items, item)
				continue
			}
		}
		status, payload, err := fetchStatus(ctx, creds, r.OrderID)
		if err != nil {
			item.Result, item.Note = "error", err.Error()
			rep.Errors++
			rep.Items = append(rep.Items, item)
			continue
		}
		if payload == nil {
			item.Result = "not_found"
			rep.Items = append(rep.Items, item)
			continue
		}
		item.MidtransStatus = status
		item.MidtransAmount = parseAmount(payload["gross_amount"])
		_ = s.db.GetContext(ctx, &item.LedgerGross, `SELECT COALESCE(SUM(gross_amount),0) FROM tenant_ledger_entries
			WHERE source_ref = $1 AND source_type LIKE 'bpay_%' AND direction = 'credit' AND status = 'settled'`, r.OrderID)

		paidAtMidtrans := status == "settlement" || status == "capture"
		switch {
		case !paidAtMidtrans:
			item.Result = "unpaid"
		case item.LedgerGross == 0:
			// Webhook terlewat → proses ulang status dari Midtrans.
			if s.notify == nil {
				item.Result, item.Note = "error", "handler notifikasi belum terpasang"
				rep.Errors++
			} else if err := s.notify(ctx, payload); err != nil {
				item.Result, item.Note = "error", "gagal memproses ulang: "+err.Error()
				rep.Errors++
			} else {
				item.Result = "recovered"
				rep.Recovered++
				_ = s.db.GetContext(ctx, &item.LedgerGross, `SELECT COALESCE(SUM(gross_amount),0) FROM tenant_ledger_entries
					WHERE source_ref = $1 AND source_type LIKE 'bpay_%' AND direction = 'credit' AND status = 'settled'`, r.OrderID)
			}
		case item.LedgerGross != item.MidtransAmount:
			item.Result = "mismatch"
			item.Note = fmt.Sprintf("ledger %d vs Midtrans %d", item.LedgerGross, item.MidtransAmount)
			rep.Mismatch++
		default:
			item.Result = "ok"
			rep.OK++
		}
		if item.Result != "unpaid" && item.Result != "not_found" {
			rep.Items = append(rep.Items, item)
		}
	}
	lastReportMu.Lock()
	lastReport = &rep
	lastReportMu.Unlock()
	return rep, nil
}

func (s *Service) ledgerGross(ctx context.Context, orderID string) int64 {
	var v int64
	_ = s.db.GetContext(ctx, &v, `SELECT COALESCE(SUM(gross_amount),0) FROM tenant_ledger_entries
		WHERE source_ref = $1 AND source_type LIKE 'bpay_%' AND direction = 'credit' AND status = 'settled'`, orderID)
	return v
}

// reconcileQiosPay: ledger mencatat nominal tagihan (inv.Amount, tanpa kode
// unik) → dibandingkan dgn Amount, bukan TotalAmount.
func (s *Service) reconcileQiosPay(ctx context.Context, rep *ReconcileReport, item ReconcileItem, inv qiospay.Invoice) {
	item.MidtransStatus = "qiospay:" + strings.ToLower(inv.Status)
	item.MidtransAmount = inv.Amount
	item.LedgerGross = s.ledgerGross(ctx, item.OrderID)
	switch {
	case !strings.EqualFold(inv.Status, "paid"):
		return // unpaid: tak dilaporkan
	case item.LedgerGross == 0:
		payload := map[string]any{"event": "invoice.paid", "data": map[string]any{
			"id": inv.ID, "ref_id": item.OrderID, "status": inv.Status, "amount": inv.Amount,
			"unique_code": inv.UniqueCode, "total_amount": inv.TotalAmount, "paid_at": inv.PaidAt,
			"source": "reconcile",
		}}
		if s.notifyQios == nil {
			item.Result, item.Note = "error", "handler QiosPay belum terpasang"
			rep.Errors++
		} else if err := s.notifyQios(ctx, "invoice.paid", payload); err != nil {
			item.Result, item.Note = "error", "gagal memproses ulang: "+err.Error()
			rep.Errors++
		} else {
			item.Result = "recovered"
			rep.Recovered++
			item.LedgerGross = s.ledgerGross(ctx, item.OrderID)
		}
	case item.LedgerGross != inv.Amount:
		item.Result = "mismatch"
		item.Note = fmt.Sprintf("ledger %d vs QiosPay %d", item.LedgerGross, inv.Amount)
		rep.Mismatch++
	default:
		item.Result = "ok"
		rep.OK++
	}
	rep.Items = append(rep.Items, item)
}

// fetchStatus mencoba tiap akun platform (sandbox/production) sampai order
// dikenali. payload nil = tak ditemukan di akun mana pun.
func fetchStatus(ctx context.Context, creds []platformmidtrans.Creds, orderID string) (string, map[string]any, error) {
	client := &http.Client{Timeout: 15 * time.Second}
	var lastErr error
	for _, c := range creds {
		base := "https://api.sandbox.midtrans.com"
		if strings.EqualFold(c.Environment, "production") {
			base = "https://api.midtrans.com"
		}
		req, _ := http.NewRequestWithContext(ctx, http.MethodGet, base+"/v2/"+orderID+"/status", nil)
		req.SetBasicAuth(c.ServerKey, "")
		req.Header.Set("Accept", "application/json")
		resp, err := client.Do(req)
		if err != nil {
			lastErr = err
			continue
		}
		raw, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		var out map[string]any
		if err := json.Unmarshal(raw, &out); err != nil {
			lastErr = fmt.Errorf("respons Midtrans tak terbaca (http %d)", resp.StatusCode)
			continue
		}
		code := fmt.Sprint(out["status_code"])
		if code == "404" || code == "401" {
			continue // bukan di akun ini
		}
		return strings.ToLower(fmt.Sprint(out["transaction_status"])), out, nil
	}
	return "", nil, lastErr
}

func parseAmount(v any) int64 {
	var f float64
	_, _ = fmt.Sscanf(fmt.Sprint(v), "%f", &f)
	return int64(f + 0.5)
}

// StartAutoReconcile menjalankan rekonsiliasi berkala. Tetap jalan walau
// program dimatikan: QR yang terlanjur tampil masih bisa dibayar pelanggan,
// dan pembayaran yang webhook-nya hilang harus tetap terpulihkan. Tanpa
// attempt QRIS beberapa hari terakhir, putaran ini tak memanggil QiosPay.
func (s *Service) StartAutoReconcile(every time.Duration) {
	go func() {
		t := time.NewTicker(every)
		defer t.Stop()
		for range t.C {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
			{
				rep, err := s.Reconcile(ctx, 2)
				if err != nil {
					log.Printf("[BPAY RECONCILE] gagal: %v", err)
				} else {
					trackErrorStreak(rep)
				}
				if err == nil && (rep.Recovered > 0 || rep.Mismatch > 0 || rep.Errors > 0) {
					log.Printf("[BPAY RECONCILE] checked=%d recovered=%d mismatch=%d errors=%d",
						rep.Checked, rep.Recovered, rep.Mismatch, rep.Errors)
					alertReconcile(rep)
				}
			}
			cancel()
		}
	}()
}

// alertReconcile: kabari grup ops bila ada transaksi yg dipulihkan (webhook
// terlewat), nominal tak cocok, atau gagal diproses - sekali per order.
var alerted = map[string]time.Time{}

// errorStreak = berapa putaran berturut-turut sebuah order gagal dicek
// (koneksi ke provider). Gangguan sesaat tak perlu dikabarkan; baru alert
// bila gagal ≥ errorAlertAfter putaran beruntun.
var errorStreak = map[string]int{}

const errorAlertAfter = 2

// trackErrorStreak memperbarui hitungan: order yg kali ini gagal +1, yang
// lain (berhasil dicek / tak lagi masuk jendela) direset.
func trackErrorStreak(rep ReconcileReport) {
	next := map[string]int{}
	for _, it := range rep.Items {
		if it.Result == "error" {
			next[it.OrderID] = errorStreak[it.OrderID] + 1
		}
	}
	errorStreak = next
}

func alertReconcile(rep ReconcileReport) {
	var b strings.Builder
	now := time.Now()
	for k, t := range alerted {
		if now.Sub(t) > 72*time.Hour {
			delete(alerted, k)
		}
	}
	for _, it := range rep.Items {
		if it.Result != "recovered" && it.Result != "mismatch" && it.Result != "error" {
			continue
		}
		if it.Result == "error" && errorStreak[it.OrderID] < errorAlertAfter {
			continue
		}
		key := it.OrderID + ":" + it.Result
		if _, ok := alerted[key]; ok {
			continue
		}
		alerted[key] = now
		label := map[string]string{"recovered": "✅ dipulihkan", "mismatch": "⚠️ nominal beda", "error": "❌ gagal"}[it.Result]
		fmt.Fprintf(&b, "\n• %s · %s · Rp%s %s", label, it.TenantName, rupiah(it.Amount), it.OrderID)
		if it.Note != "" {
			fmt.Fprintf(&b, " (%s)", it.Note)
		}
	}
	if b.Len() == 0 {
		return
	}
	notifyOps("🔎 *Rekonsiliasi QRIS*" + b.String())
}

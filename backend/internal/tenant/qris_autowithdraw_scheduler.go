package tenant

import (
	"context"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/helwiza/backend/internal/platform/fonnte"
)

const (
	autoWithdrawTick = 1 * time.Hour
	// Target WA grup ops. Utamakan env khusus payout; bila kosong, pakai grup
	// rekonsiliasi QRIS yang sudah dipakai (satu grup operasional).
	autoWithdrawOpsTarget = "FONNTE_QRIS_PAYOUT_OPS_TARGET"
	reconciliationTarget  = "FONNTE_PAYMENT_RECONCILIATION_TARGET"
)

// waSender mengabstraksi pengiriman WhatsApp agar scheduler mudah diuji.
type waSender interface {
	Send(target, message string) (bool, error)
}

type fonnteWASender struct{}

func (fonnteWASender) Send(target, message string) (bool, error) {
	return fonnte.SendMessage(target, message)
}

// AutoWithdrawScheduler menjalankan auto-tarik saldo terjadwal: membuat
// pengajuan penarikan (pending) untuk tenant yang jatuh tempo, lalu mengirim
// satu rekap WhatsApp ke grup operasional agar tim mengeksekusi transfer.
type AutoWithdrawScheduler struct {
	repo      *Repository
	sender    waSender
	opsTarget string
	stopChan  chan struct{}
}

func NewAutoWithdrawScheduler(repo *Repository) *AutoWithdrawScheduler {
	target := strings.TrimSpace(os.Getenv(autoWithdrawOpsTarget))
	if target == "" {
		target = strings.TrimSpace(os.Getenv(reconciliationTarget))
	}
	return &AutoWithdrawScheduler{
		repo:      repo,
		sender:    fonnteWASender{},
		opsTarget: target,
		stopChan:  make(chan struct{}),
	}
}

func (s *AutoWithdrawScheduler) Start() {
	go func() {
		ticker := time.NewTicker(autoWithdrawTick)
		defer ticker.Stop()
		s.runOnce(context.Background())
		for {
			select {
			case <-ticker.C:
				s.runOnce(context.Background())
			case <-s.stopChan:
				return
			}
		}
	}()
}

func (s *AutoWithdrawScheduler) Stop() { close(s.stopChan) }

func (s *AutoWithdrawScheduler) runOnce(ctx context.Context) {
	due, err := s.repo.ListDueAutoWithdraw(ctx)
	if err != nil {
		log.Printf("autowithdraw: list due gagal: %v", err)
		return
	}
	if len(due) == 0 {
		return
	}
	created := make([]AutoCreatedWithdrawal, 0, len(due))
	for _, d := range due {
		w, err := s.repo.TryAutoWithdraw(ctx, d.TenantID, d.MinAmount)
		if err != nil {
			log.Printf("autowithdraw: tenant %s gagal: %v", d.TenantID, err)
			// tetap majukan jadwal agar tidak mengulang tiap tick pada error transien.
		}
		if adv := s.repo.AdvanceAutoWithdrawSchedule(ctx, d.TenantID, d.IntervalDays); adv != nil {
			log.Printf("autowithdraw: advance jadwal %s gagal: %v", d.TenantID, adv)
		}
		if w != nil {
			created = append(created, AutoCreatedWithdrawal{Withdrawal: *w, TenantName: d.TenantName})
		}
	}
	if len(created) == 0 || s.opsTarget == "" {
		return
	}
	if _, err := s.sender.Send(s.opsTarget, buildPayoutDigest(created)); err != nil {
		log.Printf("autowithdraw: kirim WA ops gagal: %v", err)
	}
}

// buildPayoutDigest menyusun pesan rekap payout terjadwal untuk grup ops.
func buildPayoutDigest(items []AutoCreatedWithdrawal) string {
	var b strings.Builder
	b.WriteString("🔔 *Jadwal Payout QRIS Bookinaja*\n")
	b.WriteString(time.Now().Format("02 Jan 2006 15:04") + "\n")
	b.WriteString(fmt.Sprintf("%d pengajuan penarikan otomatis dibuat:\n\n", len(items)))
	var total int64
	for _, it := range items {
		w := it.Withdrawal
		total += w.Amount
		b.WriteString(fmt.Sprintf("• %s — Rp%s\n  %s · %s a.n %s\n",
			it.TenantName, formatRupiahDot(w.Amount), w.BankName, w.AccountNumber, w.AccountName))
	}
	b.WriteString(fmt.Sprintf("\nTotal: Rp%s\n", formatRupiahDot(total)))
	b.WriteString("Proses transfer & Tandai Payout di admin.")
	return b.String()
}

// formatRupiahDot memformat angka dengan pemisah ribuan titik.
func formatRupiahDot(v int64) string {
	neg := v < 0
	if neg {
		v = -v
	}
	digits := fmt.Sprintf("%d", v)
	var b strings.Builder
	for i, c := range digits {
		if i > 0 && (len(digits)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(c)
	}
	if neg {
		return "-" + b.String()
	}
	return b.String()
}

// Package qrisnotify mengirim notifikasi Fonnte untuk pengajuan rekonsiliasi
// QRIS Bookinaja melalui outbox agar dapat di-retry dan idempoten. Pengiriman
// selalu dilakukan setelah transaksi pembayaran customer commit, dan kegagalan
// Fonnte tidak pernah membatalkan pembayaran.
package qrisnotify

import (
	"context"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/fonnte"
	"github.com/jmoiron/sqlx"
)

const (
	maxAttempts     = 6
	dispatchTick    = 2 * time.Minute
	dispatchBatch   = 20
	targetEnv       = "FONNTE_PAYMENT_RECONCILIATION_TARGET"
	adminURLEnv     = "PLATFORM_ADMIN_URL"
	defaultAdminURL = "https://admin.bookinaja.com"
)

// Sender mengabstraksi pengiriman WhatsApp agar mudah diuji.
type Sender interface {
	Send(target, message string) (bool, error)
}

// FonnteSender adalah adapter produksi ke paket fonnte.
type FonnteSender struct{}

func (FonnteSender) Send(target, message string) (bool, error) {
	return fonnte.SendMessage(target, message)
}

type Service struct {
	db       *sqlx.DB
	sender   Sender
	stopChan chan struct{}
}

func NewService(db *sqlx.DB, sender Sender) *Service {
	if sender == nil {
		sender = FonnteSender{}
	}
	return &Service{db: db, sender: sender, stopChan: make(chan struct{})}
}

// ReconciliationNotice adalah data untuk menyusun pesan pengajuan.
type ReconciliationNotice struct {
	ReconciliationID uuid.UUID
	AttemptID        uuid.UUID
	TenantID         uuid.UUID
	CustomerID       *uuid.UUID
	Amount           int64
	Reference        string
	SourceType       string // booking | sales_order
	SourceCode       string
	SubmittedAt      time.Time
}

type SubscriptionNotice struct {
	OrderID     string
	TenantID    uuid.UUID
	Plan        string
	Interval    string
	Amount      int64
	ProofURL    string
	Note        string
	SubmittedAt time.Time
}

// EnqueueReconciliation menyusun pesan dan menuliskannya ke outbox dalam exec
// yang sama dengan pembuatan rekonsiliasi (idempoten via dedupe_key).
func (s *Service) EnqueueReconciliation(ctx context.Context, exec sqlx.ExtContext, n ReconciliationNotice) error {
	tenantName := lookupName(ctx, exec, "tenants", n.TenantID)
	customerName := "Customer"
	if n.CustomerID != nil && *n.CustomerID != uuid.Nil {
		if name := lookupName(ctx, exec, "customers", *n.CustomerID); name != "" {
			customerName = name
		}
	}
	message := buildMessage(n, tenantName, customerName)
	dedupe := "qris-reconciliation-submitted:" + n.AttemptID.String()
	_, err := exec.ExecContext(ctx, `
		INSERT INTO qris_notification_outbox (id, dedupe_key, target, message, status, next_attempt_at)
		VALUES ($1, $2, $3, $4, 'pending', NOW())
		ON CONFLICT (dedupe_key) DO NOTHING`,
		uuid.New(), dedupe, resolveTarget(), message)
	return err
}

// EnqueueSubscription menyimpan notifikasi pembayaran langganan manual ke
// outbox yang sama agar pengiriman Fonnte retryable dan idempoten.
func (s *Service) EnqueueSubscription(ctx context.Context, exec sqlx.ExtContext, n SubscriptionNotice) error {
	tenantName := lookupName(ctx, exec, "tenants", n.TenantID)
	message := buildSubscriptionMessage(n, tenantName)
	dedupe := "subscription-payment-submitted:" + strings.TrimSpace(n.OrderID)
	_, err := exec.ExecContext(ctx, `
		INSERT INTO qris_notification_outbox (id, dedupe_key, target, message, status, next_attempt_at)
		VALUES ($1, $2, $3, $4, 'pending', NOW())
		ON CONFLICT (dedupe_key) DO NOTHING`,
		uuid.New(), dedupe, resolveTarget(), message)
	return err
}

// DispatchDue mengirim outbox yang jatuh tempo. Aman dipanggil berulang.
func (s *Service) DispatchDue(ctx context.Context) {
	type row struct {
		ID       uuid.UUID `db:"id"`
		Target   string    `db:"target"`
		Message  string    `db:"message"`
		Attempts int       `db:"attempts"`
	}
	var rows []row
	if err := s.db.SelectContext(ctx, &rows, `
		SELECT id, target, message, attempts
		FROM qris_notification_outbox
		WHERE status = 'pending' AND next_attempt_at <= NOW()
		ORDER BY next_attempt_at ASC
		LIMIT $1`, dispatchBatch); err != nil {
		log.Printf("[QRISNOTIFY] query outbox failed: %v", err)
		return
	}
	for _, r := range rows {
		target := strings.TrimSpace(r.Target)
		if target == "" {
			target = resolveTarget()
		}
		if target == "" {
			s.markRetry(ctx, r.ID, r.Attempts+1, "target FONNTE_PAYMENT_RECONCILIATION_TARGET belum dikonfigurasi")
			continue
		}
		ok, err := s.sender.Send(target, r.Message)
		if err != nil || !ok {
			reason := "pengiriman gagal"
			if err != nil {
				reason = err.Error()
			}
			s.markRetry(ctx, r.ID, r.Attempts+1, reason)
			continue
		}
		if _, err := s.db.ExecContext(ctx, `UPDATE qris_notification_outbox SET status='sent', sent_at=NOW(), updated_at=NOW() WHERE id=$1`, r.ID); err != nil {
			log.Printf("[QRISNOTIFY] mark sent failed: %v", err)
		}
	}
}

func (s *Service) markRetry(ctx context.Context, id uuid.UUID, attempts int, reason string) {
	status := "pending"
	if attempts >= maxAttempts {
		status = "failed"
		log.Printf("[QRISNOTIFY] outbox %s gagal permanen setelah %d percobaan: %s", id, attempts, reason)
	}
	// Backoff eksponensial sederhana: 2^attempts menit, dibatasi 30 menit.
	backoff := time.Duration(1<<uint(min(attempts, 5))) * time.Minute
	if backoff > 30*time.Minute {
		backoff = 30 * time.Minute
	}
	if _, err := s.db.ExecContext(ctx, `
		UPDATE qris_notification_outbox
		SET status=$2, attempts=$3, last_error=$4, next_attempt_at=NOW() + $5::interval, updated_at=NOW()
		WHERE id=$1`, id, status, attempts, reason, fmt.Sprintf("%d seconds", int(backoff.Seconds()))); err != nil {
		log.Printf("[QRISNOTIFY] mark retry failed: %v", err)
	}
}

// Start menjalankan loop retry latar belakang.
func (s *Service) Start() {
	go func() {
		ticker := time.NewTicker(dispatchTick)
		defer ticker.Stop()
		s.DispatchDue(context.Background())
		for {
			select {
			case <-ticker.C:
				s.DispatchDue(context.Background())
			case <-s.stopChan:
				return
			}
		}
	}()
}

func (s *Service) Stop() { close(s.stopChan) }

func lookupName(ctx context.Context, exec sqlx.ExtContext, table string, id uuid.UUID) string {
	var name string
	// #nosec G202 -- table adalah literal internal ('tenants'/'customers'), bukan input.
	if err := sqlx.GetContext(ctx, exec, &name, "SELECT COALESCE(name,'') FROM "+table+" WHERE id=$1", id); err != nil {
		return ""
	}
	return strings.TrimSpace(name)
}

func buildMessage(n ReconciliationNotice, tenantName, customerName string) string {
	source := strings.TrimSpace(n.SourceCode)
	if source == "" {
		source = strings.TrimSpace(n.Reference)
	}
	kind := "Order"
	if n.SourceType == "booking" {
		kind = "Booking"
	}
	return strings.Join([]string{
		"🟡 QRIS BOOKINAJA PERLU DIVERIFIKASI",
		"",
		"Tenant: " + fallback(tenantName, "-"),
		"Customer: " + fallback(customerName, "-"),
		"Nominal: " + formatRupiah(n.Amount),
		"Referensi: " + fallback(n.Reference, "-"),
		"Sumber: " + kind + " " + fallback(source, "-"),
		"Waktu: " + formatWIB(n.SubmittedAt),
		"",
		"Buka: " + detailURL(n.ReconciliationID),
	}, "\n")
}

func buildSubscriptionMessage(n SubscriptionNotice, tenantName string) string {
	lines := []string{
		"🟡 LANGGANAN PERLU DIVERIFIKASI",
		"",
		"Tenant: " + fallback(tenantName, "-"),
		"Paket: " + strings.ToUpper(fallback(n.Plan, "-")) + " · " + fallback(n.Interval, "-"),
		"Nominal: " + formatRupiah(n.Amount),
		"Order: " + fallback(n.OrderID, "-"),
		"Waktu: " + formatWIB(n.SubmittedAt),
	}
	if strings.TrimSpace(n.Note) != "" {
		lines = append(lines, "Catatan: "+strings.TrimSpace(n.Note))
	}
	if strings.TrimSpace(n.ProofURL) != "" {
		lines = append(lines, "Bukti: "+strings.TrimSpace(n.ProofURL))
	}
	lines = append(lines, "", "Buka: "+subscriptionPaymentsURL())
	return strings.Join(lines, "\n")
}

func subscriptionPaymentsURL() string {
	base := strings.TrimRight(strings.TrimSpace(os.Getenv(adminURLEnv)), "/")
	if base == "" {
		base = defaultAdminURL
	}
	return base + "/subscription-payments"
}

func detailURL(id uuid.UUID) string {
	base := strings.TrimRight(strings.TrimSpace(os.Getenv(adminURLEnv)), "/")
	if base == "" {
		base = defaultAdminURL
	}
	return base + "/reconciliation?id=" + id.String()
}

func resolveTarget() string { return strings.TrimSpace(os.Getenv(targetEnv)) }

func fallback(v, def string) string {
	if strings.TrimSpace(v) == "" {
		return def
	}
	return v
}

func formatWIB(t time.Time) string {
	if t.IsZero() {
		t = time.Now()
	}
	loc, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		loc = time.FixedZone("WIB", 7*3600)
	}
	return t.In(loc).Format("02 Jan 2006 15:04") + " WIB"
}

func formatRupiah(amount int64) string {
	neg := amount < 0
	if neg {
		amount = -amount
	}
	digits := fmt.Sprintf("%d", amount)
	var b strings.Builder
	for i, c := range digits {
		if i > 0 && (len(digits)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(c)
	}
	out := "Rp" + b.String()
	if neg {
		out = "-" + out
	}
	return out
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

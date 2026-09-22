package billing

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/qrisnotify"
	"github.com/helwiza/backend/internal/platform/qrissettings"
	platformrealtime "github.com/helwiza/backend/internal/platform/realtime"
	"github.com/helwiza/backend/internal/platform/subsettings"
)

// SubscriptionPaymentOptions merangkum metode bayar langganan yang tersedia
// untuk UI tenant, termasuk peringatan gateway sandbox & aset QRIS platform.
type SubscriptionPaymentOptions struct {
	ManualQRISEnabled bool   `json:"manual_qris_enabled"`
	GatewayEnabled    bool   `json:"gateway_enabled"`
	GatewayIsSandbox  bool   `json:"gateway_is_sandbox"`
	GatewayProvider   string `json:"gateway_provider"`
	QRISImageURL      string `json:"qris_image_url"`
	QRISMerchant      string `json:"qris_merchant"`
}

func (s *Service) SubscriptionPaymentOptions(ctx context.Context) (SubscriptionPaymentOptions, error) {
	cfg, err := subsettings.Get(ctx, s.db)
	if err != nil {
		return SubscriptionPaymentOptions{}, err
	}
	out := SubscriptionPaymentOptions{
		ManualQRISEnabled: cfg.ManualQRISEnabled,
		GatewayEnabled:    cfg.GatewayEnabled,
		GatewayIsSandbox:  cfg.GatewayIsSandbox,
		GatewayProvider:   ActiveGateway(ctx, s.db),
	}
	if cfg.ManualQRISEnabled {
		if qs, qErr := qrissettings.Get(ctx, s.db); qErr == nil {
			out.QRISImageURL = qs.ImageURL
			out.QRISMerchant = qs.MerchantName
		}
	}
	return out, nil
}

// ManualSubscriptionRes = detail tagihan langganan manual untuk ditampilkan ke
// tenant (bayar ke QRIS platform, lalu unggah bukti).
type ManualSubscriptionRes struct {
	OrderID      string `json:"order_id"`
	Amount       int64  `json:"amount"`
	Currency     string `json:"currency"`
	Plan         string `json:"plan"`
	Interval     string `json:"interval"`
	DisplayLabel string `json:"display_label"`
	QRISImageURL string `json:"qris_image_url"`
	QRISMerchant string `json:"qris_merchant"`
}

// StartManualSubscription membuat billing order jalur manual (pending) dan
// mengembalikan instruksi bayar QRIS. Aktivasi menunggu verifikasi admin.
func (s *Service) StartManualSubscription(ctx context.Context, tenantID uuid.UUID, tenantSlug, plan, interval string) (ManualSubscriptionRes, error) {
	plan = strings.ToLower(strings.TrimSpace(plan))
	interval = strings.ToLower(strings.TrimSpace(interval))

	cfg, err := subsettings.Get(ctx, s.db)
	if err != nil {
		return ManualSubscriptionRes{}, err
	}
	if !cfg.ManualQRISEnabled {
		return ManualSubscriptionRes{}, errors.New("pembayaran langganan via QRIS Bookinaja sedang tidak aktif")
	}
	qs, err := qrissettings.Get(ctx, s.db)
	if err != nil {
		return ManualSubscriptionRes{}, err
	}
	if strings.TrimSpace(qs.ImageURL) == "" {
		return ManualSubscriptionRes{}, errors.New("QRIS Bookinaja belum dikonfigurasi platform")
	}

	amount, display, err := s.priceFor(ctx, plan, interval)
	if err != nil {
		return ManualSubscriptionRes{}, err
	}

	orderID := fmt.Sprintf("sub-%s-%d", tenantSlug, time.Now().UnixNano())
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO billing_orders (tenant_id, order_id, plan, billing_interval, amount, currency, status, payment_method, midtrans_raw, updated_at)
		VALUES ($1, $2, $3, $4, $5, 'IDR', 'pending', 'manual_qris', '{}'::jsonb, NOW())`,
		tenantID, orderID, plan, interval, amount)
	if err != nil {
		return ManualSubscriptionRes{}, err
	}

	return ManualSubscriptionRes{
		OrderID:      orderID,
		Amount:       amount,
		Currency:     "IDR",
		Plan:         plan,
		Interval:     interval,
		DisplayLabel: display,
		QRISImageURL: qs.ImageURL,
		QRISMerchant: qs.MerchantName,
	}, nil
}

// SubmitManualSubscriptionProof mencatat bukti transfer dan menandai order
// menunggu verifikasi admin platform.
func (s *Service) SubmitManualSubscriptionProof(ctx context.Context, tenantID uuid.UUID, orderID, proofURL, note string) error {
	proofURL = strings.TrimSpace(proofURL)
	if proofURL == "" {
		return errors.New("bukti transfer wajib diunggah")
	}
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var order struct {
		Plan     string `db:"plan"`
		Interval string `db:"billing_interval"`
		Amount   int64  `db:"amount"`
		Status   string `db:"status"`
	}
	if err = tx.GetContext(ctx, &order, `
		SELECT plan, billing_interval, amount, status
		FROM billing_orders
		WHERE order_id = $1 AND tenant_id = $2 AND payment_method = 'manual_qris'
		FOR UPDATE`, orderID, tenantID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return errors.New("order langganan tidak ditemukan")
		}
		return err
	}
	if order.Status != "pending" && order.Status != "awaiting_verification" {
		return errors.New("order langganan sudah diproses")
	}

	res, err := tx.ExecContext(ctx, `
		UPDATE billing_orders
		SET proof_url = $3, payer_note = $4, status = 'awaiting_verification', updated_at = NOW()
		WHERE order_id = $1 AND tenant_id = $2 AND payment_method = 'manual_qris'
		  AND status IN ('pending', 'awaiting_verification')`,
		orderID, tenantID, proofURL, strings.TrimSpace(note))
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("order langganan tidak ditemukan atau sudah diproses")
	}
	if s.qrisNotifier != nil {
		if err = s.qrisNotifier.EnqueueSubscription(ctx, tx, qrisnotify.SubscriptionNotice{
			OrderID: orderID, TenantID: tenantID, Plan: order.Plan,
			Interval: order.Interval, Amount: order.Amount, ProofURL: proofURL,
			Note: strings.TrimSpace(note), SubmittedAt: time.Now().UTC(),
		}); err != nil {
			return err
		}
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	if s.qrisNotifier != nil {
		go s.qrisNotifier.DispatchDue(context.Background())
	}
	s.emitSubscriptionPaymentRealtime(tenantID, orderID, "subscription.payment_submitted", "awaiting_verification")
	return nil
}

// CancelManualSubscriptionOrder membatalkan tagihan manual milik tenant yang
// belum diproses admin. Bukti tetap disimpan sebagai bagian dari riwayat.
func (s *Service) CancelManualSubscriptionOrder(ctx context.Context, tenantID uuid.UUID, orderID string) error {
	res, err := s.db.ExecContext(ctx, `
		UPDATE billing_orders
		SET status = 'cancelled', updated_at = NOW()
		WHERE order_id = $1 AND tenant_id = $2 AND payment_method = 'manual_qris'
		  AND status IN ('pending', 'awaiting_verification')`,
		strings.TrimSpace(orderID), tenantID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("order langganan tidak ditemukan atau sudah diproses")
	}
	s.emitSubscriptionPaymentRealtime(tenantID, orderID, "subscription.payment_cancelled", "cancelled")
	return nil
}

func (s *Service) emitSubscriptionPaymentRealtime(tenantID uuid.UUID, orderID, eventType, status string) {
	if s.realtime == nil {
		return
	}
	event := platformrealtime.NewEvent(eventType)
	event.TenantID = tenantID.String()
	event.EntityType = "subscription_payment"
	event.EntityID = orderID
	event.Summary = map[string]any{"status": status}
	event.Refs = map[string]any{"order_id": orderID}
	_ = s.realtime.Publish(platformrealtime.TenantFinanceChannel(tenantID.String()), event)
	_ = s.realtime.Publish(platformrealtime.TenantDashboardChannel(tenantID.String()), event)
}

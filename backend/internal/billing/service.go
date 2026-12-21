package billing

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/helwiza/backend/internal/platform/platformmidtrans"
	"io"
	"math"
	"math/big"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/paymentgateway"
	"github.com/helwiza/backend/internal/platform/access"
	"github.com/helwiza/backend/internal/platform/env"
	"github.com/helwiza/backend/internal/platform/fonnte"
	"github.com/helwiza/backend/internal/platform/midtrans"
	platformrealtime "github.com/helwiza/backend/internal/platform/realtime"
	"github.com/helwiza/backend/internal/platform/subsettings"
	"github.com/helwiza/backend/internal/platform/wamsg"
	"github.com/jmoiron/sqlx"
)

type Service struct {
	db            *sqlx.DB
	repo          *Repository
	http          *http.Client
	realtime      realtimeBroadcaster
	custNotifier  CustomerNotifier
	staffNotifier StaffNotifier
	// bookingAccrual menjalankan accrual loyalti (earn + tukar poin) untuk booking
	// setelah pembayaran membuatnya lunas. Idempoten & self-gating di sisi
	// reservation - billing cukup memanggilnya setelah setiap settle (post-commit).
	bookingAccrual func(ctx context.Context, bookingID uuid.UUID)
}

// SetBookingAccrualHook menyuntik runner accrual loyalti booking (reservation).
func (s *Service) SetBookingAccrualHook(fn func(context.Context, uuid.UUID)) {
	s.bookingAccrual = fn
}

// accrueBooking memicu accrual loyalti booking (best-effort, no-op bila hook /
// id kosong). Panggil SETELAH tx settle commit.
func (s *Service) accrueBooking(ctx context.Context, bookingID uuid.UUID) {
	if s.bookingAccrual != nil && bookingID != uuid.Nil {
		s.bookingAccrual(ctx, bookingID)
	}
}

// StaffNotifier menyimpan+push notifikasi ke inbox tenant + token staff
// (diimplementasi notification.Service). Best-effort, opsional.
type StaffNotifier interface {
	NotifyTenantStaff(ctx context.Context, tenantID, excludeOwnerID, title, body string, data map[string]string)
}

// SetStaffNotifier menyuntik notifier inbox/push staff.
func (s *Service) SetStaffNotifier(n StaffNotifier) { s.staffNotifier = n }

type realtimeBroadcaster interface {
	Publish(channel string, event platformrealtime.Event) error
}

// CustomerNotifier menyimpan+push notifikasi ke inbox customer (diimplementasi
// notification.Service). Best-effort, opsional.
type CustomerNotifier interface {
	NotifyCustomer(ctx context.Context, customerID uuid.UUID, typ, title, body string, data map[string]string)
}

// SetCustomerNotifier menyuntik notifier inbox customer.
func (s *Service) SetCustomerNotifier(n CustomerNotifier) { s.custNotifier = n }

func NewService(db *sqlx.DB, repo *Repository, realtime ...realtimeBroadcaster) *Service {
	var broadcaster realtimeBroadcaster
	if len(realtime) > 0 {
		broadcaster = realtime[0]
	}
	return &Service{
		db:       db,
		repo:     repo,
		http:     &http.Client{Timeout: 20 * time.Second},
		realtime: broadcaster,
	}
}

// SubscriptionGatewayConfig mengembalikan konfigurasi pembayaran langganan
// (gateway on/off + sandbox). Dipakai shim kompat endpoint lama.
func (s *Service) SubscriptionGatewayConfig(ctx context.Context) (subsettings.Config, error) {
	return subsettings.Get(ctx, s.db)
}

func (s *Service) Checkout(ctx context.Context, tenantID uuid.UUID, tenantSlug string, req CheckoutReq) (CheckoutRes, error) {
	plan := strings.ToLower(strings.TrimSpace(req.Plan))
	interval := strings.ToLower(strings.TrimSpace(req.Interval))

	// Lifetime Deal (status active + period_end NULL) tak boleh checkout langganan:
	// pembayaran akan mengisi period_end → status lifetime hilang. Klien lama yang
	// belum mengenal lifetime masih menampilkan pilihan paket, jadi dijaga di sini.
	var lifetime bool
	if err := s.db.GetContext(ctx, &lifetime, `
		SELECT COALESCE(lifetime_deal, false) OR (COALESCE(LOWER(subscription_status), '') = 'active'
		       AND subscription_current_period_end IS NULL)
		FROM tenants WHERE id = $1`, tenantID); err == nil && lifetime {
		return CheckoutRes{}, ErrLifetimeNoCheckout
	}

	// Pro aktif tak boleh beli Starter (downgrade): pembayaran memperpanjang
	// periode dari tanggal akhir sekarang sekaligus mengganti plan → sisa masa
	// Pro yang sudah dibayar hilang. Perpanjang Pro tetap boleh; Starter bisa
	// dipilih lagi setelah Pro berakhir.
	if plan == "starter" {
		var proActive bool
		if err := s.db.GetContext(ctx, &proActive, `
			SELECT LOWER(COALESCE(plan, '')) = 'pro'
			       AND COALESCE(LOWER(subscription_status), '') = 'active'
			       AND subscription_current_period_end > NOW()
			FROM tenants WHERE id = $1`, tenantID); err == nil && proActive {
			return CheckoutRes{}, ErrDowngradeWhileActive
		}
	}

	amount, display, err := s.priceFor(ctx, plan, interval)
	if err != nil {
		return CheckoutRes{}, err
	}
	baseAmount := amount
	credit, creditDays := int64(0), 0
	if plan == "pro" {
		credit, creditDays = s.starterUpgradeCredit(ctx, tenantID, amount)
		amount -= credit
	}

	// Bereskan tagihan langganan pending yang menggantung, lalu pakai ulang
	// invoice pending yang masih segar & identik - mencegah checkout berulang
	// (buka-tutup) menumpuk order "menunggu pembayaran" yatim.
	useQRIS := strings.EqualFold(strings.TrimSpace(req.Method), "qris")
	const pendingOrderTTL = 30 * time.Minute
	_ = s.repo.ExpireStalePendingOrders(ctx, s.db, tenantID, pendingOrderTTL)
	if reuse, rerr := s.repo.FindReusablePendingOrder(ctx, s.db, tenantID, plan, interval, amount, pendingOrderTTL); rerr == nil && reuse != nil {
		var meta struct {
			SnapToken   string `json:"snap_token"`
			RedirectURL string `json:"redirect_url"`
			QRString    string `json:"qr_string"`
			QRURL       string `json:"qr_url"`
			ExpiryTime  string `json:"expiry_time"`
		}
		if len(reuse.MidtransRaw) > 0 {
			_ = json.Unmarshal(reuse.MidtransRaw, &meta)
		}
		// Reuse hanya bila jenis tagihannya sama dgn yang diminta klien.
		if (useQRIS && meta.QRString != "") || (!useQRIS && meta.QRString == "" && (meta.SnapToken != "" || meta.RedirectURL != "")) {
			return CheckoutRes{
				OrderID:         reuse.OrderID,
				SnapToken:       meta.SnapToken,
				RedirectURL:     meta.RedirectURL,
				QRString:        meta.QRString,
				QRURL:           meta.QRURL,
				ExpiryTime:      normalizeMidtransTime(meta.ExpiryTime),
				Amount:          amount,
				Currency:        "IDR",
				Plan:            plan,
				Interval:        interval,
				DisplayLabel:    display,
				BaseAmount:      baseAmount,
				ProrationCredit: credit,
				CreditDays:      creditDays,
			}, nil
		}
	}

	orderID := fmt.Sprintf("sub-%s-%d", tenantSlug, time.Now().UnixNano())

	// Klien baru (method=qris) → Core API QRIS (render QR sendiri). Klien
	// lama → Snap hosted (redirect_url) agar app lama di Play Store tetap jalan.
	var qrString, qrURL, expiryTime, snapToken, redirectURL string
	rawInit := map[string]any{}
	if useQRIS {
		qrString, qrURL, expiryTime, err = CreateGatewayQRISCharge(ctx, s.db, s.http, orderID, amount, display)
		if err != nil {
			return CheckoutRes{}, err
		}
		rawInit["qr_string"], rawInit["qr_url"], rawInit["expiry_time"] = qrString, qrURL, expiryTime
	} else {
		snapToken, redirectURL, err = CreateGatewayCharge(ctx, s.db, s.http, env.TenantURL(tenantSlug, "/admin/settings/billing"), orderID, amount, display)
		if err != nil {
			return CheckoutRes{}, err
		}
		rawInit["snap_token"], rawInit["redirect_url"] = snapToken, redirectURL
	}
	if credit > 0 {
		rawInit["base_amount"] = baseAmount
		rawInit["proration_credit"] = credit
		rawInit["credit_days"] = creditDays
	}
	rawBytes, _ := json.Marshal(rawInit)

	if err := s.repo.CreateOrder(ctx, s.db, BillingOrder{
		TenantID:        tenantID,
		OrderID:         orderID,
		Plan:            plan,
		BillingInterval: interval,
		Amount:          amount,
		Currency:        "IDR",
		Status:          "pending",
		MidtransRaw:     rawBytes,
	}); err != nil {
		return CheckoutRes{}, err
	}

	return CheckoutRes{
		OrderID:         orderID,
		SnapToken:       snapToken,
		RedirectURL:     redirectURL,
		QRString:        qrString,
		QRURL:           qrURL,
		ExpiryTime:      expiryTime,
		Amount:          amount,
		Currency:        "IDR",
		Plan:            plan,
		Interval:        interval,
		DisplayLabel:    display,
		BaseAmount:      baseAmount,
		ProrationCredit: credit,
		CreditDays:      creditDays,
	}, nil
}

// minUpgradeCharge: tagihan upgrade tak boleh 0 (QRIS butuh nominal) - kredit
// dibatasi agar sisa bayar minimal segini.
const minUpgradeCharge int64 = 1000

// starterUpgradeCredit: nilai sisa Starter yang sudah dibayar saat upgrade ke
// Pro. Pro lalu dimulai SEKARANG (lihat aktivasi di midtrans service), jadi
// sisa hari Starter dikonversi jadi potongan: harga Starter per hari × sisa
// hari penuh. Tarif harian diambil dari harga Starter untuk panjang periode
// saat ini (≥ ~300 hari = tahunan, selain itu bulanan). Hari dibulatkan ke
// bawah supaya nominal stabil dalam sehari (reuse order pending tetap cocok).
// Trial / bukan Starter aktif → 0.
func (s *Service) starterUpgradeCredit(ctx context.Context, tenantID uuid.UUID, proAmount int64) (int64, int) {
	var row struct {
		Plan   string       `db:"plan"`
		Status string       `db:"status"`
		Start  sql.NullTime `db:"start"`
		End    sql.NullTime `db:"end"`
	}
	if err := s.db.GetContext(ctx, &row, `
		SELECT LOWER(COALESCE(plan, '')) AS plan,
		       LOWER(COALESCE(subscription_status, '')) AS status,
		       subscription_current_period_start AS start,
		       subscription_current_period_end AS "end"
		FROM tenants WHERE id = $1`, tenantID); err != nil {
		return 0, 0
	}
	now := time.Now()
	if row.Plan != "starter" || row.Status != "active" || !row.End.Valid || !row.End.Time.After(now) {
		return 0, 0
	}
	days := int(row.End.Time.Sub(now).Hours() / 24)
	if days <= 0 {
		return 0, 0
	}
	interval, periodDays := "monthly", 30.0
	if row.Start.Valid && row.End.Time.Sub(row.Start.Time).Hours()/24 >= 300 {
		interval, periodDays = "annual", 365.0
	}
	starterPrice, _, err := s.priceFor(ctx, "starter", interval)
	if err != nil || starterPrice <= 0 {
		return 0, 0
	}
	credit := int64(float64(starterPrice) / periodDays * float64(days))
	// Potongan tak boleh melebihi uang Starter yang benar-benar dibayar
	// (hari bonus - mis. sisa trial yang dulu ditempel - bukan hak potongan).
	var paidStarter int64
	_ = s.db.GetContext(ctx, &paidStarter, `
		SELECT COALESCE(SUM(amount), 0) FROM billing_orders
		WHERE tenant_id = $1 AND status = 'paid' AND LOWER(plan) = 'starter'
		  AND created_at > COALESCE((
		      SELECT MAX(created_at) FROM billing_orders
		      WHERE tenant_id = $1 AND status = 'paid' AND LOWER(plan) <> 'starter'), 'epoch')`, tenantID)
	if credit > paidStarter {
		credit = paidStarter
	}
	if maxCredit := proAmount - minUpgradeCharge; credit > maxCredit {
		credit = maxCredit
	}
	if credit < 0 {
		credit = 0
	}
	return credit, days
}

func (s *Service) sendBookingPaymentWhatsApp(ctx context.Context, info BookingNotificationContext, mode string) error {
	if info.CustomerPhone == "" {
		return nil
	}

	url := bookingDetailURL(info.TenantSlug, info.AccessToken.String())
	pay := wamsg.Payment{GrandTotal: info.GrandTotal, Deposit: info.DepositAmount, Paid: info.PaidAmount}
	msg := wamsg.PaymentReceived(info.CustomerName, wamsg.PaymentNote(mode), info.BookingID.String(), info.ResourceName, pay, url)
	if strings.ToLower(strings.TrimSpace(os.Getenv("GIN_MODE"))) != "release" {
		fmt.Printf("[WA PAYMENT] event=booking_payment tenant=%s booking=%s phone=%s mode=%s message_len=%d url=%s\n", info.TenantSlug, info.BookingID.String(), info.CustomerPhone, mode, len(msg.Text), url)
	}
	_, _ = fonnte.SendAutoForTenant(info.TenantID.String(), info.CustomerPhone, msg)
	return nil
}

func (s *Service) CheckoutBookingPayment(ctx context.Context, tenantID uuid.UUID, tenantSlug string, bookingID uuid.UUID, mode string, methodCode string) (BookingCheckoutRes, error) {
	booking, err := s.repo.GetBookingForPayment(ctx, s.db, bookingID, tenantID)
	if err != nil {
		return BookingCheckoutRes{}, err
	}

	methodCode = strings.ToLower(strings.TrimSpace(methodCode))
	if methodCode == "" {
		methodCode = strings.ToLower(strings.TrimSpace(os.Getenv("BOOKINAJA_DEFAULT_GATEWAY_METHOD")))
	}
	if methodCode == "" {
		methodCode = "midtrans"
	}
	useBPay := methodCode == MethodBookinajaQRIS
	var method PaymentMethodOption
	if useBPay {
		if !bpay.Ready(ctx, s.db, tenantID) {
			return BookingCheckoutRes{}, errors.New("pembayaran QRIS belum aktif untuk bisnis ini")
		}
		method = BookinajaQRISMethod()
	} else {
		method, err = s.repo.GetTenantPaymentMethod(ctx, s.db, tenantID, methodCode)
		if err != nil {
			return BookingCheckoutRes{}, errors.New("metode pembayaran gateway tidak aktif untuk tenant ini")
		}
	}
	if method.VerificationType != "auto" {
		return BookingCheckoutRes{}, errors.New("metode pembayaran ini tidak mendukung verifikasi otomatis")
	}

	mode = strings.ToLower(strings.TrimSpace(mode))
	amount := booking.DepositAmount
	orderID := midtrans.BookingOrderID(bookingID, "dp")
	display := "DP"

	if mode == "settlement" || mode == "due" || mode == "balance" || booking.PaymentStatus == "partial_paid" {
		amount = realBalanceDue(booking)
		orderID = midtrans.BookingOrderID(bookingID, "due")
		display = "Pelunasan"
		if amount <= 0 {
			return BookingCheckoutRes{}, errors.New("booking ini sudah lunas")
		}
		if err := validateBookingSettlementState(booking.Status); err != nil {
			return BookingCheckoutRes{}, err
		}
	} else {
		if booking.DepositAmount <= 0 {
			return BookingCheckoutRes{}, errors.New("booking ini tidak memiliki DP yang perlu dibayar")
		}
		if booking.PaymentStatus == "settled" || (booking.BalanceDue <= 0 && booking.PaymentStatus == "paid") {
			return BookingCheckoutRes{}, errors.New("booking ini sudah lunas")
		}
	}

	scopeLabel := map[bool]string{true: "settlement", false: "deposit"}[display == "Pelunasan"]
	const gatewayAttemptTTL = 30 * time.Minute
	// Bereskan attempt gateway lama yang menggantung supaya tak jadi orphan pending.
	if err := s.repo.ExpireStalePendingGatewayAttempts(ctx, s.db, bookingID, scopeLabel, gatewayAttemptTTL); err != nil {
		return BookingCheckoutRes{}, err
	}
	// Pakai ulang attempt gateway yang masih segar (scope+metode+nominal sama) alih-alih
	// membuat charge baru - mencegah riwayat pembayaran pending menumpuk.
	if reuse, err := s.repo.FindReusablePendingGatewayAttempt(ctx, s.db, bookingID, scopeLabel, method.Code, int64(amount), gatewayAttemptTTL); err != nil {
		return BookingCheckoutRes{}, err
	} else if reuse != nil {
		var meta struct {
			SnapToken   string `json:"snap_token"`
			RedirectURL string `json:"redirect_url"`
			QRString    string `json:"qr_string"`
			QRURL       string `json:"qr_url"`
			ExpiryTime  string `json:"expiry_time"`
			PayAmount   int64  `json:"pay_amount"`
			UniqueCode  int64  `json:"unique_code"`
		}
		if len(reuse.Metadata) > 0 {
			_ = json.Unmarshal(reuse.Metadata, &meta)
		}
		if meta.SnapToken != "" || meta.RedirectURL != "" || meta.QRString != "" {
			return BookingCheckoutRes{
				OrderID:      reuse.GatewayOrderID,
				SnapToken:    meta.SnapToken,
				RedirectURL:  meta.RedirectURL,
				QRString:     meta.QRString,
				QRURL:        meta.QRURL,
				ExpiryTime:   meta.ExpiryTime,
				PayAmount:    meta.PayAmount,
				UniqueCode:   meta.UniqueCode,
				Amount:       amount,
				Currency:     "IDR",
				BookingID:    bookingID.String(),
				DisplayLabel: display,
				MethodCode:   reuse.MethodCode,
				MethodLabel:  reuse.MethodLabel,
				Status:       "pending",
			}, nil
		}
	}

	var snapToken, redirectURL string
	var qr QRISCharge
	rawInit := map[string]any{}
	if useBPay {
		qr, err = CreateBookinajaQRISCharge(ctx, s.db, s.http, orderID, int64(amount), display)
		if err != nil {
			return BookingCheckoutRes{}, err
		}
		rawInit["qr_string"], rawInit["qr_url"], rawInit["expiry_time"] = qr.QRString, qr.QRURL, qr.ExpiryTime
		rawInit["pay_amount"], rawInit["unique_code"] = qr.PayAmount, qr.UniqueCode
		rawInit["bookinaja_pay"] = true
	} else {
		snapToken, redirectURL, err = CreateTenantCharge(ctx, s.db, s.http, tenantID, env.PlatformURL("/user/me/bookings/"+bookingID.String()+"/live"), orderID, int64(amount), display)
		if err != nil {
			return BookingCheckoutRes{}, err
		}
		rawInit["snap_token"], rawInit["redirect_url"] = snapToken, redirectURL
	}
	rawBytes, _ := json.Marshal(rawInit)

	now := time.Now().UTC()
	attempt := BookingPaymentAttempt{
		ID:               uuid.New(),
		BookingID:        bookingID,
		TenantID:         tenantID,
		MethodCode:       method.Code,
		MethodLabel:      method.DisplayName,
		Category:         method.Category,
		VerificationType: method.VerificationType,
		PaymentScope:     map[bool]string{true: "settlement", false: "deposit"}[display == "Pelunasan"],
		Amount:           int64(amount),
		Status:           "pending",
		ReferenceCode:    buildReferenceCode("PAY"),
		GatewayOrderID:   orderID,
		Metadata:         rawBytes,
		CreatedAt:        now,
		UpdatedAt:        now,
	}
	if err := s.repo.CreateBookingPaymentAttempt(ctx, s.db, attempt); err != nil {
		return BookingCheckoutRes{}, err
	}
	s.repo.InvalidateReservationBookingCache(ctx, bookingID)

	return BookingCheckoutRes{
		OrderID:      orderID,
		SnapToken:    snapToken,
		RedirectURL:  redirectURL,
		QRString:     qr.QRString,
		QRURL:        qr.QRURL,
		ExpiryTime:   qr.ExpiryTime,
		PayAmount:    qr.PayAmount,
		UniqueCode:   qr.UniqueCode,
		Amount:       amount,
		Currency:     "IDR",
		BookingID:    bookingID.String(),
		DisplayLabel: display,
		MethodCode:   method.Code,
		MethodLabel:  method.DisplayName,
		Status:       "pending",
	}, nil
}

func (s *Service) ListTenantPaymentMethods(ctx context.Context, tenantID uuid.UUID) ([]PaymentMethodOption, error) {
	items, err := s.repo.ListTenantPaymentMethods(ctx, tenantID)
	if err != nil {
		return items, err
	}
	// Bookinaja Pay aktif → QRIS otomatis jadi metode online utama customer.
	if bpay.ReadyFor(ctx, s.db, tenantID, bpay.ChannelOnline) {
		items = append([]PaymentMethodOption{BookinajaQRISMethod()}, items...)
	}
	return items, nil
}

func (s *Service) ResolveBookingTenantID(ctx context.Context, bookingID uuid.UUID) (uuid.UUID, error) {
	return s.repo.GetTenantIDByBookingID(ctx, s.db, bookingID)
}

func (s *Service) SubmitManualBookingPayment(ctx context.Context, tenantID uuid.UUID, bookingID uuid.UUID, customerID *uuid.UUID, scope, methodCode, note, proofURL string, byAdmin bool, dpOverride float64) (BookingCheckoutRes, error) {
	method, err := s.repo.GetTenantPaymentMethod(ctx, s.db, tenantID, strings.ToLower(strings.TrimSpace(methodCode)))
	if err != nil {
		return BookingCheckoutRes{}, errors.New("metode pembayaran tidak aktif")
	}
	if method.VerificationType != "manual" {
		return BookingCheckoutRes{}, errors.New("metode ini tidak memakai verifikasi manual")
	}

	booking, err := s.repo.GetBookingForPayment(ctx, s.db, bookingID, tenantID)
	if err != nil {
		return BookingCheckoutRes{}, err
	}

	scope = strings.ToLower(strings.TrimSpace(scope))
	if scope == "" {
		scope = "deposit"
	}
	scope = strings.TrimSpace(scope)
	if err := validateManualMethodForScope(method.Code, scope); err != nil {
		return BookingCheckoutRes{}, err
	}

	amount := int64(booking.DepositAmount)
	display := "DP"
	if scope == "settlement" {
		display = "Pelunasan"
		amount = int64(realBalanceDue(booking))
		if amount <= 0 {
			return BookingCheckoutRes{}, errors.New("booking ini sudah lunas")
		}
		if err := validateBookingSettlementState(booking.Status); err != nil {
			return BookingCheckoutRes{}, err
		}
	} else if booking.DepositAmount <= 0 {
		return BookingCheckoutRes{}, errors.New("booking ini tidak memiliki DP yang perlu dibayar")
	}
	// Admin boleh mencatat DP dgn nominal yg benar-benar diterima → deposit
	// booking disesuaikan. Customer tak bisa (selalu DP booking).
	overrideDP := false
	if scope == "deposit" && byAdmin && dpOverride > 0 && int64(dpOverride) != amount {
		if dpOverride > booking.GrandTotal {
			return BookingCheckoutRes{}, errors.New("nominal DP melebihi total booking")
		}
		amount = int64(dpOverride)
		overrideDP = true
	}

	// Pembayaran yang DICATAT ADMIN/STAFF lewat sheet booking dianggap sudah
	// diterima secara fisik di konter → tandai LANGSUNG verified/lunas (paritas
	// dengan cash), apa pun metodenya (offline non-tunai ATAU online-manual
	// transfer/e-wallet). Foto bukti jadi arsip opsional, bukan gerbang.
	// Bukti yang DISUBMIT CUSTOMER tetap melewati awaiting_verification lalu
	// diverifikasi staff. Cash DP ditangani jalur record-deposit khusus.
	immediate := byAdmin

	now := time.Now().UTC()
	submittedAt := now
	reference := buildReferenceCode("MANUAL")
	verificationOwner := "tenant"
	settlementStatus := "not_applicable"
	attemptStatus := "awaiting_verification"
	var verifiedAt *time.Time
	if immediate {
		attemptStatus = "verified"
		verifiedAt = &now
	}
	if err := s.withTx(ctx, func(tx *sqlx.Tx) error {
		exists, err := s.repo.HasPendingManualPaymentAttempt(ctx, tx, bookingID, scope)
		if err != nil {
			return err
		}
		if exists {
			return errors.New("sudah ada pembayaran manual yang menunggu verifikasi admin")
		}

		meta := decodePaymentMethodMetadata(method.Metadata)
		meta["previous_payment_status"] = booking.PaymentStatus
		meta["previous_booking_status"] = booking.Status
		meta["previous_paid_amount"] = booking.PaidAmount
		meta["previous_balance_due"] = booking.BalanceDue
		if immediate {
			meta["source"] = "admin_instant"
		}

		attempt := BookingPaymentAttempt{
			ID:                uuid.New(),
			BookingID:         bookingID,
			TenantID:          tenantID,
			CustomerID:        customerID,
			MethodCode:        method.Code,
			MethodLabel:       method.DisplayName,
			Category:          method.Category,
			VerificationType:  method.VerificationType,
			VerificationOwner: verificationOwner,
			SettlementStatus:  settlementStatus,
			PaymentScope:      scope,
			Amount:            amount,
			Status:            attemptStatus,
			ReferenceCode:     reference,
			PayerNote:         strings.TrimSpace(note),
			ProofURL:          strings.TrimSpace(proofURL),
			Metadata:          mustJSON(meta),
			SubmittedAt:       &submittedAt,
			VerifiedAt:        verifiedAt,
			CreatedAt:         now,
			UpdatedAt:         now,
		}
		if err := s.repo.CreateBookingPaymentAttempt(ctx, tx, attempt); err != nil {
			return err
		}

		ev := paymentEvent{
			BookingID:  bookingID,
			TenantID:   tenantID,
			CustomerID: customerID,
			Metadata: map[string]any{
				"attempt_id": attempt.ID, "scope": scope, "amount": amount,
				"method": method.Code, "method_label": method.DisplayName,
				"reference": reference, "proof_url": attempt.ProofURL, "note": attempt.PayerNote,
			},
		}
		if immediate {
			ev.ActorType = "admin"
			ev.ActorUserID = actorUserFrom(ctx)
			ev.EventType = "payment.manual.recorded"
			ev.Title = fmt.Sprintf("Pembayaran %s dicatat", scopeLabel(scope))
			ev.Description = fmt.Sprintf("%s via %s dicatat staf dan langsung diterima.", rupiah(amount), method.DisplayName)
		} else {
			ev.ActorType = "customer"
			ev.EventType = "payment.proof.submitted"
			ev.Title = fmt.Sprintf("Bukti %s diupload", scopeLabel(scope))
			ev.Description = fmt.Sprintf("Customer mengirim bukti %s %s via %s, menunggu verifikasi.", scopeLabel(scope), rupiah(amount), method.DisplayName)
		}
		logPaymentEvent(ctx, tx, ev)

		if immediate {
			// Terapkan langsung ke booking (payment_status/paid_amount/balance_due/
			// settled_at + payment_method asli) seperti verifikasi manual yang disetujui.
			if scope == "settlement" {
				return s.repo.ApplyManualSettlementPayment(ctx, tx, bookingID, method.Code)
			}
			if overrideDP {
				if _, err := tx.ExecContext(ctx, `UPDATE bookings SET deposit_amount = $1 WHERE id = $2 AND tenant_id = $3`, amount, bookingID, tenantID); err != nil {
					return err
				}
			}
			return s.repo.ApplyManualDepositPayment(ctx, tx, bookingID, method.Code)
		}

		return s.repo.MarkBookingAwaitingVerification(ctx, tx, bookingID)
	}); err != nil {
		return BookingCheckoutRes{}, err
	}
	s.repo.InvalidateReservationBookingCache(ctx, bookingID)

	if immediate {
		// Pembayaran instan diterapkan → picu accrual loyalti (earn + tukar poin).
		s.accrueBooking(ctx, bookingID)
		eventType := "payment.dp.paid"
		if scope == "settlement" {
			eventType = "payment.settlement.paid"
		}
		if info, err := s.repo.GetBookingNotificationContext(ctx, s.db, bookingID); err == nil {
			s.emitManualPaymentRealtime(eventType, info, scope, reference, method)
			if s.custNotifier != nil && info.CustomerID != uuid.Nil {
				data := map[string]string{"booking_id": bookingID.String()}
				go s.custNotifier.NotifyCustomer(context.Background(), info.CustomerID, "payment_verified",
					"Pembayaran diterima", fmt.Sprintf("%s via %s sudah tercatat. Terima kasih!", display, method.DisplayName), data)
			}
		}
		return BookingCheckoutRes{
			Amount:       float64(amount),
			Currency:     "IDR",
			BookingID:    bookingID.String(),
			DisplayLabel: display,
			MethodCode:   method.Code,
			MethodLabel:  method.DisplayName,
			Status:       attemptStatus,
			Instructions: method.Instructions,
			Reference:    reference,
			ProofUpload:  false,
		}, nil
	}

	if info, err := s.repo.GetBookingNotificationContext(ctx, s.db, bookingID); err == nil {
		s.emitManualPaymentRealtime("payment.awaiting_verification", info, scope, reference, method)
		// Push ke staff: ada bukti transfer menunggu diverifikasi.
		if s.staffNotifier != nil {
			who := info.CustomerName
			if who == "" {
				who = "Customer"
			}
			body := fmt.Sprintf("%s kirim bukti %s Rp%.0f", who, display, float64(amount))
			if info.ResourceName != "" {
				body += " · " + info.ResourceName
			}
			data := map[string]string{"type": "payment.awaiting_verification", "booking_id": bookingID.String()}
			go s.staffNotifier.NotifyTenantStaff(context.Background(), tenantID.String(), "", "Perlu verifikasi", body, data)
		}
	}

	return BookingCheckoutRes{
		Amount:       float64(amount),
		Currency:     "IDR",
		BookingID:    bookingID.String(),
		DisplayLabel: display,
		MethodCode:   method.Code,
		MethodLabel:  method.DisplayName,
		Status:       attemptStatus,
		Instructions: method.Instructions,
		Reference:    reference,
		ProofUpload:  true,
	}, nil
}

func (s *Service) VerifyManualBookingPayment(ctx context.Context, tenantID, attemptID uuid.UUID, approve bool, notes string) error {
	return s.verifyManualBookingPayment(ctx, tenantID, attemptID, approve, notes, false, "")
}

func (s *Service) verifyManualBookingPayment(ctx context.Context, tenantID, attemptID uuid.UUID, approve bool, notes string, platform bool, actor string) error {
	var eventType string
	var info *BookingNotificationContext
	var paymentScope string
	var settledBookingID uuid.UUID // booking yang dibayar (approve) → picu accrual poin
	err := s.withTx(ctx, func(tx *sqlx.Tx) error {
		attempt, err := s.repo.GetBookingPaymentAttempt(ctx, tx, attemptID, tenantID)
		if err != nil {
			return err
		}
		if attempt.VerificationType != "manual" {
			return errors.New("attempt ini bukan pembayaran manual")
		}
		if attempt.VerificationOwner == "platform" && !platform {
			return errors.New("pembayaran ini diverifikasi oleh tim Bookinaja")
		}
		if platform && attempt.VerificationOwner != "platform" {
			return errors.New("pembayaran ini diverifikasi oleh tenant")
		}
		if platform && ((approve && attempt.Status == "verified" && attempt.SettlementStatus == "available") || (!approve && attempt.Status == "rejected" && attempt.SettlementStatus == "cancelled")) {
			return nil
		}
		if attempt.Status != "submitted" && attempt.Status != "awaiting_verification" {
			if !(platform && attempt.Status == "awaiting_platform_verification") {
				return errors.New("attempt ini sudah diproses")
			}
		}

		adminNote := strings.TrimSpace(notes)
		if !approve {
			meta := decodePaymentMethodMetadata(attempt.Metadata)
			previousPaymentStatus := getMetadataString(meta, "previous_payment_status", "pending")
			previousBookingStatus := getMetadataString(meta, "previous_booking_status", "pending")
			previousPaidAmount := getMetadataFloat(meta, "previous_paid_amount")
			previousBalanceDue := getMetadataFloat(meta, "previous_balance_due")
			currentBooking, err := s.repo.GetBookingForPayment(ctx, tx, attempt.BookingID, tenantID)
			if err != nil {
				return err
			}
			if strings.EqualFold(strings.TrimSpace(currentBooking.PaymentStatus), "awaiting_verification") {
				statusToKeep := previousBookingStatus
				if !strings.EqualFold(strings.TrimSpace(currentBooking.Status), strings.TrimSpace(previousBookingStatus)) {
					statusToKeep = currentBooking.Status
				}
				if err := s.repo.RestoreBookingPaymentStatus(ctx, tx, attempt.BookingID, previousPaymentStatus, previousPaidAmount, previousBalanceDue, statusToKeep); err != nil {
					return err
				}
			}
			status := "rejected"
			if err := s.repo.MarkBookingPaymentAttemptStatus(ctx, tx, attempt.ID, status, nil, &adminNote); err != nil {
				return err
			}
			if platform {
				if err := s.repo.MarkBookingPaymentAttemptPlatformReviewed(ctx, tx, attempt.ID, actor, "cancelled"); err != nil {
					return err
				}
			}
			eventType = "payment.manual.rejected"
			logPaymentEvent(ctx, tx, verifyEvent(ctx, attempt, false, adminNote, platform, actor))
			paymentScope = attempt.PaymentScope
			if ctxData, ctxErr := s.repo.GetBookingNotificationContext(ctx, tx, attempt.BookingID); ctxErr == nil {
				info = &ctxData
			}
			return nil
		}

		if attempt.PaymentScope == "settlement" {
			if err := s.repo.ApplyManualSettlementPayment(ctx, tx, attempt.BookingID, attempt.MethodCode); err != nil {
				return err
			}
		} else {
			if err := s.repo.ApplyManualDepositPayment(ctx, tx, attempt.BookingID, attempt.MethodCode); err != nil {
				return err
			}
		}
		settledBookingID = attempt.BookingID

		status := "verified"
		if err := s.repo.MarkBookingPaymentAttemptStatus(ctx, tx, attempt.ID, status, nil, &adminNote); err != nil {
			return err
		}
		if platform {
			if err := s.repo.MarkBookingPaymentAttemptPlatformReviewed(ctx, tx, attempt.ID, actor, "available"); err != nil {
				return err
			}
		}
		if attempt.PaymentScope == "settlement" {
			eventType = "payment.settlement.paid"
		} else {
			eventType = "payment.dp.paid"
		}
		logPaymentEvent(ctx, tx, verifyEvent(ctx, attempt, true, adminNote, platform, actor))
		paymentScope = attempt.PaymentScope
		if ctxData, ctxErr := s.repo.GetBookingNotificationContext(ctx, tx, attempt.BookingID); ctxErr == nil {
			info = &ctxData
		}
		return nil
	})
	if err != nil {
		return err
	}
	// Pembayaran disetujui & diterapkan → picu accrual loyalti (earn + tukar poin).
	// Post-commit agar reservation membaca state booking yang sudah lunas.
	s.accrueBooking(ctx, settledBookingID)
	if info != nil {
		s.repo.InvalidateReservationBookingCache(ctx, info.BookingID)
	}
	if info != nil {
		s.emitManualPaymentRealtime(eventType, *info, paymentScope, "", PaymentMethodOption{})
	}
	// Notifikasi inbox customer atas hasil verifikasi pembayaran manual.
	if s.custNotifier != nil && info != nil && info.CustomerID != uuid.Nil {
		data := map[string]string{"booking_id": info.BookingID.String()}
		if approve {
			go s.custNotifier.NotifyCustomer(context.Background(), info.CustomerID, "payment_verified",
				"Pembayaran diverifikasi", "Bukti pembayaranmu sudah disetujui tenant. Terima kasih!", data)
		} else {
			body := "Bukti pembayaranmu ditolak tenant. Silakan cek detail booking & coba lagi."
			if n := strings.TrimSpace(notes); n != "" {
				body = "Bukti pembayaranmu ditolak: " + n
			}
			go s.custNotifier.NotifyCustomer(context.Background(), info.CustomerID, "payment_rejected",
				"Pembayaran ditolak", body, data)
		}
	}
	return nil
}

func (s *Service) ListBookingPaymentAttempts(ctx context.Context, tenantID, bookingID uuid.UUID) ([]BookingPaymentAttempt, error) {
	return s.repo.ListBookingPaymentAttempts(ctx, bookingID, tenantID)
}

func (s *Service) ListTenantRevenueReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	return s.repo.ListTenantRevenueReport(ctx, tenantID, q)
}

func (s *Service) ListTenantExpenseReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	return s.repo.ListTenantExpenseReport(ctx, tenantID, q)
}

func (s *Service) ListTenantTransactionReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	return s.repo.ListTenantTransactionReport(ctx, tenantID, q)
}

func (s *Service) ListTenantCashInReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	return s.repo.ListTenantCashInReport(ctx, tenantID, q)
}

func (s *Service) ListTenantCustomerReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	return s.repo.ListTenantCustomerReport(ctx, tenantID, q)
}

func (s *Service) ListTenantLedgerEntries(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantLedgerReportRes, error) {
	return s.repo.ListTenantLedgerEntries(ctx, tenantID, q)
}

func (s *Service) RevenueTimeseries(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	return s.repo.RevenueTimeseries(ctx, tenantID, q)
}

func (s *Service) PaymentBreakdown(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	return s.repo.PaymentBreakdown(ctx, tenantID, q)
}

func (s *Service) ProductMix(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	return s.repo.ProductMix(ctx, tenantID, q)
}

func (s *Service) ProfitLoss(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (ProfitLossRes, error) {
	return s.repo.ProfitLoss(ctx, tenantID, q)
}

func (s *Service) TransactionFilterOptions(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TransactionFilterOptionsRes, error) {
	return s.repo.TransactionFilterOptions(ctx, tenantID, q)
}

func (s *Service) ReceivablesByCustomer(ctx context.Context, tenantID uuid.UUID) (TenantSeriesRes, error) {
	return s.repo.ReceivablesByCustomer(ctx, tenantID)
}

func (s *Service) ReceivablesForCustomer(ctx context.Context, tenantID uuid.UUID, customerID string) (TenantSeriesRes, error) {
	return s.repo.ReceivablesForCustomer(ctx, tenantID, customerID)
}

func (s *Service) CancellationInsight(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (CancellationInsightRes, error) {
	return s.repo.CancellationInsight(ctx, tenantID, q)
}

func (s *Service) DeletedByStaff(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	return s.repo.DeletedByStaff(ctx, tenantID, q)
}

func (s *Service) PromoUsage(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	return s.repo.PromoUsage(ctx, tenantID, q)
}

func (s *Service) ResourceMix(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	return s.repo.ResourceMix(ctx, tenantID, q)
}

// SalesInsight menjalankan ketiga agregat section Penjualan secara paralel &
// menggabungkannya ke satu respons - memangkas 3 round-trip klien jadi 1.
func (s *Service) SalesInsight(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (SalesInsightRes, error) {
	var (
		wg   sync.WaitGroup
		mu   sync.Mutex
		res  SalesInsightRes
		errs []error
	)
	run := func(fn func() (TenantSeriesRes, error), dst *TenantSeriesRes) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, err := fn()
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				errs = append(errs, err)
				return
			}
			*dst = r
		}()
	}
	run(func() (TenantSeriesRes, error) { return s.repo.RevenueTimeseries(ctx, tenantID, q) }, &res.Series)
	run(func() (TenantSeriesRes, error) { return s.repo.PaymentBreakdown(ctx, tenantID, q) }, &res.PaymentBreakdown)
	run(func() (TenantSeriesRes, error) { return s.repo.ProductMix(ctx, tenantID, q) }, &res.ProductMix)
	run(func() (TenantSeriesRes, error) { return s.repo.OptionMix(ctx, tenantID, q) }, &res.OptionMix)
	wg.Wait()
	if len(errs) > 0 {
		return SalesInsightRes{}, errs[0]
	}
	return res, nil
}

// SalesBreakdown menjalankan tiga breakdown (kanal, kasir, jam) paralel → satu
// respons, memangkas round-trip klien untuk drill-down Ringkasan Penjualan.
func (s *Service) SalesBreakdown(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (SalesBreakdownRes, error) {
	var (
		wg   sync.WaitGroup
		mu   sync.Mutex
		res  SalesBreakdownRes
		errs []error
	)
	run := func(fn func() (TenantSeriesRes, error), dst *TenantSeriesRes) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, err := fn()
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				errs = append(errs, err)
				return
			}
			*dst = r
		}()
	}
	run(func() (TenantSeriesRes, error) { return s.repo.ChannelBreakdown(ctx, tenantID, q) }, &res.ByChannel)
	run(func() (TenantSeriesRes, error) { return s.repo.StaffBreakdown(ctx, tenantID, q) }, &res.ByStaff)
	run(func() (TenantSeriesRes, error) { return s.repo.HourlyBreakdown(ctx, tenantID, q) }, &res.ByHour)
	wg.Wait()
	if len(errs) > 0 {
		return SalesBreakdownRes{}, errs[0]
	}
	return res, nil
}

func (s *Service) AgingSummary(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantSeriesRes, error) {
	return s.repo.AgingSummary(ctx, tenantID, q)
}

func (s *Service) CancellationReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	return s.repo.CancellationReport(ctx, tenantID, q)
}

func (s *Service) DeletedTransactionsReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	return s.repo.DeletedTransactionsReport(ctx, tenantID, q)
}

// Utilization menjalankan okupansi resource & meja paralel → satu respons.
func (s *Service) Utilization(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (UtilizationRes, error) {
	var (
		wg   sync.WaitGroup
		mu   sync.Mutex
		res  UtilizationRes
		errs []error
	)
	run := func(fn func() (TenantSeriesRes, error), dst *TenantSeriesRes) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, err := fn()
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				errs = append(errs, err)
				return
			}
			*dst = r
		}()
	}
	run(func() (TenantSeriesRes, error) { return s.repo.ResourceUtilization(ctx, tenantID, q) }, &res.ByResource)
	run(func() (TenantSeriesRes, error) { return s.repo.TableUtilization(ctx, tenantID, q) }, &res.ByTable)
	wg.Wait()
	if len(errs) > 0 {
		return UtilizationRes{}, errs[0]
	}
	return res, nil
}

func (s *Service) ListTenantMidtransNotifications(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantMidtransNotificationReportRes, error) {
	return s.repo.ListTenantMidtransNotifications(ctx, tenantID, q)
}

func (s *Service) GetSubscription(ctx context.Context, tenantID uuid.UUID) (SubscriptionInfo, error) {
	info, err := s.repo.GetSubscriptionInfo(ctx, tenantID)
	if err != nil {
		return SubscriptionInfo{}, err
	}
	matrix, err := s.repo.GetPlanFeatureMatrix(ctx)
	if err != nil {
		return SubscriptionInfo{}, err
	}
	info.PlanFeatures = access.ResolvePlanFeaturesWithMatrix(info.Plan, matrix)
	return info, nil
}

func (s *Service) emitManualPaymentRealtime(eventType string, info BookingNotificationContext, scope, reference string, method PaymentMethodOption) {
	if s.realtime == nil {
		return
	}

	event := platformrealtime.NewEvent(eventType)
	event.TenantID = info.TenantID.String()
	event.EntityType = "booking"
	event.EntityID = info.BookingID.String()
	event.Summary = map[string]any{
		"status":         info.Status,
		"payment_status": info.PaymentStatus,
		"resource_name":  info.ResourceName,
		"customer_name":  info.CustomerName,
		"grand_total":    info.GrandTotal,
		"balance_due":    info.BalanceDue,
	}
	event.Refs = map[string]any{
		"booking_id":  info.BookingID.String(),
		"customer_id": info.CustomerID.String(),
	}
	event.Meta = map[string]any{
		"payment_scope": scope,
		"reference":     reference,
	}
	if method.Code != "" {
		event.Meta["payment_method"] = method.Code
		event.Meta["payment_method_label"] = method.DisplayName
	}

	_ = s.realtime.Publish(platformrealtime.TenantBookingsChannel(info.TenantID.String()), event)
	_ = s.realtime.Publish(platformrealtime.TenantBookingChannel(info.TenantID.String(), info.BookingID.String()), event)
	_ = s.realtime.Publish(platformrealtime.TenantDashboardChannel(info.TenantID.String()), event)
	_ = s.realtime.Publish(platformrealtime.CustomerBookingsChannel(info.CustomerID.String()), event)
	_ = s.realtime.Publish(platformrealtime.CustomerBookingChannel(info.CustomerID.String(), info.BookingID.String()), event)
}

// OrderStatus: status satu order langganan milik tenant (untuk polling layar QRIS).
func (s *Service) OrderStatus(ctx context.Context, tenantID uuid.UUID, orderID string) (string, error) {
	var status string
	err := s.db.GetContext(ctx, &status, `
		SELECT status FROM billing_orders WHERE tenant_id = $1 AND order_id = $2`, tenantID, orderID)
	return status, err
}

// CancelPendingOrder: tandai order langganan pending sebagai cancelled supaya
// checkout berikutnya membuat QR baru. Bila ternyata tetap dibayar, webhook
// Midtrans tetap menandainya lunas (UpdateOrderFromMidtrans tak bersyarat).
func (s *Service) CancelPendingOrder(ctx context.Context, tenantID uuid.UUID, orderID string) error {
	_, err := s.db.ExecContext(ctx, `
		UPDATE billing_orders SET status = 'cancelled', updated_at = NOW()
		WHERE tenant_id = $1 AND order_id = $2 AND status = 'pending'`, tenantID, orderID)
	return err
}

func (s *Service) ListOrders(ctx context.Context, tenantID uuid.UUID, limit int) ([]BillingOrder, error) {
	return s.repo.ListOrdersByTenant(ctx, tenantID, limit)
}

func (s *Service) withTx(ctx context.Context, fn func(tx *sqlx.Tx) error) error {
	tx, err := s.db.BeginTxx(ctx, &sql.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

var (
	gatewayCacheMu  sync.Mutex
	gatewayCacheVal string
	gatewayCacheAt  time.Time
)

const gatewayCacheTTL = 15 * time.Second

// ActiveGateway membaca gateway pembayaran aktif dari platform_feature_settings
// (key='payment_gateway', value_json->>'active'), bukan dari env - supaya bisa
// di-toggle lewat platform admin. Default "midtrans". Hasil di-cache singkat
// agar tidak query per transaksi.
func ActiveGateway(ctx context.Context, db *sqlx.DB) string {
	gatewayCacheMu.Lock()
	defer gatewayCacheMu.Unlock()
	if gatewayCacheVal != "" && time.Since(gatewayCacheAt) < gatewayCacheTTL {
		return gatewayCacheVal
	}
	gateway := "midtrans"
	if db != nil {
		var v sql.NullString
		_ = db.GetContext(ctx, &v, `
			SELECT value_json->>'active'
			FROM platform_feature_settings
			WHERE key = 'payment_gateway'
			LIMIT 1`)
		// Midtrans ditolak (2026-11) → langganan bisa via Xendit lagi.
		if g := strings.ToLower(strings.TrimSpace(v.String)); v.Valid && (g == "xendit" || g == "midtrans") {
			gateway = g
		}
	}
	gatewayCacheVal = gateway
	gatewayCacheAt = time.Now()
	return gateway
}

// InvalidateGatewayCache memaksa pembacaan ulang setting pada panggilan
// berikutnya (dipanggil setelah admin mengubah toggle).
func InvalidateGatewayCache() {
	gatewayCacheMu.Lock()
	gatewayCacheVal = ""
	gatewayCacheMu.Unlock()
}

// gatewayCreds adalah kredensial efektif untuk satu charge.
type gatewayCreds struct {
	provider    string // "midtrans"
	serverKey   string
	environment string // "sandbox" | "production" (relevan untuk Midtrans)
}

// ErrTenantGatewayNotConfigured: tenant belum BYO gateway. Pemanggil harus
// mengarahkan customer ke metode manual, bukan fallback ke akun platform.
var ErrTenantGatewayNotConfigured = errors.New("tenant belum mengatur payment gateway sendiri")

// ErrLifetimeNoCheckout: tenant Lifetime Deal tak perlu (dan tak boleh) beli paket.
// ErrDowngradeWhileActive: Pro masih aktif → tak bisa beli Starter.
var ErrDowngradeWhileActive = errors.New("Paket Pro-mu masih aktif. Kamu bisa memperpanjang Pro, atau beralih ke Starter setelah masa Pro berakhir")

var ErrLifetimeNoCheckout = errors.New("Akunmu sudah Lifetime Deal, semua fitur Pro aktif selamanya, tidak perlu membeli paket")

// platformGatewayCreds mengambil kredensial gateway PLATFORM (akun Bookinaja)
// dari env. HANYA untuk penagihan subscription (tenant→Bookinaja).
func platformGatewayCreds(ctx context.Context, db *sqlx.DB) gatewayCreds {
	// Key & mode Midtrans platform diatur dari admin panel (fallback env).
	c := platformmidtrans.Resolve(ctx, db)
	return gatewayCreds{provider: "midtrans", serverKey: c.ServerKey, environment: c.Environment}
}

func chargeWithCreds(ctx context.Context, client *http.Client, creds gatewayCreds, redirectURL, orderID string, amount int64, itemName string) (string, string, error) {
	if client == nil {
		client = http.DefaultClient
	}
	return createSnapTransaction(ctx, client, creds.serverKey, creds.environment, orderID, amount, itemName)
}

// CreateGatewayCharge membuat tagihan lewat akun gateway PLATFORM (Bookinaja).
// HANYA untuk subscription (tenant→Bookinaja). Untuk pembayaran customer→tenant
// gunakan CreateTenantCharge.
func CreateGatewayCharge(ctx context.Context, db *sqlx.DB, client *http.Client, redirectURL, orderID string, amount int64, itemName string) (string, string, error) {
	if ActiveGateway(ctx, db) == "xendit" {
		url, err := createXenditInvoice(ctx, client, orderID, amount, itemName, redirectURL)
		return "", url, err
	}
	return chargeWithCreds(ctx, client, platformGatewayCreds(ctx, db), redirectURL, orderID, amount, itemName)
}

// CreateTenantCharge membuat tagihan customer→tenant lewat gateway MILIK TENANT
// (BYO). Mengembalikan ErrTenantGatewayNotConfigured bila tenant belum setup -
// dana tidak boleh jatuh ke akun platform (menghindari status PJP).
func CreateTenantCharge(ctx context.Context, db *sqlx.DB, client *http.Client, tenantID uuid.UUID, redirectURL, orderID string, amount int64, itemName string) (string, string, error) {
	cred, err := paymentgateway.NewRepository(db).GetCredential(ctx, tenantID)
	if err != nil {
		return "", "", err
	}
	if cred == nil || !cred.Usable() || cred.Provider != paymentgateway.ProviderMidtrans {
		// Xendit BYO dipensiunkan → anggap belum terkonfigurasi.
		return "", "", ErrTenantGatewayNotConfigured
	}
	return chargeWithCreds(ctx, client, gatewayCreds{
		provider:    cred.Provider,
		serverKey:   cred.ServerKey,
		environment: cred.Environment,
	}, redirectURL, orderID, amount, itemName)
}

func createSnapTransaction(ctx context.Context, client *http.Client, serverKey, environment, orderID string, amount int64, itemName string) (string, string, error) {
	serverKey = strings.TrimSpace(serverKey)
	if serverKey == "" {
		return "", "", errors.New("MIDTRANS server key is required")
	}

	baseURL := "https://app.sandbox.midtrans.com"
	if strings.ToLower(strings.TrimSpace(environment)) == "production" {
		baseURL = "https://app.midtrans.com"
	}

	body := map[string]any{
		"transaction_details": map[string]any{
			"order_id":     orderID,
			"gross_amount": amount,
		},
		"customer_details": map[string]any{
			"first_name": "Bookinaja",
		},
		"item_details": []map[string]any{
			{
				"id":       orderID,
				"price":    amount,
				"quantity": 1,
				"name":     itemName,
			},
		},
		"credit_card": map[string]any{
			"secure": true,
		},
	}

	b, _ := json.Marshal(body)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+"/snap/v1/transactions", bytes.NewReader(b))
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.SetBasicAuth(serverKey, "")

	resp, err := client.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()

	var out struct {
		Token       string `json:"token"`
		RedirectURL string `json:"redirect_url"`
		ErrorMsgs   any    `json:"error_messages"`
		StatusMsg   string `json:"status_message"`
	}
	rawResp, _ := io.ReadAll(resp.Body)
	if err := json.Unmarshal(rawResp, &out); err != nil {
		return "", "", err
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 || out.Token == "" {
		if len(rawResp) > 0 {
			return "", "", fmt.Errorf("midtrans snap error: http %d: %s", resp.StatusCode, strings.TrimSpace(string(rawResp)))
		}
		if out.StatusMsg != "" {
			return "", "", fmt.Errorf("midtrans snap error: %s", out.StatusMsg)
		}
		return "", "", fmt.Errorf("midtrans snap error: http %d", resp.StatusCode)
	}

	return out.Token, out.RedirectURL, nil
}

// CreateGatewayQRISCharge membuat tagihan langganan (SEKALI BAYAR, bukan
// recurring) via Midtrans CORE API payment_type=qris memakai kredensial
// PLATFORM. Mengembalikan qr_string (untuk dirender klien), qr_url (gambar QR
// Midtrans), dan expiry_time. Settlement tetap lewat webhook Midtrans yang sama
// (HandleNotification) → order langganan lunas.
func CreateGatewayQRISCharge(ctx context.Context, db *sqlx.DB, client *http.Client, orderID string, amount int64, itemName string) (qrString, qrURL, expiry string, err error) {
	if ActiveGateway(ctx, db) == "xendit" {
		qr, exp, err := createXenditQRIS(ctx, client, orderID, amount, itemName)
		return qr, "", exp, err
	}
	creds := platformGatewayCreds(ctx, db)
	if creds.provider != "midtrans" {
		return "", "", "", fmt.Errorf("QRIS Core API butuh gateway Midtrans aktif (sekarang: %s)", creds.provider)
	}
	return createQRISCharge(ctx, client, creds.serverKey, creds.environment, orderID, amount, itemName)
}

// createQRISCharge memanggil Core API /v2/charge (payment_type=qris). Beda dari
// Snap: pakai subdomain api.* (bukan app.*), dan balasannya berisi qr_string +
// actions[generate-qr-code].url, bukan token Snap.
func createQRISCharge(ctx context.Context, client *http.Client, serverKey, environment, orderID string, amount int64, itemName string) (string, string, string, error) {
	if client == nil {
		client = http.DefaultClient
	}
	serverKey = strings.TrimSpace(serverKey)
	if serverKey == "" {
		return "", "", "", errors.New("MIDTRANS server key is required")
	}

	baseURL := "https://api.sandbox.midtrans.com"
	if strings.ToLower(strings.TrimSpace(environment)) == "production" {
		baseURL = "https://api.midtrans.com"
	}

	body := map[string]any{
		"payment_type": "qris",
		"transaction_details": map[string]any{
			"order_id":     orderID,
			"gross_amount": amount,
		},
		"item_details": []map[string]any{
			{"id": orderID, "price": amount, "quantity": 1, "name": itemName},
		},
		"customer_details": map[string]any{"first_name": "Bookinaja"},
		"qris":             map[string]any{"acquirer": "gopay"},
		// Selaraskan masa berlaku QR dengan TTL reuse order (30 mnt) → QR yang
		// dipakai ulang tak basi lebih dulu daripada order-nya.
		"custom_expiry": map[string]any{"expiry_duration": 30, "unit": "minute"},
	}
	b, _ := json.Marshal(body)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+"/v2/charge", bytes.NewReader(b))
	if err != nil {
		return "", "", "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.SetBasicAuth(serverKey, "")

	resp, err := client.Do(req)
	if err != nil {
		return "", "", "", err
	}
	defer resp.Body.Close()

	rawResp, _ := io.ReadAll(resp.Body)
	var out struct {
		StatusCode    string `json:"status_code"`
		StatusMsg     string `json:"status_message"`
		QRString      string `json:"qr_string"`
		ExpiryTime    string `json:"expiry_time"`
		TransactionID string `json:"transaction_id"`
		Actions       []struct {
			Name string `json:"name"`
			URL  string `json:"url"`
		} `json:"actions"`
	}
	if err := json.Unmarshal(rawResp, &out); err != nil {
		return "", "", "", err
	}
	// Midtrans membalas HTTP 200 dgn status_code di body untuk error bisnis.
	switch strings.TrimSpace(out.StatusCode) {
	case "402":
		return "", "", "", errors.New("Pembayaran QRIS belum aktif di akun Midtrans Bookinaja (mode " + environment + "). Coba lagi nanti atau hubungi admin Bookinaja")
	case "401":
		return "", "", "", errors.New("Key Midtrans Bookinaja ditolak (mode " + environment + "). Hubungi admin Bookinaja")
	}
	// Core API sukses charge QRIS = 201 (transaksi dibuat, status pending).
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || out.QRString == "" {
		if len(rawResp) > 0 {
			return "", "", "", fmt.Errorf("midtrans qris error: http %d: %s", resp.StatusCode, strings.TrimSpace(string(rawResp)))
		}
		return "", "", "", fmt.Errorf("midtrans qris error: http %d", resp.StatusCode)
	}

	qrURL := ""
	for _, a := range out.Actions {
		if a.Name == "generate-qr-code" {
			qrURL = a.URL
			break
		}
	}
	// Fallback: kalau action generate-qr-code tak ada, susun URL gambar QR dari
	// transaction_id (format baku Midtrans) → qr_url selalu terisi.
	if qrURL == "" && out.TransactionID != "" {
		qrURL = fmt.Sprintf("%s/v2/qris/%s/qr-code", baseURL, out.TransactionID)
	}
	return out.QRString, qrURL, normalizeMidtransTime(out.ExpiryTime), nil
}

// normalizeMidtransTime: Midtrans mengirim "2006-01-02 15:04:05" (WIB) tanpa
// zona → ubah ke RFC3339 agar klien bisa hitung mundur dengan benar.
// NormalizeMidtransTime = waktu Midtrans (WIB tanpa zona) → RFC3339.
func NormalizeMidtransTime(v string) string { return normalizeMidtransTime(v) }

func normalizeMidtransTime(v string) string {
	v = strings.TrimSpace(v)
	if v == "" {
		return ""
	}
	if _, err := time.Parse(time.RFC3339, v); err == nil {
		return v
	}
	loc := time.FixedZone("WIB", 7*3600)
	t, err := time.ParseInLocation("2006-01-02 15:04:05", v, loc)
	if err != nil {
		return v
	}
	return t.Format(time.RFC3339)
}

func shouldNotifyBookingPayment(previousStatus, newStatus string) bool {
	previousStatus = strings.ToLower(strings.TrimSpace(previousStatus))
	newStatus = strings.ToLower(strings.TrimSpace(newStatus))
	if newStatus != "paid" && newStatus != "settled" {
		return false
	}
	return previousStatus != "partial_paid" && previousStatus != "settled"
}

func parseMidtransAmount(raw string) int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 0
	}
	dec, _, err := big.ParseFloat(raw, 10, 64, big.ToNearestEven)
	if err != nil {
		return 0
	}
	f, _ := dec.Float64()
	return int64(math.Round(f))
}

func amountFromPayloadOrFallback(payloadAmount int64, fallback int64) int64 {
	if payloadAmount > 0 {
		return payloadAmount
	}
	return fallback
}

func mustJSON(v any) []byte {
	b, _ := json.Marshal(v)
	return b
}

func getMetadataString(meta map[string]any, key, fallback string) string {
	value := strings.TrimSpace(fmt.Sprintf("%v", meta[key]))
	if value == "" || value == "<nil>" {
		return fallback
	}
	return value
}

func getMetadataFloat(meta map[string]any, key string) float64 {
	switch v := meta[key].(type) {
	case float64:
		return v
	case float32:
		return float64(v)
	case int:
		return float64(v)
	case int64:
		return float64(v)
	case json.Number:
		num, _ := v.Float64()
		return num
	case string:
		num, _ := strconv.ParseFloat(strings.TrimSpace(v), 64)
		return num
	default:
		return 0
	}
}

func validateBookingSettlementState(status string) error {
	status = strings.ToLower(strings.TrimSpace(status))
	switch status {
	case "active", "ongoing":
		return errors.New("SESI HARUS DIAKHIRI TERLEBIH DAHULU SEBELUM MELAKUKAN PELUNASAN")
	case "completed":
		return nil
	default:
		return errors.New("pelunasan hanya tersedia setelah sesi selesai")
	}
}

func validateManualMethodForScope(methodCode, scope string) error {
	methodCode = strings.ToLower(strings.TrimSpace(methodCode))
	scope = strings.ToLower(strings.TrimSpace(scope))
	if scope == "deposit" && methodCode == "cash" {
		return errors.New("cash / bayar di tempat tidak tersedia untuk pembayaran DP")
	}
	return nil
}

func buildLedgerDedupeKey(sourceType, orderID, transactionID, status, paymentType string) string {
	return strings.ToLower(strings.TrimSpace(sourceType)) + ":" +
		strings.TrimSpace(orderID) + ":" +
		strings.TrimSpace(transactionID) + ":" +
		strings.ToLower(strings.TrimSpace(status)) + ":" +
		strings.ToLower(strings.TrimSpace(paymentType))
}

func mapMidtransStatus(transactionStatus string, fraudStatus string) string {
	switch transactionStatus {
	case "capture":
		if fraudStatus == "challenge" {
			return "pending"
		}
		return "paid"
	case "settlement":
		return "paid"
	case "pending":
		return "pending"
	case "deny":
		return "denied"
	case "cancel":
		return "cancelled"
	case "expire":
		return "expired"
	case "refund", "partial_refund", "chargeback", "partial_chargeback":
		return "failed"
	default:
		return "pending"
	}
}

func addInterval(start time.Time, interval string) time.Time {
	switch strings.ToLower(strings.TrimSpace(interval)) {
	case "annual", "yearly", "year":
		return start.AddDate(1, 0, 0)
	default:
		return start.AddDate(0, 1, 0)
	}
}

func bookingDetailURL(tenantSlug, accessToken string) string {
	return env.PlatformURL(fmt.Sprintf("/user/verify?code=%s", accessToken))
}

// priceFor (method) mengambil harga langganan dengan prioritas: override yang
// diset platform admin di platform_feature_settings key 'plan_pricing', lalu
// fallback ke harga default (fungsi priceFor). Label paket tetap dari default.
func (s *Service) priceFor(ctx context.Context, plan, interval string) (int64, string, error) {
	amount, display, err := priceFor(plan, interval)
	if err != nil {
		return 0, "", err
	}
	var raw json.RawMessage
	if s.db != nil && s.db.GetContext(ctx, &raw,
		`SELECT value_json FROM platform_feature_settings WHERE key = 'plan_pricing' LIMIT 1`) == nil {
		var payload struct {
			Plans map[string]struct {
				Monthly int64 `json:"monthly"`
				Annual  int64 `json:"annual"`
			} `json:"plans"`
		}
		if json.Unmarshal(raw, &payload) == nil {
			if entry, ok := payload.Plans[plan]; ok {
				v := entry.Monthly
				if interval == "annual" {
					v = entry.Annual
				}
				if v > 0 {
					amount = v
				}
			}
		}
	}
	return amount, display, nil
}

func priceFor(plan string, interval string) (int64, string, error) {
	switch plan {
	case "starter":
		if interval == "annual" {
			return 900000, "Bookinaja Starter (Tahunan)", nil
		}
		return 99000, "Bookinaja Starter (Bulanan)", nil
	case "pro":
		if interval == "annual" {
			return 2100000, "Bookinaja Pro (Tahunan)", nil
		}
		return 199000, "Bookinaja Pro (Bulanan)", nil
	default:
		return 0, "", errors.New("plan must be starter or pro")
	}
}

// PlanCatalog mengembalikan harga jual (override-aware) tiap plan × interval,
// untuk ditampilkan app owner agar harga TAMPIL = harga DITAGIH (bukan hardcode
// mobile). Memakai priceFor(method) yang memprioritaskan override plan_pricing.
func (s *Service) PlanCatalog(ctx context.Context) (map[string]map[string]int64, error) {
	out := make(map[string]map[string]int64, 2)
	for _, plan := range []string{"starter", "pro"} {
		monthly, _, err := s.priceFor(ctx, plan, "monthly")
		if err != nil {
			return nil, err
		}
		annual, _, err := s.priceFor(ctx, plan, "annual")
		if err != nil {
			return nil, err
		}
		out[plan] = map[string]int64{"monthly": monthly, "annual": annual}
	}
	return out, nil
}

// realBalanceDue = sisa tagihan nyata (total − dibayar). Kolom balance_due =
// total − max(dibayar, DP), sehingga booking Tanpa DP yang belum bayar hanya
// ditagih (total − DP) lalu ditandai lunas penuh → kurang bayar.
func realBalanceDue(b BookingPaymentSnapshot) float64 {
	if d := b.GrandTotal - b.PaidAmount; d > 0 {
		return d
	}
	return 0
}

// BookingInsight - laporan Booking (ringkasan, okupansi %, heatmap jam main).
func (s *Service) BookingInsight(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (BookingInsightRes, error) {
	return s.repo.BookingInsight(ctx, tenantID, q)
}

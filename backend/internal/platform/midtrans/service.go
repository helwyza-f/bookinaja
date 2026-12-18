package midtrans

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/helwiza/backend/internal/platform/platformmidtrans"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/opsnotify"
	"github.com/helwiza/backend/internal/paymentgateway"
	"github.com/helwiza/backend/internal/platform/env"
	"github.com/helwiza/backend/internal/platform/fonnte"
	platformrealtime "github.com/helwiza/backend/internal/platform/realtime"
	"github.com/helwiza/backend/internal/platform/wamsg"
	"github.com/helwiza/backend/internal/referral"
	"github.com/jmoiron/sqlx"
	"math/big"
)

type Service struct {
	repo          *Repository
	db            *sqlx.DB
	realtime      realtimeBroadcaster
	customerCache customerPortalInvalidator
	notifier      StaffNotifier
	custNotifier  CustomerNotifier
	// bookingAccrual = accrual loyalti terpadu (earn + tukar poin) untuk booking.
	// Idempoten & self-gating di reservation; dipanggil post-commit agar pembayaran
	// gateway juga memicu earn/redeem, tak cuma jalur manual/cash.
	bookingAccrual func(ctx context.Context, bookingID uuid.UUID)
	// orderAccrual = accrual loyalti terpadu untuk order POS/sales (sales.Repository).
	// Idempoten & self-gating; dipanggil post-commit agar pembayaran gateway juga
	// memicu earn/redeem/tebus reward, tak cuma SettleCash/manual.
	orderAccrual func(ctx context.Context, orderID uuid.UUID)
}

// SetBookingAccrualHook menyuntik runner accrual loyalti booking (reservation).
func (s *Service) SetBookingAccrualHook(fn func(context.Context, uuid.UUID)) {
	s.bookingAccrual = fn
}

// SetOrderAccrualHook menyuntik runner accrual loyalti order POS (sales).
func (s *Service) SetOrderAccrualHook(fn func(context.Context, uuid.UUID)) {
	s.orderAccrual = fn
}

func (s *Service) accrueOrder(ctx context.Context, orderID uuid.UUID) {
	if s.orderAccrual != nil && orderID != uuid.Nil {
		s.orderAccrual(ctx, orderID)
	}
}

func (s *Service) accrueBooking(ctx context.Context, bookingID uuid.UUID) {
	if s.bookingAccrual != nil && bookingID != uuid.Nil {
		s.bookingAccrual(ctx, bookingID)
	}
}

// StaffNotifier mengirim push "pesanan masuk" ke staff tenant (diimplementasi
// push.Service). Di-set via SetStaffNotifier (opsional, best-effort).
type StaffNotifier interface {
	NotifyTenantStaff(ctx context.Context, tenantID, excludeOwnerID, title, body string, data map[string]string)
}

// CustomerNotifier menyimpan+push notifikasi ke inbox customer (diimplementasi
// notification.Service). Di-set via SetCustomerNotifier (opsional, best-effort).
type CustomerNotifier interface {
	NotifyCustomer(ctx context.Context, customerID uuid.UUID, typ, title, body string, data map[string]string)
}

// SetStaffNotifier menyuntik notifier push.
func (s *Service) SetStaffNotifier(n StaffNotifier) { s.notifier = n }

// SetCustomerNotifier menyuntik notifier inbox customer.
func (s *Service) SetCustomerNotifier(n CustomerNotifier) { s.custNotifier = n }

type realtimeBroadcaster interface {
	Publish(channel string, event platformrealtime.Event) error
}

type customerPortalInvalidator interface {
	InvalidatePortalCache(ctx context.Context, customerID uuid.UUID)
}

func NewService(db *sqlx.DB, repo *Repository, realtime realtimeBroadcaster, customerCache ...customerPortalInvalidator) *Service {
	var invalidator customerPortalInvalidator
	if len(customerCache) > 0 {
		invalidator = customerCache[0]
	}
	return &Service{db: db, repo: repo, realtime: realtime, customerCache: invalidator}
}

func (s *Service) HandleNotification(ctx context.Context, payload map[string]any) error {
	orderID, _ := payload["order_id"].(string)
	statusCode := fmt.Sprintf("%v", payload["status_code"])
	grossAmount := fmt.Sprintf("%v", payload["gross_amount"])
	signatureKey, _ := payload["signature_key"].(string)
	transactionStatus := strings.ToLower(fmt.Sprintf("%v", payload["transaction_status"]))
	fraudStatus := strings.ToLower(fmt.Sprintf("%v", payload["fraud_status"]))
	paymentType := strings.TrimSpace(fmt.Sprintf("%v", payload["payment_type"]))
	transactionID := strings.TrimSpace(fmt.Sprintf("%v", payload["transaction_id"]))
	if paymentType == "<nil>" {
		paymentType = ""
	}
	if transactionID == "<nil>" {
		transactionID = ""
	}

	logFailure := func(message string, signatureValid bool) {
		_ = s.repo.CreateMidtransNotificationLogDirect(ctx, MidtransNotificationLog{
			OrderID:           orderID,
			TransactionID:     transactionID,
			TransactionStatus: transactionStatus,
			FraudStatus:       fraudStatus,
			PaymentType:       paymentType,
			GrossAmount:       parseMidtransAmount(grossAmount),
			SignatureValid:    signatureValid,
			ProcessingStatus:  "failed",
			ErrorMessage:      message,
			RawPayload:        mustJSON(payload),
			ReceivedAt:        time.Now().UTC(),
		})
	}

	if orderID == "" || statusCode == "" || grossAmount == "" || signatureKey == "" {
		logFailure("invalid midtrans payload", false)
		return errors.New("invalid midtrans payload")
	}

	// Order booking/pesanan yg tak ada di database INI (mis. notifikasi sandbox
	// dikirim ke prod & staging sekaligus) → abaikan dgn 200 agar Midtrans tak
	// terus mengirim ulang. Dulu: nil pointer → panic → 500 berulang.
	if strings.HasPrefix(orderID, "bk-") || strings.HasPrefix(orderID, "so-") {
		if _, err := s.resolveOrderTenant(ctx, orderID); errors.Is(err, ErrUnknownOrder) {
			logFailure("order tidak dikenal di lingkungan ini (diabaikan)", false)
			return ErrUnknownOrder
		}
	}

	// Kunci verifikasi tergantung "siapa yang menagih":
	// - order subscription (sub-) → akun platform (env).
	// - order booking (bk-) / sales (so-) → akun MILIK TENANT (BYO gateway).
	var candidateKeys []string
	if strings.HasPrefix(orderID, "sub-") {
		// Langganan: key platform dari admin panel (sandbox/prod) + env lama.
		candidateKeys = platformmidtrans.VerificationKeys(ctx, s.db)
		if len(candidateKeys) == 0 {
			logFailure("gagal resolve server key midtrans: key platform belum dikonfigurasi", false)
			return errors.New("key midtrans platform belum dikonfigurasi")
		}
	} else {
		// Bookinaja Pay (QRIS akun platform) → key platform; BYO lama → key tenant.
		candidateKeys = platformmidtrans.VerificationKeys(ctx, s.db)
		if serverKey, err := s.resolveMidtransServerKey(ctx, orderID); err == nil {
			candidateKeys = append(candidateKeys, serverKey)
		} else if len(candidateKeys) == 0 {
			logFailure("gagal resolve server key midtrans: "+err.Error(), false)
			return err
		}
	}
	verified := false
	for _, k := range candidateKeys {
		if VerifySignature(orderID, statusCode, grossAmount, signatureKey, k) {
			verified = true
			break
		}
	}
	if !verified {
		logFailure("invalid midtrans signature", false)
		return errors.New("invalid midtrans signature")
	}

	return s.processNotification(ctx, orderID, transactionStatus, fraudStatus, paymentType, transactionID, grossAmount, payload)
}

// ErrUnknownOrder = order_id tak ada di database lingkungan ini (diabaikan, 200).
var ErrUnknownOrder = errors.New("order tidak dikenal di lingkungan ini")

// resolveMidtransServerKey memilih server key untuk verifikasi signature
// berdasarkan prefix order_id. Untuk pembayaran customer→tenant, key diambil
// dari kredensial BYO milik tenant (uang tidak lewat akun platform).
func (s *Service) resolveMidtransServerKey(ctx context.Context, orderID string) (string, error) {
	if strings.HasPrefix(orderID, "sub-") {
		key := platformmidtrans.Resolve(ctx, s.db).ServerKey
		if key == "" {
			return "", errors.New("key midtrans platform belum dikonfigurasi")
		}
		return key, nil
	}
	tenantID, err := s.resolveOrderTenant(ctx, orderID)
	if err != nil {
		return "", err
	}
	cred, err := paymentgateway.NewRepository(s.db).GetCredential(ctx, tenantID)
	if err != nil {
		return "", err
	}
	if cred == nil || cred.Provider != paymentgateway.ProviderMidtrans || strings.TrimSpace(cred.ServerKey) == "" {
		return "", errors.New("kredensial midtrans tenant belum dikonfigurasi")
	}
	return cred.ServerKey, nil
}

// resolveOrderTenant memetakan order_id (id milik kita sendiri) → tenant_id.
func (s *Service) resolveOrderTenant(ctx context.Context, orderID string) (uuid.UUID, error) {
	switch {
	case strings.HasPrefix(orderID, "bk-"):
		bookingID, _, err := ParseBookingOrderID(orderID)
		if err != nil {
			return uuid.Nil, err
		}
		var tid uuid.UUID
		if err := s.db.GetContext(ctx, &tid, `SELECT tenant_id FROM bookings WHERE id = $1 LIMIT 1`, bookingID); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return uuid.Nil, ErrUnknownOrder
			}
			return uuid.Nil, err
		}
		return tid, nil
	case strings.HasPrefix(orderID, "so-"):
		att, err := s.repo.GetSalesOrderPaymentAttemptByGatewayOrderID(ctx, s.db, orderID)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return uuid.Nil, ErrUnknownOrder
			}
			return uuid.Nil, err
		}
		if att == nil {
			return uuid.Nil, ErrUnknownOrder
		}
		return att.TenantID, nil
	default:
		return uuid.Nil, fmt.Errorf("order id tidak dikenal: %s", orderID)
	}
}

// processNotification menjalankan pipeline settlement yang provider-agnostic
// (update booking/sales/subscription, ledger, poin, notifikasi). Dipakai oleh
// Midtrans (setelah verifikasi signature) maupun Xendit (setelah verifikasi
// callback token), dengan status yang sudah dinormalisasi ke kosakata internal.
func (s *Service) processNotification(ctx context.Context, orderID, transactionStatus, fraudStatus, paymentType, transactionID, grossAmount string, payload map[string]any) error {
	newStatus := mapMidtransStatus(transactionStatus, fraudStatus)

	var txIDPtr *string
	if transactionID != "" && transactionID != "<nil>" {
		txIDPtr = &transactionID
	}
	var paymentTypePtr *string
	if paymentType != "" && paymentType != "<nil>" {
		paymentTypePtr = &paymentType
	}

	var notify *BookingNotificationContext
	var notifyMode string
	var salesOrderNotify *SalesOrderRealtimeContext
	var gatewayNotice *gatewayPayNotice
	var accrualBookingID uuid.UUID // booking yang pembayarannya diproses → picu accrual poin
	var accrualOrderID uuid.UUID   // order POS yang pembayarannya lunas → picu accrual poin
	isFinalStatus := transactionStatus == "settlement" || transactionStatus == "capture"
	var subNotify *SubscriptionOrder    // order langganan yg statusnya berubah → realtime
	var referralNotify *referral.Reward // hadiah referral baru → push pengajak + grup ops
	err := s.withTx(ctx, func(tx *sqlx.Tx) error {
		receivedAt := time.Now().UTC()
		logCommon := MidtransNotificationLog{
			OrderID:           orderID,
			TransactionID:     transactionID,
			TransactionStatus: transactionStatus,
			FraudStatus:       fraudStatus,
			PaymentType:       paymentType,
			GrossAmount:       parseMidtransAmount(grossAmount),
			SignatureValid:    true,
			ProcessingStatus:  "received",
			RawPayload:        mustJSON(payload),
			ReceivedAt:        receivedAt,
		}

		if strings.HasPrefix(orderID, "sub-") {
			// Kunci order & catat status sebelumnya: notifikasi settlement yang
			// dikirim ulang Midtrans tidak boleh memperpanjang langganan lagi.
			var prevStatus string
			_ = tx.GetContext(ctx, &prevStatus, `SELECT status FROM billing_orders WHERE order_id = $1 FOR UPDATE`, orderID)
			updated, err := s.repo.UpdateOrderFromMidtrans(ctx, tx, orderID, newStatus, txIDPtr, paymentTypePtr, payload)
			if err != nil {
				logCommon.ProcessingStatus = "failed"
				logCommon.ErrorMessage = err.Error()
				return s.repo.CreateMidtransNotificationLog(ctx, tx, logCommon)
			}
			logCommon.ProcessingStatus = "processed"
			logCommon.TenantID = &updated.TenantID
			logCommon.GrossAmount = updated.Amount
			subNotify = &updated
			if err := s.repo.CreateMidtransNotificationLog(ctx, tx, logCommon); err != nil {
				return err
			}
			if updated.Status != "paid" || !isFinalStatus || prevStatus == "paid" {
				return nil
			}
			now := time.Now().UTC()
			start := now
			var cur struct {
				End    sql.NullTime `db:"end"`
				Plan   string       `db:"plan"`
				Status string       `db:"status"`
			}
			_ = tx.GetContext(ctx, &cur, `SELECT subscription_current_period_end AS "end", LOWER(COALESCE(plan, '')) AS plan, LOWER(COALESCE(subscription_status, '')) AS status FROM tenants WHERE id = $1`, updated.TenantID)
			// Upgrade Starter→Pro: Pro mulai SEKARANG (sisa Starter sudah jadi
			// potongan prorata di checkout). Selain itu perpanjang dari akhir periode.
			upgrade := cur.Plan == "starter" && cur.Status == "active" && strings.EqualFold(updated.Plan, "pro")
			// Bayar saat trial: langganan berbayar mulai SEKARANG (sisa trial
			// hangus) - periode persis sesuai yang dibayar.
			trial := cur.Status == "trial"
			if cur.End.Valid && cur.End.Time.After(now) && !upgrade && !trial {
				start = cur.End.Time
			}
			end := addInterval(start, updated.BillingInterval)
			// Referral v2: bonus untuk yang diajak (pembayaran pertama setelah
			// atribusi) + kredit pending miliknya sebagai pengajak.
			reward, err := referral.OnPaidSubscription(ctx, tx, updated.TenantID, orderID)
			if err != nil {
				return err
			}
			pendingMonths, err := referral.ApplyPendingCredits(ctx, tx, updated.TenantID, orderID)
			if err != nil {
				return err
			}
			if bonus := reward.ReferredMonths + pendingMonths; bonus > 0 {
				end = end.AddDate(0, bonus, 0)
			}
			if err := s.repo.ActivateSubscriptionExec(ctx, tx, updated.TenantID, updated.Plan, start, end); err != nil {
				return err
			}
			if reward.ReferrerID != uuid.Nil {
				if reward.ReferrerExtended {
					s.repo.invalidateTenantCache(ctx, tx, reward.ReferrerID)
				}
				referralNotify = &reward
			}
			return nil
		}
		if strings.HasPrefix(orderID, "bk-") {
			bookingID, paymentKind, err := ParseBookingOrderID(orderID)
			if err != nil {
				logCommon.ProcessingStatus = "failed"
				logCommon.ErrorMessage = err.Error()
				if logErr := s.repo.CreateMidtransNotificationLog(ctx, tx, logCommon); logErr != nil {
					return logErr
				}
				return err
			}
			attempt, err := s.repo.GetBookingPaymentAttemptByGatewayOrderID(ctx, tx, orderID)
			if err != nil {
				return err
			}
			bookingMethod := paymentType
			if attempt != nil && strings.TrimSpace(attempt.MethodCode) != "" {
				bookingMethod = attempt.MethodCode
			}
			var bookingMethodPtr *string
			if bookingMethod != "" {
				bookingMethodPtr = &bookingMethod
			}
			isSettlement := paymentKind == "due"
			// QR sudah lunas/diklaim lalu QiosPay kirim expired/cancel → abaikan
			// (jangan timpa status bayar booking).
			if !isFinalStatus && attempt != nil && (attempt.Status == "paid" || attempt.Status == attemptStatusClaimed) {
				logCommon.BookingID = &bookingID
				logCommon.ProcessingStatus = "ignored"
				return s.repo.CreateMidtransNotificationLog(ctx, tx, logCommon)
			}
			bookingInfo, err := s.repo.GetBookingNotificationContext(ctx, tx, bookingID)
			if err != nil {
				logCommon.ProcessingStatus = "failed"
				logCommon.ErrorMessage = err.Error()
				return s.repo.CreateMidtransNotificationLog(ctx, tx, logCommon)
			}
			logCommon.BookingID = &bookingID
			logCommon.TenantID = &bookingInfo.TenantID
			logCommon.ProcessingStatus = "processed"
			accrualBookingID = bookingID
			if isSettlement {
				if err := s.repo.UpdateBookingSettlementFromMidtrans(ctx, tx, bookingID, newStatus, txIDPtr, bookingMethodPtr, payload); err != nil {
					logCommon.ProcessingStatus = "failed"
					logCommon.ErrorMessage = err.Error()
					return s.repo.CreateMidtransNotificationLog(ctx, tx, logCommon)
				}
				updatedBookingInfo, err := s.repo.GetBookingNotificationContext(ctx, tx, bookingID)
				if err != nil {
					return err
				}
				if isFinalStatus {
					if err := s.repo.UpdatePromoRedemptionStatus(ctx, tx, bookingID, "redeemed"); err != nil {
						return err
					}
				}
				if attempt != nil && isFinalStatus {
					if err := s.repo.MarkBookingPaymentAttemptStatus(ctx, tx, attempt.ID, "paid", txIDPtr, nil); err != nil {
						return err
					}
				}
				if isFinalStatus {
					if err := s.repo.CreateBookingEvent(ctx, tx, bookingInfo, "payment", "payment.settlement.paid", "Pelunasan digital diterima", "Midtrans mengonfirmasi pembayaran pelunasan.", map[string]any{"order_id": orderID, "status": newStatus, "payment_type": paymentType}); err != nil {
						fmt.Printf("[MIDTRANS WEBHOOK] booking event skipped order_id=%s event=payment.settlement.paid error=%v\n", orderID, err)
					}
					if bookingInfo.Status != "completed" {
						if err := s.repo.CreateBookingEvent(ctx, tx, bookingInfo, "system", "session.completed", "Sesi ditutup oleh settlement", "Sistem menandai sesi selesai setelah pelunasan digital.", map[string]any{"from_status": bookingInfo.Status, "to_status": "completed"}); err != nil {
							fmt.Printf("[MIDTRANS WEBHOOK] booking event skipped order_id=%s event=session.completed error=%v\n", orderID, err)
						}
					}
				}
				logCommon.GrossAmount = int64(bookingInfo.GrandTotal)
				if err := s.repo.CreateMidtransNotificationLog(ctx, tx, logCommon); err != nil {
					return err
				}
				if !isFinalStatus {
					return nil
				}
				if done, err := settleHeldCredit(ctx, tx, orderID); err != nil || done {
					return err
				}
				netAmount := amountFromPayloadOrFallback(parseMidtransAmount(grossAmount), int64(bookingInfo.GrandTotal))
				split := s.ledgerSplit(ctx, bookingMethod, "booking_payment", netAmount)
				currentBalance, _ := s.repo.CurrentTenantBalance(ctx, tx, bookingInfo.TenantID, split.Source)
				nextBalance := currentBalance
				if ledgerStatus(ctx) == "settled" { // kredit 'held' (klaim) belum menambah saldo
					nextBalance += split.Net
				}
				if err := s.repo.CreateLedgerEntry(ctx, tx, TenantLedgerEntry{
					TenantID:              bookingInfo.TenantID,
					SourceType:            split.Source,
					SourceID:              &bookingID,
					SourceRef:             orderID,
					MidtransOrderID:       orderID,
					MidtransTransactionID: transactionID,
					TransactionStatus:     newStatus,
					PaymentType:           paymentType,
					Direction:             "credit",
					GrossAmount:           split.Gross,
					NetAmount:             split.Net,
					PlatformFee:           split.Fee,
					ProviderFee:           split.MDR,
					BalanceAfter:          nextBalance,
					Status:                ledgerStatus(ctx),
					DedupeKey:             buildLedgerDedupeKey(split.Source, orderID, transactionID, newStatus, paymentType),
					RawPayload:            mustJSON(payload),
					CreatedAt:             receivedAt,
					UpdatedAt:             receivedAt,
				}); err != nil {
					return err
				}
				if shouldNotifyBookingPayment(bookingInfo.PaymentStatus, newStatus) {
					notify = &updatedBookingInfo
					notifyMode = "settlement"
				}
				// Poin loyalti ditangani modul terpadu via accrueBooking (post-commit).
				// Sistem poin global lama (AwardCustomerBookingPoints) dihapus untuk
				// hindari double-credit; lihat finding audit #2.
				return nil
			}
			if err := s.repo.UpdateBookingPaymentFromMidtrans(ctx, tx, bookingID, newStatus, txIDPtr, bookingMethodPtr, payload); err != nil {
				logCommon.ProcessingStatus = "failed"
				logCommon.ErrorMessage = err.Error()
				return s.repo.CreateMidtransNotificationLog(ctx, tx, logCommon)
			}
			updatedBookingInfo, err := s.repo.GetBookingNotificationContext(ctx, tx, bookingID)
			if err != nil {
				return err
			}
			if isFinalStatus {
				if err := s.repo.UpdatePromoRedemptionStatus(ctx, tx, bookingID, "redeemed"); err != nil {
					return err
				}
			}
			if attempt != nil && isFinalStatus {
				if err := s.repo.MarkBookingPaymentAttemptStatus(ctx, tx, attempt.ID, "paid", txIDPtr, nil); err != nil {
					return err
				}
			}
			if isFinalStatus {
				if err := s.repo.CreateBookingEvent(ctx, tx, bookingInfo, "payment", "payment.dp.paid", "DP digital diterima", "Midtrans mengonfirmasi pembayaran DP.", map[string]any{"order_id": orderID, "status": newStatus, "payment_type": paymentType}); err != nil {
					fmt.Printf("[MIDTRANS WEBHOOK] booking event skipped order_id=%s event=payment.dp.paid error=%v\n", orderID, err)
				}
				if bookingInfo.Status == "pending" {
					if err := s.repo.CreateBookingEvent(ctx, tx, bookingInfo, "system", "booking.confirmed", "Booking dikonfirmasi", "Sistem mengonfirmasi booking setelah DP diterima.", map[string]any{"from_status": "pending", "to_status": "confirmed"}); err != nil {
						fmt.Printf("[MIDTRANS WEBHOOK] booking event skipped order_id=%s event=booking.confirmed error=%v\n", orderID, err)
					}
				}
			}
			logCommon.GrossAmount = int64(bookingInfo.DepositAmount)
			if err := s.repo.CreateMidtransNotificationLog(ctx, tx, logCommon); err != nil {
				return err
			}
			if !isFinalStatus {
				return nil
			}
			if done, err := settleHeldCredit(ctx, tx, orderID); err != nil || done {
				return err
			}
			netAmount := amountFromPayloadOrFallback(parseMidtransAmount(grossAmount), int64(bookingInfo.DepositAmount))
			split := s.ledgerSplit(ctx, bookingMethod, "booking_payment", netAmount)
			currentBalance, _ := s.repo.CurrentTenantBalance(ctx, tx, bookingInfo.TenantID, split.Source)
			nextBalance := currentBalance
			if ledgerStatus(ctx) == "settled" { // kredit 'held' (klaim) belum menambah saldo
				nextBalance += split.Net
			}
			if err := s.repo.CreateLedgerEntry(ctx, tx, TenantLedgerEntry{
				TenantID:              bookingInfo.TenantID,
				SourceType:            split.Source,
				SourceID:              &bookingID,
				SourceRef:             orderID,
				MidtransOrderID:       orderID,
				MidtransTransactionID: transactionID,
				TransactionStatus:     newStatus,
				PaymentType:           paymentType,
				Direction:             "credit",
				GrossAmount:           split.Gross,
				NetAmount:             split.Net,
				PlatformFee:           split.Fee,
				ProviderFee:           split.MDR,
				BalanceAfter:          nextBalance,
				Status:                ledgerStatus(ctx),
				DedupeKey:             buildLedgerDedupeKey(split.Source, orderID, transactionID, newStatus, paymentType),
				RawPayload:            mustJSON(payload),
				CreatedAt:             receivedAt,
				UpdatedAt:             receivedAt,
			}); err != nil {
				return err
			}
			if shouldNotifyBookingPayment(bookingInfo.PaymentStatus, newStatus) {
				notify = &updatedBookingInfo
				notifyMode = "deposit"
			}
			// Poin loyalti ditangani modul terpadu via accrueBooking (post-commit).
			// Poin global lama dihapus untuk hindari double-credit (audit #2).
			return nil
		}
		if strings.HasPrefix(orderID, "so-") {
			salesOrderID, _, err := ParseSalesOrderPaymentOrderID(orderID)
			if err != nil {
				logCommon.ProcessingStatus = "failed"
				logCommon.ErrorMessage = err.Error()
				if logErr := s.repo.CreateMidtransNotificationLog(ctx, tx, logCommon); logErr != nil {
					return logErr
				}
				return err
			}
			attempt, err := s.repo.GetSalesOrderPaymentAttemptByGatewayOrderID(ctx, tx, orderID)
			if err != nil {
				return err
			}
			if attempt != nil {
				logCommon.TenantID = &attempt.TenantID
				logCommon.GrossAmount = attempt.Amount
			}
			salesMethod := paymentType
			if attempt != nil && strings.TrimSpace(attempt.MethodCode) != "" {
				salesMethod = attempt.MethodCode
			}
			var salesMethodPtr *string
			if salesMethod != "" {
				salesMethodPtr = &salesMethod
			}
			// QRIS lunas → TAMBAHKAN nominal QR yg dibayar (lihat
			// ApplySalesOrderGatewayPayment). Retry webhook (attempt sudah
			// paid) tak menambah lagi.
			paidInFull := isFinalStatus
			// Klaim QRIS manual: nominal sudah ditambahkan saat kasir klaim →
			// settlement (webhook menyusul / approve admin) cukup kredit ledger.
			claimed := attempt != nil && attempt.Status == attemptStatusClaimed
			if attempt != nil && isFinalStatus {
				if claimed {
					if err := markClaimApprovedTx(ctx, tx, attempt.ID); err != nil {
						return err
					}
				} else if attempt.Status != "paid" {
					res, err := s.repo.ApplySalesOrderGatewayPayment(ctx, tx, salesOrderID, attempt.Amount, salesMethodPtr)
					if err != nil {
						return err
					}
					paidInFull = res.Kind == midtransGatewayPaid || res.Kind == midtransGatewayDuplicate
					if res.Kind == midtransGatewayPaid && attempt.CloseOnPaid {
						if err := s.repo.CloseSalesOrderAfterGatewayPaid(ctx, tx, salesOrderID, attempt.TenantID); err != nil {
							return err
						}
					}
					if res.Kind != midtransGatewayPaid {
						gatewayNotice = &gatewayPayNotice{TenantID: attempt.TenantID, OrderID: salesOrderID,
							Number: res.Number, Amount: attempt.Amount, Kind: res.Kind, Balance: res.Balance}
					}
				}
			} else if isFinalStatus {
				// Tanpa attempt (data lama): lunasi penuh seperti dulu.
				if err := s.repo.UpdateSalesOrderSettlementFromMidtrans(ctx, tx, salesOrderID, newStatus, salesMethodPtr); err != nil {
					return err
				}
			} else if attempt != nil && attempt.Status != "paid" && attempt.Status != "rejected" && !claimed && (newStatus == "expired" || newStatus == "cancelled" || newStatus == "denied") {
				// QR kedaluwarsa/batal: cukup tandai attempt. Pesanan TIDAK
				// disentuh - masih bisa dibayar QR baru / metode lain. Attempt yg
				// sudah ditolak kasir (klaim QRIS manual) jangan ditimpa "expired".
				if err := s.repo.MarkSalesOrderPaymentAttemptStatus(ctx, tx, attempt.ID, newStatus, txIDPtr); err != nil {
					return err
				}
			}
			if isFinalStatus {
				accrualOrderID = salesOrderID // lunas → picu accrual loyalti post-commit
			}
			if attempt != nil && isFinalStatus {
				if err := s.repo.MarkSalesOrderPaymentAttemptStatus(ctx, tx, attempt.ID, "paid", txIDPtr); err != nil {
					return err
				}
				if attempt.Status != "paid" && !claimed { // retry webhook / klaim → event sudah ada
					if err := s.repo.RecordSalesOrderGatewayPaid(ctx, tx, salesOrderID, attempt.TenantID, attempt.Amount, attempt.MethodCode, orderID); err != nil {
						return err
					}
				}
			}
			logCommon.ProcessingStatus = "processed"
			if err := s.repo.CreateMidtransNotificationLog(ctx, tx, logCommon); err != nil {
				return err
			}
			// Sudah ada kredit utk QR ini (mis. klaim disetujui lalu webhook
			// asli menyusul dgn transaction id lain) → jangan kredit dobel.
			var credited bool
			if attempt != nil && isFinalStatus {
				if err := tx.GetContext(ctx, &credited, `SELECT EXISTS (SELECT 1 FROM tenant_ledger_entries
					WHERE source_ref = $1 AND direction = 'credit' AND source_type LIKE 'bpay_%')`, orderID); err != nil {
					return err
				}
			}
			if attempt != nil && isFinalStatus && !credited {
				netAmount := amountFromPayloadOrFallback(parseMidtransAmount(grossAmount), attempt.Amount)
				split := s.ledgerSplit(ctx, salesMethod, "sales_order_payment", netAmount)
				currentBalance, _ := s.repo.CurrentTenantBalance(ctx, tx, attempt.TenantID, split.Source)
				nextBalance := currentBalance
				if ledgerStatus(ctx) == "settled" { // kredit 'held' (klaim) belum menambah saldo
					nextBalance += split.Net
				}
				if err := s.repo.CreateLedgerEntry(ctx, tx, TenantLedgerEntry{
					TenantID:              attempt.TenantID,
					SourceType:            split.Source,
					SourceID:              &salesOrderID,
					SourceRef:             orderID,
					MidtransOrderID:       orderID,
					MidtransTransactionID: transactionID,
					TransactionStatus:     newStatus,
					PaymentType:           paymentType,
					Direction:             "credit",
					GrossAmount:           split.Gross,
					NetAmount:             split.Net,
					PlatformFee:           split.Fee,
					ProviderFee:           split.MDR,
					BalanceAfter:          nextBalance,
					Status:                "settled",
					DedupeKey:             buildLedgerDedupeKey(split.Source, orderID, transactionID, newStatus, paymentType),
					RawPayload:            mustJSON(payload),
					CreatedAt:             receivedAt,
					UpdatedAt:             receivedAt,
				}); err != nil {
					return err
				}
			}
			if attempt != nil {
				salesOrderNotify = &SalesOrderRealtimeContext{
					OrderID:       salesOrderID,
					TenantID:      attempt.TenantID,
					CustomerID:    attempt.CustomerID,
					PaymentStatus: newStatus,
					PaidInFull:    paidInFull,
					PaymentMethod: salesMethod,
				}
			}
			return nil
		}
		logCommon.ProcessingStatus = "ignored"
		if err := s.repo.CreateMidtransNotificationLog(ctx, tx, logCommon); err != nil {
			return err
		}
		return nil
	})

	if err != nil {
		return err
	}
	// Pembayaran booking/order via gateway diproses → picu accrual loyalti terpadu
	// (earn + tukar poin). Post-commit; no-op bila belum lunas.
	s.accrueBooking(ctx, accrualBookingID)
	s.accrueOrder(ctx, accrualOrderID)
	if subNotify != nil {
		s.emitSubscriptionRealtime(orderID, *subNotify)
	}
	if referralNotify != nil {
		s.notifyReferralReward(*referralNotify)
	}
	if notify != nil {
		eventType := "payment.dp.paid"
		if notifyMode == "settlement" {
			eventType = "payment.settlement.paid"
		}
		s.emitBookingPaymentRealtime(eventType, *notify, notifyMode)
		_ = s.sendBookingPaymentWhatsApp(ctx, *notify, notifyMode)
	}
	if salesOrderNotify != nil {
		eventType := "payment.pending"
		if salesOrderNotify.PaidInFull {
			eventType = "payment.settlement.paid"
		}
		s.emitSalesOrderRealtime(eventType, *salesOrderNotify)
	}
	if gatewayNotice != nil && s.notifier != nil {
		d := *gatewayNotice
		title, body := "", ""
		switch d.Kind {
		case midtransGatewayDuplicate:
			title = "Pembayaran ganda terdeteksi"
			body = fmt.Sprintf("Pesanan %s sudah lunas, tapi QRIS Rp%s ikut dibayar. Kembalikan kelebihan bayar dari detail pesanan.", d.Number, formatRupiahPlain(d.Amount))
		case midtransGatewayCancelled:
			title = "QRIS masuk di pesanan batal"
			body = fmt.Sprintf("Pesanan %s sudah dibatalkan, tapi QRIS Rp%s dibayar. Kembalikan dana ke pelanggan dari detail pesanan.", d.Number, formatRupiahPlain(d.Amount))
		case midtransGatewayPartial:
			title = "Pembayaran QRIS belum penuh"
			body = fmt.Sprintf("Pesanan %s dibayar Rp%s lewat QR lama, masih kurang Rp%s. Tagih sisanya.", d.Number, formatRupiahPlain(d.Amount), formatRupiahPlain(d.Balance))
		}
		data := map[string]string{"type": "payment.gateway." + d.Kind, "order_id": d.OrderID.String()}
		go s.notifier.NotifyTenantStaff(context.Background(), d.TenantID.String(), "", title, body, data)
	}
	return nil
}

const (
	midtransGatewayPaid      = GatewayPayPaid
	midtransGatewayPartial   = GatewayPayPartial
	midtransGatewayDuplicate = GatewayPayDuplicate
	midtransGatewayCancelled = GatewayPayCancelled
)

// gatewayPayNotice = QRIS lunas yg perlu perhatian staf (dobel / batal / kurang).
type gatewayPayNotice struct {
	TenantID uuid.UUID
	OrderID  uuid.UUID
	Number   string
	Amount   int64
	Kind     string
	Balance  int64
}

func formatRupiahPlain(v int64) string {
	raw := fmt.Sprintf("%d", v)
	out := make([]byte, 0, len(raw)+len(raw)/3)
	for i := range raw {
		if i > 0 && (len(raw)-i)%3 == 0 {
			out = append(out, '.')
		}
		out = append(out, raw[i])
	}
	return string(out)
}

type SalesOrderRealtimeContext struct {
	OrderID       uuid.UUID
	TenantID      uuid.UUID
	CustomerID    *uuid.UUID
	PaymentStatus string
	PaidInFull    bool
	PaymentMethod string
}

func (s *Service) emitBookingPaymentRealtime(eventType string, info BookingNotificationContext, mode string) {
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
		"payment_mode": mode,
	}

	_ = s.realtime.Publish(platformrealtime.TenantBookingsChannel(info.TenantID.String()), event)
	_ = s.realtime.Publish(platformrealtime.TenantBookingChannel(info.TenantID.String(), info.BookingID.String()), event)
	_ = s.realtime.Publish(platformrealtime.TenantDashboardChannel(info.TenantID.String()), event)
	_ = s.realtime.Publish(platformrealtime.CustomerBookingsChannel(info.CustomerID.String()), event)
	_ = s.realtime.Publish(platformrealtime.CustomerBookingChannel(info.CustomerID.String(), info.BookingID.String()), event)

	// Booking/pembayaran online dari customer → push ke staff (best-effort, async).
	if s.notifier != nil {
		data := map[string]string{"type": eventType, "booking_id": info.BookingID.String()}
		go s.notifier.NotifyTenantStaff(context.Background(), info.TenantID.String(), "", "Booking baru", "Ada booking/pembayaran baru masuk.", data)
	}

	// Konfirmasi pembayaran → notifikasi ke inbox customer (best-effort, async).
	if s.custNotifier != nil && info.CustomerID != uuid.Nil {
		data := map[string]string{"booking_id": info.BookingID.String()}
		go s.custNotifier.NotifyCustomer(context.Background(), info.CustomerID, "booking_paid",
			"Pembayaran diterima", "Pembayaran booking kamu sudah kami terima. Sampai jumpa!", data)
	}
}

func (s *Service) emitSalesOrderRealtime(eventType string, info SalesOrderRealtimeContext) {
	if info.CustomerID != nil && s.customerCache != nil {
		s.customerCache.InvalidatePortalCache(context.Background(), *info.CustomerID)
	}
	if s.realtime == nil {
		return
	}

	event := platformrealtime.NewEvent(eventType)
	event.TenantID = info.TenantID.String()
	event.EntityType = "order"
	event.EntityID = info.OrderID.String()
	event.Summary = map[string]any{
		"payment_status": info.PaymentStatus,
		"payment_method": info.PaymentMethod,
	}
	if info.PaidInFull {
		event.Summary["status"] = "paid"
		event.Summary["balance_due"] = 0
	}
	event.Refs = map[string]any{
		"order_id": info.OrderID.String(),
	}

	// Staf (kasir web/mobile, dashboard) ikut ter-update saat pembayaran
	// gateway masuk - sebelumnya hanya channel customer.
	tenantID := info.TenantID.String()
	_ = s.realtime.Publish(platformrealtime.TenantOrdersChannel(tenantID), event)
	_ = s.realtime.Publish(platformrealtime.TenantDashboardChannel(tenantID), event)

	if info.CustomerID != nil {
		customerID := info.CustomerID.String()
		event.Refs["customer_id"] = customerID
		_ = s.realtime.Publish(platformrealtime.CustomerOrdersChannel(customerID), event)
		_ = s.realtime.Publish(platformrealtime.CustomerOrderChannel(customerID, info.OrderID.String()), event)
	}

	if info.PaidInFull && s.notifier != nil {
		data := map[string]string{"type": eventType, "order_id": info.OrderID.String()}
		go s.notifier.NotifyTenantStaff(context.Background(), tenantID, "", "Pembayaran diterima", "Pembayaran QRIS pesanan sudah lunas.", data)
	}
}

func (s *Service) sendBookingPaymentWhatsApp(ctx context.Context, info BookingNotificationContext, mode string) error {
	if info.CustomerPhone == "" {
		return nil
	}

	detailURL := env.PlatformURL("/user/verify?code=" + info.AccessToken.String())
	pay := wamsg.Payment{GrandTotal: info.GrandTotal, Deposit: info.DepositAmount, Paid: info.PaidAmount}
	msg := wamsg.PaymentReceived(info.CustomerName, wamsg.PaymentNote(mode), info.BookingID.String(), info.ResourceName, pay, detailURL)
	_, _ = fonnte.SendAutoForTenant(info.TenantID.String(), info.CustomerPhone, msg)
	return nil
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

func buildLedgerDedupeKey(sourceType, orderID, transactionID, status, paymentType string) string {
	return strings.ToLower(strings.TrimSpace(sourceType)) + ":" +
		strings.TrimSpace(orderID) + ":" +
		strings.TrimSpace(transactionID) + ":" +
		strings.ToLower(strings.TrimSpace(status)) + ":" +
		strings.ToLower(strings.TrimSpace(paymentType))
}

// notifyReferralReward: push ke tim pengajak + grup WA ops (best-effort, async).
func (s *Service) notifyReferralReward(r referral.Reward) {
	monthsText := fmt.Sprintf("%d bulan", r.ReferrerMonths)
	var body string
	switch r.ReferrerStatus {
	case "applied":
		body = fmt.Sprintf("%s mulai berlangganan. Langgananmu diperpanjang %s gratis.", r.ReferredName, monthsText)
	case "pending":
		body = fmt.Sprintf("%s mulai berlangganan. Kamu dapat %s gratis, otomatis ditambahkan saat kamu berlangganan.", r.ReferredName, monthsText)
	case "repeat":
		body = fmt.Sprintf("%s (bisnis tambahan dari owner yang sudah kamu ajak) mulai berlangganan. Bonus pengajak hanya untuk owner baru.", r.ReferredName)
	default:
		body = fmt.Sprintf("%s mulai berlangganan lewat kode undanganmu. Kuota hadiah 12 bulan terakhir sudah penuh.", r.ReferredName)
	}
	if s.notifier != nil {
		go s.notifier.NotifyTenantStaff(context.Background(), r.ReferrerID.String(), "",
			"Ajakanmu berhasil", body, map[string]string{"type": "referral_reward", "url": "/admin/settings/referral"})
	}
	opsnotify.Notify(opsnotify.EventReferral, fmt.Sprintf("Referral berhasil: %s <- %s (pengajak %s, %s)",
		r.ReferredName, r.ReferrerName, r.ReferrerStatus, monthsText))
}

func addInterval(start time.Time, interval string) time.Time {
	switch strings.ToLower(strings.TrimSpace(interval)) {
	case "annual", "yearly", "year":
		return start.AddDate(1, 0, 0)
	default:
		return start.AddDate(0, 1, 0)
	}
}

func shouldNotifyBookingPayment(previousStatus, newStatus string) bool {
	previousStatus = strings.ToLower(strings.TrimSpace(previousStatus))
	newStatus = strings.ToLower(strings.TrimSpace(newStatus))
	if newStatus != "paid" && newStatus != "settled" {
		return false
	}
	return previousStatus != "partial_paid" && previousStatus != "settled"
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

// ledgerSplitResult = pecahan dana satu pembayaran untuk ledger.
type ledgerSplitResult struct {
	Source               string
	Gross, MDR, Fee, Net int64
}

// ledgerSplit: pembayaran Bookinaja Pay (QRIS akun platform) dicatat sbg dana
// milik tenant (source bpay_*) dgn potongan MDR + fee Bookinaja; BYO lama
// tetap source default tanpa potongan (dana sudah di akun tenant sendiri).
func (s *Service) ledgerSplit(ctx context.Context, method, defaultSource string, gross int64) ledgerSplitResult {
	if strings.TrimSpace(method) != bpay.Method {
		return ledgerSplitResult{Source: defaultSource, Gross: gross, Net: gross}
	}
	mdr, fee, net := bpay.Load(ctx, s.db).Fees(gross)
	src := bpay.LedgerSourceBooking
	if defaultSource == "sales_order_payment" {
		src = bpay.LedgerSourceOrder
	}
	return ledgerSplitResult{Source: src, Gross: gross, MDR: mdr, Fee: fee, Net: net}
}

// HandleXenditNotification memetakan callback Xendit (invoice ATAU pembayaran
// QR Codes API) ke pipeline settlement bersama (processNotification).
// Verifikasi x-callback-token dilakukan di handler.
func (s *Service) HandleXenditNotification(ctx context.Context, payload map[string]any) error {
	str := func(m map[string]any, k string) string {
		v, ok := m[k]
		if !ok || v == nil {
			return ""
		}
		return strings.TrimSpace(fmt.Sprintf("%v", v))
	}
	var orderID, xStatus, txID, payType, amount string
	event := strings.ToLower(str(payload, "event"))
	if data, ok := payload["data"].(map[string]any); ok && (strings.HasPrefix(event, "payment") || strings.HasPrefix(event, "qr.")) {
		// Payments API v3: {event:"payment.capture"|"payment.failure"|
		// "payment_request.expiry", data:{reference_id,status,payment_id|
		// payment_request_id,request_amount,channel_code}}. Juga QR Codes lama.
		orderID, xStatus = str(data, "reference_id"), strings.ToUpper(str(data, "status"))
		txID = str(data, "payment_id")
		if txID == "" {
			txID = str(data, "payment_request_id")
		}
		if txID == "" {
			txID = str(data, "id")
		}
		amount = str(data, "request_amount")
		if amount == "" {
			amount = str(data, "amount")
		}
		payType = strings.ToLower(str(data, "channel_code"))
		if payType == "" {
			payType = "qris"
		}
		switch {
		case strings.HasSuffix(event, ".expiry"):
			xStatus = "EXPIRED"
		case strings.HasSuffix(event, ".failure"):
			xStatus = "FAILED"
		case event == "payment.capture" && xStatus == "":
			xStatus = "SUCCEEDED"
		}
	} else {
		// Invoice: {external_id,status,id,payment_channel,amount|paid_amount}
		orderID, xStatus, txID = str(payload, "external_id"), strings.ToUpper(str(payload, "status")), str(payload, "id")
		payType = str(payload, "payment_channel")
		if payType == "" {
			payType = str(payload, "payment_method")
		}
		amount = str(payload, "paid_amount")
		if amount == "" {
			amount = str(payload, "amount")
		}
	}
	if orderID == "" {
		return errors.New("invalid xendit payload: reference/external id kosong")
	}
	var transactionStatus string
	switch xStatus {
	case "PAID", "SETTLED", "SUCCEEDED", "COMPLETED":
		transactionStatus = "settlement"
	case "EXPIRED":
		transactionStatus = "expire"
	case "FAILED":
		transactionStatus = "deny"
	default:
		transactionStatus = "pending"
	}
	return s.processNotification(ctx, orderID, transactionStatus, "accept", payType, txID, amount, payload)
}

// emitSubscriptionRealtime: kabari layar bayar langganan (mobile/web) bahwa
// status order berubah - klien cukup cek ulang status, tanpa polling rapat.
func (s *Service) emitSubscriptionRealtime(orderID string, order SubscriptionOrder) {
	if s.realtime == nil {
		return
	}
	tenantID := order.TenantID.String()
	ev := platformrealtime.NewEvent("subscription.order.updated")
	ev.TenantID = tenantID
	ev.Channel = platformrealtime.TenantDashboardChannel(tenantID)
	ev.EntityType = "subscription_order"
	ev.EntityID = orderID
	ev.Summary = map[string]any{"status": order.Status, "plan": order.Plan}
	_ = s.realtime.Publish(ev.Channel, ev)
}

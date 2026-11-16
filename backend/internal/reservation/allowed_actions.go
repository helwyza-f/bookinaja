package reservation

import (
	"strings"
	"time"
)

// computeAllowedActions menurunkan aksi admin yang sah dari state booking.
// Aturannya HARUS selaras validateBookingTransition, SettleCash &
// validateBookingSettlementState — klien tak lagi menebak sendiri.
func computeAllowedActions(d *BookingDetail, now time.Time, serverReceipt bool) *BookingAllowedActions {
	status := strings.ToLower(strings.TrimSpace(d.Status))
	if status == "ongoing" {
		status = "active"
	}
	pay := strings.ToLower(strings.TrimSpace(d.PaymentStatus))
	pendingVerify := pay == "awaiting_verification"
	for _, a := range d.PaymentAttempts {
		st := strings.ToLower(a.Status)
		if st == "submitted" || st == "awaiting_verification" {
			pendingVerify = true
		}
	}
	settled := pay == "settled" || (pay == "paid" && d.BalanceDue <= 0)
	hasPaidDp := pay == "partial_paid" || pay == "paid" || pay == "settled" || d.DepositAmount <= 0
	notStarted := status == "pending" || status == "confirmed"
	needDeposit := notStarted && d.DepositAmount > 0 && !hasPaidDp && !pendingVerify && !d.DepositOverrideActive
	hasBalance := d.BalanceDue > 0 && !settled && !pendingVerify

	return &BookingAllowedActions{
		// Konfirmasi manual. Bila DP masih terutang, klien menamainya "Kunci slot
		// (DP menyusul)": slot terkunci dari auto-batal, DP tetap ditagih
		// (Start tetap butuh DP / override).
		Confirm:           status == "pending" && !pendingVerify,
		Start:             notStarted && (hasPaidDp || d.DepositOverrideActive),
		Complete:          status == "active",
		CompleteAndSettle: status == "active" && hasBalance,
		Cancel:            notStarted,
		Reschedule:        notStarted,
		NoShow:            status == "confirmed" && !d.StartTime.IsZero() && now.After(d.StartTime),
		RecordDeposit:     needDeposit,
		OverrideDeposit:   needDeposit,
		Settle:            status == "completed" && hasBalance,
		Extend:            status == "active",
		SendReceipt:       settled,
		SendReceiptServer: settled && serverReceipt,
		NeedsRefund:       d.NeedsRefund,
		EditItems:         (status == "active" || status == "completed") && !settled && !pendingVerify,
	}
}

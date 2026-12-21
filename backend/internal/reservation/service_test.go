package reservation

import (
	"strings"
	"testing"
	"time"

	"github.com/helwiza/backend/internal/platform/wamsg"
)

func TestCalculateDepositAmountUsesMinimumThreshold(t *testing.T) {
	if got := calculateDepositAmount(12000, true, 40); got != 10000 {
		t.Fatalf("calculateDepositAmount(12000) = %f, want 10000", got)
	}
}

func TestCalculateDepositAmountNeverExceedsGrandTotal(t *testing.T) {
	if got := calculateDepositAmount(8000, true, 40); got != 8000 {
		t.Fatalf("calculateDepositAmount(8000) = %f, want 8000", got)
	}
}

func TestCalculateDepositAmountCanBeDisabled(t *testing.T) {
	if got := calculateDepositAmount(120000, false, 40); got != 0 {
		t.Fatalf("calculateDepositAmount(120000, false, 40) = %f, want 0", got)
	}
}

func TestValidateBookingTransitionRequiresRecordedDepositBeforeActivation(t *testing.T) {
	err := validateBookingTransition("pending", "active", "pending", 15000, false)
	if err == nil {
		t.Fatal("validateBookingTransition() error = nil, want DP validation error")
	}
}

func TestValidateBookingTransitionAllowsActivationWhenDepositPaid(t *testing.T) {
	if err := validateBookingTransition("pending", "active", "partial_paid", 15000, false); err != nil {
		t.Fatalf("validateBookingTransition() error = %v, want nil", err)
	}
}

func TestValidateBookingTransitionAllowsActivationWhenDepositOverrideActive(t *testing.T) {
	if err := validateBookingTransition("pending", "active", "pending", 15000, true); err != nil {
		t.Fatalf("validateBookingTransition() error = %v, want nil when override active", err)
	}
}

func TestValidateBookingTransitionAllowsCompletionOnlyFromActive(t *testing.T) {
	if err := validateBookingTransition("confirmed", "completed", "paid", 0, false); err == nil {
		t.Fatal("validateBookingTransition() error = nil, want invalid completion error")
	}
}

func TestValidateBookingTransitionAllowsCancellationOnlyBeforeSessionStarts(t *testing.T) {
	if err := validateBookingTransition("pending", "cancelled", "pending", 0, false); err != nil {
		t.Fatalf("validateBookingTransition() error = %v, want nil for pending cancellation", err)
	}
	if err := validateBookingTransition("confirmed", "cancelled", "pending", 0, false); err != nil {
		t.Fatalf("validateBookingTransition() error = %v, want nil for confirmed cancellation", err)
	}
}

func TestValidateBookingTransitionRejectsCancellationAfterSessionStarts(t *testing.T) {
	if err := validateBookingTransition("active", "cancelled", "partial_paid", 15000, false); err == nil {
		t.Fatal("validateBookingTransition() error = nil, want invalid cancellation error")
	}
}

func TestResolveBookingLifecycleUsesPendingAndDepositForScheduled(t *testing.T) {
	status, deposit, paid, balance, paymentStatus, paymentMethod := resolveBookingLifecycle(
		120000,
		"partial",
		40,
	)

	if status != "pending" {
		t.Fatalf("status = %s, want pending", status)
	}
	if deposit <= 0 {
		t.Fatalf("deposit = %f, want positive deposit", deposit)
	}
	if paid != 0 {
		t.Fatalf("paid = %f, want 0", paid)
	}
	if paymentStatus != "pending" {
		t.Fatalf("paymentStatus = %s, want pending", paymentStatus)
	}
	if paymentMethod != "" {
		t.Fatalf("paymentMethod = %s, want empty", paymentMethod)
	}
	if balance != 120000-deposit {
		t.Fatalf("balance = %f, want %f", balance, 120000-deposit)
	}
}

func TestResolveBookingLifecycleFreeBookingConfirmedPaidNoHold(t *testing.T) {
	// Booking gratis (total 0) harus langsung confirmed+lunas di SEMUA mode bayar,
	// agar tak di-pending+hold lalu di-auto-cancel scheduler (BOGO beli 1 gratis 1).
	for _, mode := range []string{"full", "partial", "none"} {
		status, deposit, paid, balance, paymentStatus, _ := resolveBookingLifecycle(0, mode, 40)
		if status != "confirmed" {
			t.Fatalf("mode %s: status = %s, want confirmed", mode, status)
		}
		if paymentStatus != "paid" {
			t.Fatalf("mode %s: paymentStatus = %s, want paid", mode, paymentStatus)
		}
		if deposit != 0 || paid != 0 || balance != 0 {
			t.Fatalf("mode %s: deposit/paid/balance = %f/%f/%f, want 0/0/0", mode, deposit, paid, balance)
		}
	}
}

func TestNormalizeBookingFinancialsBogoFreeStaysZero(t *testing.T) {
	// Booking gratis via aturan/BOGO: line dasar 30rb, diskon aturan -30rb.
	// Rekompute harus hasil grand 0 & sisa 0 (bukan menggelembung balik ke 30rb).
	b := Booking{
		GrandTotal:          0,
		BalanceDue:          0,
		PaidAmount:          0,
		DiscountAmount:      0,
		PricingRuleDiscount: -30000,
		PaymentStatus:       "paid",
	}
	normalizeBookingFinancials(&b, 30000, 0)
	if b.GrandTotal != 0 {
		t.Fatalf("grand = %f, want 0", b.GrandTotal)
	}
	if b.BalanceDue != 0 {
		t.Fatalf("balance = %f, want 0", b.BalanceDue)
	}
}

func TestNormalizeBookingFinancialsRuleDiscountComputesEffectiveTotal(t *testing.T) {
	// Diskon aturan parsial (-10rb dari 30rb) → grand & sisa efektif 20rb.
	b := Booking{
		GrandTotal:          0,
		PricingRuleDiscount: -10000,
		PaymentStatus:       "pending",
	}
	normalizeBookingFinancials(&b, 30000, 0)
	if b.GrandTotal != 20000 {
		t.Fatalf("grand = %f, want 20000", b.GrandTotal)
	}
	if b.BalanceDue != 20000 {
		t.Fatalf("balance = %f, want 20000", b.BalanceDue)
	}
}

func TestReopenPaymentStatus(t *testing.T) {
	cases := []struct {
		name    string
		current string
		balance float64
		want    string
	}{
		{"settled booking gains a balance (extend)", "settled", 45000, "partial_paid"},
		{"paid booking gains a balance", "paid", 10000, "partial_paid"},
		{"settled but still no balance stays settled", "settled", 0, "settled"},
		{"partial stays partial", "partial_paid", 45000, "partial_paid"},
		{"unpaid stays unpaid", "unpaid", 45000, "unpaid"},
		{"pending stays pending", "pending", 45000, "pending"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := reopenPaymentStatus(tc.current, tc.balance); got != tc.want {
				t.Fatalf("reopenPaymentStatus(%q, %.0f) = %q, want %q", tc.current, tc.balance, got, tc.want)
			}
		})
	}
}

func TestResolveBookingLifecycleNoneModeConfirmsWithoutDeposit(t *testing.T) {
	status, deposit, paid, balance, paymentStatus, _ := resolveBookingLifecycle(
		200000,
		"none",
		0,
	)
	if status != "confirmed" {
		t.Fatalf("status = %s, want confirmed", status)
	}
	if deposit != 0 || paid != 0 {
		t.Fatalf("deposit/paid = %f/%f, want 0/0", deposit, paid)
	}
	if balance != 200000 {
		t.Fatalf("balance = %f, want 200000", balance)
	}
	if paymentStatus != "unpaid" {
		t.Fatalf("paymentStatus = %s, want unpaid", paymentStatus)
	}
}

func TestResolveBookingLifecycleFullModeChargesEntireTotal(t *testing.T) {
	status, deposit, _, balance, paymentStatus, _ := resolveBookingLifecycle(
		200000,
		"full",
		100,
	)
	if status != "pending" {
		t.Fatalf("status = %s, want pending", status)
	}
	if deposit != 200000 {
		t.Fatalf("deposit = %f, want 200000", deposit)
	}
	if balance != 0 {
		t.Fatalf("balance = %f, want 0", balance)
	}
	if paymentStatus != "pending" {
		t.Fatalf("paymentStatus = %s, want pending", paymentStatus)
	}
}

func TestParseBookingStartTimeUsesTenantLocationForNaiveInput(t *testing.T) {
	location, err := time.LoadLocation("Asia/Tokyo")
	if err != nil {
		t.Fatalf("LoadLocation() error = %v", err)
	}

	start, err := parseBookingStartTime("2026-05-09T08:30:00", location)
	if err != nil {
		t.Fatalf("parseBookingStartTime() error = %v", err)
	}
	if start.Location().String() != "Asia/Tokyo" {
		t.Fatalf("start.Location() = %s, want Asia/Tokyo", start.Location())
	}
	if start.Hour() != 8 || start.Minute() != 30 {
		t.Fatalf("start = %v, want 08:30 in tenant timezone", start)
	}
}

func TestBookingWindowInLocationUsesTenantLocalClockForRFC3339Input(t *testing.T) {
	location, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		t.Fatalf("LoadLocation() error = %v", err)
	}

	start, err := parseBookingStartTime("2026-05-30T03:00:00.000Z", location)
	if err != nil {
		t.Fatalf("parseBookingStartTime() error = %v", err)
	}
	localStart, localEnd := bookingWindowInLocation(start.UTC(), start.UTC().Add(time.Hour), location)
	if localStart.Hour() != 10 || localStart.Minute() != 0 {
		t.Fatalf("localStart = %v, want 10:00 Asia/Jakarta", localStart)
	}
	if localEnd.Hour() != 11 || localEnd.Minute() != 0 {
		t.Fatalf("localEnd = %v, want 11:00 Asia/Jakarta", localEnd)
	}
}

func TestFormatBookingWindowUsesTenantTimezone(t *testing.T) {
	start := time.Date(2026, 5, 9, 1, 30, 0, 0, time.UTC)
	end := start.Add(90 * time.Minute)

	got := formatBookingWindow(start, end, "Asia/Tokyo")
	want := "09 May 2026, 10:30 JST - 12:00 JST"
	if got != want {
		t.Fatalf("formatBookingWindow() = %q, want %q", got, want)
	}
}

func TestWaPaymentReceivedMessageUsesReadableSummary(t *testing.T) {
	got := wamsg.PaymentReceived(
		"Rina",
		"DP booking kamu sudah diterima.",
		"booking-12345678",
		"VIP Room",
		wamsg.Payment{GrandTotal: 300000, Deposit: 120000, Paid: 120000},
		"https://bookinaja.test/detail",
	).Text

	for _, want := range []string{
		"Ringkasan pembayaran",
		"Total       : Rp 300.000",
		"DP          : Rp 120.000",
		"Sudah bayar : Rp 120.000",
		"Sisa bayar  : Rp 180.000",
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("message missing %q in %q", want, got)
		}
	}
}

func TestLifecycleForPolicyNominalDeposit(t *testing.T) {
	p := DepositPolicy{Mode: "partial", Percentage: 40, Nominal: 50000, HoldMinutes: 30}
	_, deposit, _, balance, _, _ := lifecycleForPolicy(200000, p)
	if deposit != 50000 || balance != 150000 {
		t.Fatalf("nominal DP: deposit=%v balance=%v, want 50000/150000", deposit, balance)
	}
	// DP nominal lebih besar dari total → dibatasi total.
	_, deposit, _, balance, _, _ = lifecycleForPolicy(30000, p)
	if deposit != 30000 || balance != 0 {
		t.Fatalf("capped DP: deposit=%v balance=%v, want 30000/0", deposit, balance)
	}
	// Tanpa nominal → tetap persentase.
	p.Nominal = 0
	_, deposit, _, _, _, _ = lifecycleForPolicy(200000, p)
	if deposit != 80000 {
		t.Fatalf("percent DP: deposit=%v, want 80000", deposit)
	}
}

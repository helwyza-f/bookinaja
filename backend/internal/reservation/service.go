package reservation

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/helwiza/backend/internal/bookingform"
	"github.com/helwiza/backend/internal/fnboption"
	"log"
	"math"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/customer"
	"github.com/helwiza/backend/internal/fnb"
	"github.com/helwiza/backend/internal/platform/access"
	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/helwiza/backend/internal/platform/cashdrawer"
	"github.com/helwiza/backend/internal/platform/env"
	"github.com/helwiza/backend/internal/platform/fonnte"
	platformrealtime "github.com/helwiza/backend/internal/platform/realtime"
	"github.com/helwiza/backend/internal/platform/wamsg"
	"github.com/helwiza/backend/internal/pricing"
	"github.com/helwiza/backend/internal/promo"
	"github.com/helwiza/backend/internal/resource"
	"github.com/helwiza/backend/internal/tenant"
)

type Service struct {
	repo            *Repository
	resourceRepo    *resource.Repository
	customerService *customer.Service
	fnbService      *fnb.Service
	promoService    *promo.Service
	deviceService   deviceAutomation
	realtime        realtimeBroadcaster
	custNotifier    customerNotifier
	staffNotifier   staffNotifier
	loyaltyFlusher  loyaltyFlusher
	pricing         *pricing.Engine
	calendarKicker  calendarKicker
}

// calendarKicker memicu sinkron Google Calendar tenant (gcalendar.Service).
type calendarKicker interface{ KickString(tenantID string) }

// SetCalendarKicker menyuntik pemicu sinkron Google Calendar. Best-effort.
func (s *Service) SetCalendarKicker(k calendarKicker) { s.calendarKicker = k }

// loyaltyFlusher mengirim notifikasi awareness loyalti (earn/redeem) ke customer
// setelah booking lunas/selesai. Diimplementasi loyalty.Service. Best-effort.
type loyaltyFlusher interface {
	Flush(ctx context.Context, tenantID, customerID uuid.UUID)
	// WALine: baris progres loyalti untuk ditempel ke struk WhatsApp (no-app).
	WALine(ctx context.Context, tenantID, customerID uuid.UUID) string
}

// customerNotifier menyimpan+push notifikasi ke inbox customer (diimplementasi
// notification.Service). Best-effort, opsional.
type customerNotifier interface {
	NotifyCustomer(ctx context.Context, customerID uuid.UUID, typ, title, body string, data map[string]string)
}

// staffNotifier menyimpan+push notifikasi ke inbox tenant + token staff.
type staffNotifier interface {
	NotifyTenantStaff(ctx context.Context, tenantID, excludeOwnerID, title, body string, data map[string]string)
}

// SetCustomerNotifier menyuntik notifier inbox customer.
func (s *Service) SetCustomerNotifier(n customerNotifier) { s.custNotifier = n }

// SetStaffNotifier menyuntik notifier inbox/push staff.
func (s *Service) SetStaffNotifier(n staffNotifier) { s.staffNotifier = n }

// SetLoyaltyFlusher menyuntik pengirim notifikasi awareness loyalti.
func (s *Service) SetLoyaltyFlusher(f loyaltyFlusher) { s.loyaltyFlusher = f }

type deviceAutomation interface {
	EnqueueSessionStart(ctx context.Context, tenantID, bookingID string) error
	EnqueueWarning(ctx context.Context, tenantID, bookingID string) error
	EnqueueTimeout(ctx context.Context, tenantID, bookingID string) error
	EnqueueStandbyByResource(ctx context.Context, tenantID, resourceID string) error
}

type realtimeBroadcaster interface {
	Publish(channel string, event platformrealtime.Event) error
}

func actorIDString(id *uuid.UUID) string {
	if id == nil {
		return ""
	}
	return id.String()
}

// auditBooking menulis entri log aktivitas terpusat untuk aksi booking oleh
// staff/owner. Aksi oleh customer/sistem (UserID nil) dilewati - feed ini untuk
// akuntabilitas tim, bukan aksi customer.
func (s *Service) auditBooking(ctx context.Context, tenantID, bookingID uuid.UUID, actor ActorContext, action string) {
	if actor.UserID == nil {
		return
	}
	s.repo.LogAudit(ctx, tenantID, actor.UserID, action, "booking", &bookingID, map[string]any{
		"actor_role": actor.Role,
	})
}

func (s *Service) SendReceiptWhatsApp(ctx context.Context, bookingIDRaw, tenantIDRaw string) (*ReceiptDeliveryResult, error) {
	bookingID, err := uuid.Parse(bookingIDRaw)
	if err != nil {
		return nil, errors.New("booking tidak valid")
	}
	tenantID, err := uuid.Parse(tenantIDRaw)
	if err != nil {
		return nil, errors.New("tenant tidak valid")
	}

	if !fonnte.ServerReceiptAllowed(tenantID.String()) {
		return nil, errors.New("pengiriman lewat nomor Bookinaja dimatikan, kirim nota dari WhatsApp kamu sendiri")
	}
	receipt, err := s.repo.GetReceiptContext(ctx, bookingID, tenantID)
	if err != nil {
		return nil, errors.New("booking tidak ditemukan")
	}
	if strings.TrimSpace(receipt.CustomerPhone) == "" {
		return nil, errors.New("nomor whatsapp customer belum tersedia")
	}

	message := buildReceiptMessage(receipt)
	ok, err := fonnte.SendForTenant(tenantID.String(), receipt.CustomerPhone, message)
	if err != nil || !ok {
		if err != nil {
			return nil, err
		}
		return nil, errors.New("gagal mengirim nota whatsapp")
	}

	return &ReceiptDeliveryResult{
		Message: "Nota WhatsApp terkirim",
		Target:  receipt.CustomerPhone,
	}, nil
}

// receiptPaymentMethodLabel memilih nama metode bayar yang layak-tampil untuk
// struk/WA: display_name tenant (mis. "QRIS EDC") bila ada, jangan pernah kode
// mentah ("custom_xxxx"); "cash" dinormalkan ke "Tunai".
func receiptPaymentMethodLabel(receipt *ReceiptContext) string {
	code := strings.ToLower(strings.TrimSpace(receipt.PaymentMethod))
	if code == "cash" {
		return "Tunai"
	}
	label := strings.TrimSpace(receipt.PaymentMethodLabel)
	if label != "" && strings.ToLower(label) != code {
		return label
	}
	return defaultString(receipt.PaymentMethod, "Tunai")
}

func buildReceiptMessage(receipt *ReceiptContext) string {
	intro := "Berikut struk transaksi Anda dari Bookinaja."
	msg := intro + "\n\n" + renderReceiptTemplate(receipt)
	// Wordmark: tampil kecuali tenant Pro memilih menyembunyikannya.
	if !(receipt.ReceiptHideWordmark && access.HasFeature(receipt.TenantPlan, receipt.TenantStatus, access.FeatureAdvancedReceiptBranding, nil)) {
		msg += "\n\n" + ReceiptWordmark
	}
	return msg
}

// ReceiptWordmark - baris "powered by" di bawah nota paket non-Pro.
const ReceiptWordmark = "powered by Bookinaja"

func renderReceiptTemplate(receipt *ReceiptContext) string {
	template := strings.TrimSpace(receipt.ReceiptTemplate)
	if template == "" {
		template = strings.Join([]string{
			"{tenant_name}",
			"{receipt_title}",
			"{receipt_subtitle}",
			"--------------------------------",
			"No. Booking : {booking_id}",
			"Tanggal     : {booking_time}",
			"Pelanggan   : {customer_name}",
			"Unit        : {resource_name}",
			"Kasir       : {cashier_name}",
			"",
			"{line_items}",
			"--------------------------------",
			"Total      : {grand_total}",
			"DP         : {deposit_amount}",
			"Dibayar    : {paid_amount}",
			"Sisa       : {balance_due}",
			"Metode     : {payment_method}",
			"Status     : {payment_status}",
			"",
			"--------------------------------",
			"{receipt_footer}",
		}, "\n")
	}

	values := map[string]string{
		"receipt_title":    defaultString(receipt.ReceiptTitle, "Struk Bookinaja"),
		"receipt_subtitle": defaultString(receipt.ReceiptSubtitle, "Bukti transaksi resmi"),
		"receipt_footer":   defaultString(receipt.ReceiptFooter, "Terima kasih sudah berkunjung"),
		"tenant_name":      defaultString(receipt.TenantName, "Bookinaja"),
		"customer_name":    defaultString(receipt.CustomerName, "Customer"),
		"customer_phone":   defaultString(receipt.CustomerPhone, "-"),
		"cashier_name":     defaultString(receipt.CashierName, "Admin"),
		"booking_id":       strings.ToUpper(receipt.ID.String()[:8]),
		"resource_name":    defaultString(receipt.ResourceName, "Unit"),
		"booking_time":     formatReceiptTime(receipt.StartTime, receipt.EndTime, receipt.Timezone),
		"line_items":       buildReceiptLineItems(receipt),
		"grand_total":      formatReceiptIDR(receipt.GrandTotal),
		"deposit_amount":   formatReceiptIDR(receipt.DepositAmount),
		"paid_amount":      formatReceiptIDR(receipt.PaidAmount),
		"balance_due":      formatReceiptIDR(receiptRealDue(receipt)),
		"payment_status":   receiptPaymentStatusLabel(receipt),
		"payment_method":   receiptPaymentMethodLabel(receipt),
	}

	for key, value := range values {
		template = strings.ReplaceAll(template, "{"+key+"}", value)
	}
	return template
}

// receiptRealDue = sisa tagihan sebenarnya (total − dibayar; 0 bila lunas) -
// sama dengan "Belum dibayar" di detail booking.
func receiptRealDue(r *ReceiptContext) float64 {
	if strings.EqualFold(strings.TrimSpace(r.PaymentStatus), "settled") {
		return 0
	}
	return math.Max(r.GrandTotal-r.PaidAmount, 0)
}

func receiptPaymentStatusLabel(r *ReceiptContext) string {
	// Tertutup penuh oleh potongan (mis. tebus hadiah → total 0) juga lunas.
	if receiptRealDue(r) <= 0 && (r.PaidAmount > 0 || r.GrandTotal <= 0) {
		return "Lunas"
	}
	if r.PaidAmount > 0 {
		return "Belum lunas"
	}
	return "Belum dibayar"
}

type receiptLine struct {
	name     string
	qty      int
	total    float64
	unitHint float64
	// Opsi menu (Gelas/Cup) dari order_items.metadata - beda opsi = baris beda.
	opts []fnboption.Selected
}

func (l receiptLine) key() string {
	k := l.name
	for _, o := range l.opts {
		k += "|" + o.ChoiceID
	}
	return k
}

func receiptLineOptions(meta *json.RawMessage) []fnboption.Selected {
	if meta == nil || len(*meta) == 0 {
		return nil
	}
	var m struct {
		Options []fnboption.Selected `json:"options"`
	}
	if json.Unmarshal(*meta, &m) != nil {
		return nil
	}
	return m.Options
}

// receiptIndentRow: baris berindentasi (formatReceiptRow memangkas spasi kiri).
func receiptIndentRow(left, right string) string {
	const width = 32
	if len(left) > width-len(right)-1 {
		left = left[:max(width-len(right)-1, 4)]
	}
	return left + strings.Repeat(" ", max(width-len(left)-len(right), 1)) + right
}

// formatReceiptOptionItem - paritas nota web/mobile:
//
//	Black peach 250ml
//	  1 x Rp32.000          Rp32.000
//	  + Whipped Cream        Rp5.000
//	  Panas, Gelas
func formatReceiptOptionItem(it receiptLine) []string {
	free := []string{}
	extra := 0.0
	paid := []fnboption.Selected{}
	for _, o := range it.opts {
		if o.PriceDelta > 0 {
			paid = append(paid, o)
			extra += o.PriceDelta
		} else if strings.TrimSpace(o.Choice) != "" {
			free = append(free, o.Choice)
		}
	}
	unit := math.Round(it.total / float64(it.qty))
	var out []string
	if len(paid) == 0 {
		out = formatReceiptItem(it.name, it.qty, unit, it.total)
		if len(free) > 0 {
			out = append(out[:1], append([]string{"  " + strings.Join(free, ", ")}, out[1:]...)...)
		}
		return out
	}
	base := unit - extra
	q := float64(it.qty)
	out = append(out, defaultString(it.name, "Item"))
	out = append(out, receiptIndentRow(fmt.Sprintf("  %d x %s", it.qty, formatReceiptIDR(base)), formatReceiptIDR(base*q)))
	for _, p := range paid {
		out = append(out, receiptIndentRow("  + "+p.Choice, formatReceiptIDR(p.PriceDelta*q)))
	}
	if len(free) > 0 {
		out = append(out, "  "+strings.Join(free, ", "))
	}
	return out
}

// mergeReceiptLines menggabung baris bernama sama (mis. tambah durasi beberapa
// kali) - sama dengan Rincian di detail booking.
func mergeReceiptLines(in []receiptLine) []receiptLine {
	idx := map[string]int{}
	out := make([]receiptLine, 0, len(in))
	for _, l := range in {
		if l.qty <= 0 {
			l.qty = 1
		}
		if i, ok := idx[l.key()]; ok {
			out[i].qty += l.qty
			out[i].total += l.total
			continue
		}
		idx[l.key()] = len(out)
		out = append(out, l)
	}
	return out
}

func appendReceiptLines(lines []string, header string, items []receiptLine) []string {
	if len(items) == 0 {
		return lines
	}
	if len(lines) > 0 {
		lines = append(lines, "")
	}
	lines = append(lines, header)
	for _, it := range mergeReceiptLines(items) {
		if len(it.opts) > 0 {
			lines = append(lines, formatReceiptOptionItem(it)...)
			continue
		}
		unit := math.Round(it.total / float64(it.qty))
		lines = append(lines, formatReceiptItem(it.name, it.qty, unit, it.total)...)
	}
	return lines
}

func receiptRuleLabel(snapshot JSONB) string {
	var rules []struct {
		Name string `json:"name"`
	}
	_ = json.Unmarshal(snapshot, &rules)
	names := []string{}
	for _, r := range rules {
		if n := strings.TrimSpace(r.Name); n != "" {
			names = append(names, n)
		}
	}
	if len(names) == 0 {
		return "Aturan harga"
	}
	return strings.Join(names, ", ")
}

func buildReceiptLineItems(receipt *ReceiptContext) string {
	lines := make([]string, 0, 24)

	primary := []receiptLine{}
	addons := []receiptLine{}
	for _, item := range receipt.Options {
		l := receiptLine{name: defaultString(item.ItemName, "Item"), qty: item.Quantity, total: item.PriceAtBooking}
		itemType := strings.ToLower(strings.TrimSpace(item.ItemType))
		if itemType == "add_on" || itemType == "addon" {
			addons = append(addons, l)
			continue
		}
		primary = append(primary, l)
	}
	orders := []receiptLine{}
	for _, item := range receipt.Orders {
		orders = append(orders, receiptLine{name: defaultString(item.ItemName, "Menu"), qty: item.Quantity, total: item.Subtotal, opts: receiptLineOptions(item.Metadata)})
	}

	lines = appendReceiptLines(lines, "RINCIAN", primary)
	if receipt.ReceiptShowAddons {
		lines = appendReceiptLines(lines, "ADD-ON", addons)
	}
	lines = appendReceiptLines(lines, "MENU / TAMBAHAN", orders)

	if len(lines) == 0 {
		lines = append(lines, "RINCIAN")
		lines = append(lines, formatReceiptItem(defaultString(receipt.ResourceName, "Transaksi"), 1, receipt.GrandTotal, receipt.GrandTotal)...)
		return strings.Join(lines, "\n")
	}

	// Aturan harga (happy hour/BOGO) & potongan promo → Subtotal + penyesuaian,
	// supaya jumlah baris cocok dengan Total (sama dengan detail booking).
	rule := receipt.PricingRuleDiscount
	disc := receipt.DiscountAmount
	if rule != 0 || disc > 0 {
		lines = append(lines, "")
		lines = append(lines, formatReceiptRow("Subtotal", formatReceiptIDR(receipt.GrandTotal-rule+disc), 32))
		if rule != 0 {
			sign := "+ "
			if rule < 0 {
				sign = "- "
			}
			lines = append(lines, formatReceiptRow(receiptRuleLabel(receipt.PricingRuleSnapshot), sign+formatReceiptIDR(math.Abs(rule)), 32))
		}
		if disc > 0 {
			label := "Diskon"
			if receipt.PromoCode != nil && strings.TrimSpace(*receipt.PromoCode) != "" {
				label = "Promo " + strings.TrimSpace(*receipt.PromoCode)
			} else if receipt.LoyaltyPointsUsed > 0 {
				label = fmt.Sprintf("Tukar %d poin", receipt.LoyaltyPointsUsed)
			} else if receipt.LoyaltyRewardValue > 0 {
				label = "Hadiah stempel"
			}
			lines = append(lines, formatReceiptRow(label, "- "+formatReceiptIDR(disc), 32))
		}
	}

	return strings.Join(lines, "\n")
}

func formatReceiptItem(name string, qty int, unitPrice, total float64) []string {
	if qty <= 0 {
		qty = 1
	}
	header := formatReceiptRow(defaultString(name, "Item"), formatReceiptIDR(total), 32)
	detail := fmt.Sprintf("  %d x %s", qty, formatReceiptIDR(unitPrice))
	return []string{header, detail}
}

func formatReceiptRow(left, right string, width int) string {
	left = strings.TrimSpace(left)
	right = strings.TrimSpace(right)
	maxLeft := width - len(right) - 1
	if maxLeft < 8 {
		maxLeft = 8
	}
	if len(left) > maxLeft {
		if maxLeft > 1 {
			left = left[:maxLeft-1] + "."
		} else {
			left = left[:maxLeft]
		}
	}
	spaces := width - len(left) - len(right)
	if spaces < 1 {
		spaces = 1
	}
	return left + strings.Repeat(" ", spaces) + right
}

func defaultString(value, fallback string) string {
	if strings.TrimSpace(value) == "" {
		return fallback
	}
	return value
}

func formatReceiptTime(start, end time.Time, timezone string) string {
	return formatBookingWindow(start, end, timezone)
}

func formatReceiptIDR(value float64) string {
	raw := fmt.Sprintf("%.0f", math.Round(value))
	var b strings.Builder
	for i, r := range raw {
		if i > 0 && (len(raw)-i)%3 == 0 {
			b.WriteString(".")
		}
		b.WriteRune(r)
	}
	return "Rp " + b.String()
}

func NewService(r *Repository, resRepo *resource.Repository, custSvc *customer.Service, fnbSvc *fnb.Service, promoSvc *promo.Service, deviceSvc deviceAutomation, realtime realtimeBroadcaster) *Service {
	return &Service{
		repo:            r,
		resourceRepo:    resRepo,
		customerService: custSvc,
		fnbService:      fnbSvc,
		promoService:    promoSvc,
		deviceService:   deviceSvc,
		realtime:        realtime,
		pricing:         pricing.New(r.db),
	}
}

// Create menangani pendaftaran reservasi baru (Auto-detect TenantID & Silent Register CRM)
// PreviewBooking menghitung total, diskon promo, dan DP untuk sebuah pilihan
// TANPA membuat booking / mendaftarkan customer / mengunci slot. Sumber
// kebenaran nominal yang sama dengan Create (item × durasi → promo → deposit).
func (s *Service) PreviewBooking(ctx context.Context, req PreviewBookingReq) (*BookingPreviewResult, error) {
	rID, err := uuid.Parse(req.ResourceID)
	if err != nil {
		return nil, errors.New("ID UNIT TIDAK VALID")
	}
	resDetail, err := s.resourceRepo.GetOneWithItems(ctx, rID)
	if err != nil {
		return nil, errors.New("UNIT TIDAK DITEMUKAN")
	}
	tID := resDetail.TenantID
	tenantLocation := s.resolveTenantLocation(ctx, tID)

	if len(req.ItemIDs) == 0 {
		return nil, errors.New("PILIH MINIMAL SATU PAKET UTAMA")
	}

	// Waktu opsional untuk preview; kalau ada dipakai untuk validasi promo.
	var start time.Time
	if strings.TrimSpace(req.StartTime) != "" {
		start, err = parseBookingStartTime(req.StartTime, tenantLocation)
		if err != nil {
			return nil, errors.New("FORMAT WAKTU SALAH, GUNAKAN STANDAR ISO8601")
		}
		start = start.UTC()
	} else {
		start = time.Now().UTC()
	}

	mainItemID, _ := uuid.Parse(req.ItemIDs[0])
	unitMinutes := 60
	previewPriceUnit := "hour"
	var baseLine, addOnTotal float64
	for _, item := range resDetail.Items {
		if item.ID == mainItemID {
			unitMinutes = item.UnitDuration
			previewPriceUnit = item.PriceUnit
			baseLine += item.Price * float64(req.Duration)
			break
		}
	}
	for _, idStr := range req.ItemIDs[1:] {
		itemID, err := uuid.Parse(idStr)
		if err != nil {
			continue
		}
		for _, item := range resDetail.Items {
			if item.ID == itemID && item.ItemType == "add_on" {
				addOnTotal += item.Price
				break
			}
		}
	}

	end := addBookingUnits(start, req.Duration, unitMinutes, previewPriceUnit, tenantLocation)
	localStart, _ := bookingWindowInLocation(start, end, tenantLocation)

	// Aturan harga fleksibel (Pro): hanya pada harga baris DASAR (bukan add-on),
	// SEBELUM promo. Dorman bila plan tak berhak (harga kembali base).
	// Preview: resolve status member via nomor HP (opsional) agar harga member
	// tampil sebelum commit; tanpa nomor → harga non-member.
	isMember := s.repo.IsMemberByPhone(ctx, tID, req.CustomerPhone)
	effBase, appliedRules := s.applyTenantPricingRules(ctx, tID, rID, localStart, baseLine, isMember)
	pricingRuleDiscount := effBase - baseLine
	grandTotal := effBase + addOnTotal

	// Promo BOGO (beli 1 gratis 1 lintas-booking). Preview: resolve customer via
	// nomor HP untuk menghitung pasangan di slot sama; gratis → nolkan harga
	// lapangan (effBase), add-on tetap ditagih.
	bogoFree := false
	bogoNextFree := false
	var bogoPromoName string
	// Preview: custID nil (belum teridentifikasi) tetap dihitung dgn n=0 agar
	// nudge "pesan 1 lagi" muncul untuk booking pertama.
	custID, _ := s.repo.CustomerIDByPhone(ctx, tID, req.CustomerPhone)
	bogoFree, bogoNextFree, bogoPromoName = s.bogoProgressForBooking(ctx, tID, custID, start, end, localStart)
	if bogoFree {
		grandTotal -= effBase
		pricingRuleDiscount -= effBase
		appliedRules = append(appliedRules, pricing.Applied{Name: bogoPromoName, Delta: -effBase})
		if grandTotal < 0 {
			grandTotal = 0
		}
	}

	originalGrandTotal := grandTotal
	discountAmount := 0.0
	if s.promoService != nil && strings.TrimSpace(req.PromoCode) != "" {
		applyResult, err := s.promoService.Apply(ctx, promo.ApplyInput{
			TenantID:   tID,
			ResourceID: rID,
			StartTime:  start,
			EndTime:    end,
			LocalStart: localStart,
			Subtotal:   grandTotal,
			Code:       req.PromoCode,
		})
		// Preview bersifat non-blok: promo invalid → tampilkan tanpa diskon.
		if err == nil {
			grandTotal = applyResult.FinalAmount
			discountAmount = applyResult.DiscountAmount
			originalGrandTotal = applyResult.OriginalAmount
		}
	}

	// Tukar poin (Fase 1b) - XOR promo: pratinjau diskon agar DP akurat. Hanya baca
	// config program (rp_per_point), tak cek saldo (final dibatasi saldo saat create).
	if req.LoyaltyPoints > 0 && discountAmount == 0 && grandTotal > 0 {
		if disc, derr := s.repo.PointsDiscountValue(ctx, tID, int64(req.LoyaltyPoints), int64(grandTotal)); derr == nil && disc > 0 {
			originalGrandTotal = grandTotal
			discountAmount = float64(disc)
			grandTotal -= float64(disc)
			if grandTotal < 0 {
				grandTotal = 0
			}
		}
	}

	// Tebus hadiah stempel (XOR promo/poin) - pratinjau diskon ber-cap reward_value
	// agar DP akurat. Hanya baca config; kepenuhan kartu diverifikasi saat create.
	if req.LoyaltyReward && discountAmount == 0 && grandTotal > 0 {
		if disc, derr := s.repo.RewardDiscountValue(ctx, tID, int64(grandTotal)); derr == nil && disc > 0 {
			originalGrandTotal = grandTotal
			discountAmount = float64(disc)
			grandTotal -= float64(disc)
			if grandTotal < 0 {
				grandTotal = 0
			}
		}
	}

	policy, err := s.repo.ResolveDepositPolicyFull(ctx, tID, rID)
	if err != nil {
		return nil, fmt.Errorf("GAGAL MEMUAT PENGATURAN DP: %w", err)
	}
	_, depositAmount, _, balanceDue, _, _ := lifecycleForPolicy(grandTotal, policy)
	// Yang ditagih di muka = deposit (partial=DP, full=grand total sebagai DP).
	// Mode "none" tak menagih apa pun sekarang: bayar di tempat/pelunasan setelah
	// sesi, jadi amount_due_now = 0 (bukan grand total).
	amountDueNow := depositAmount

	// Cek bentrok sepanjang rentang (sama dgn validasi Create) - hanya bila jam
	// mulai dikirim. Gagal query → biarkan nil (tak memblokir preview).
	var rangeAvailable *bool
	if strings.TrimSpace(req.StartTime) != "" && s.repo != nil {
		if ok, cerr := s.repo.CheckAvailability(ctx, rID, start, end); cerr == nil {
			rangeAvailable = &ok
		}
	}

	return &BookingPreviewResult{
		RangeAvailable:      rangeAvailable,
		GrandTotal:          grandTotal,
		OriginalGrandTotal:  originalGrandTotal,
		DiscountAmount:      discountAmount,
		DepositAmount:       depositAmount,
		BalanceDue:          balanceDue,
		AmountDueNow:        amountDueNow,
		PaymentMode:         policy.Mode,
		Timezone:            tenantLocation.String(),
		BaseSubtotal:        baseLine,
		PricingRuleDiscount: pricingRuleDiscount,
		AppliedPricingRules: appliedRules,
		BogoFree:            bogoFree,
		BogoNextFree:        bogoNextFree,
		BogoPromoName:       bogoPromoName,
	}, nil
}

// RegisteredCustomerID mengembalikan id pelanggan pemilik nomor bila sudah
// terdaftar. Error database dikembalikan agar pemanggil tidak salah anggap
// nomor baru.
func (s *Service) RegisteredCustomerID(ctx context.Context, phone string) (string, error) {
	cust, err := s.customerService.CheckExistence(ctx, phone)
	if err != nil {
		return "", err
	}
	if cust == nil {
		return "", nil
	}
	return cust.ID.String(), nil
}

// SendBookingOTP mengirim OTP ke pemilik nomor terdaftar.
func (s *Service) SendBookingOTP(ctx context.Context, phone string) error {
	return s.customerService.RequestBookingOTP(ctx, phone)
}

func (s *Service) Create(ctx context.Context, req CreateBookingReq, isManualWalkIn bool, actor ActorContext) (*Booking, *customer.Customer, error) {
	// 1. PARSE RESOURCE ID & AMBIL DATA TENANT (KEAMANAN: TenantID dari DB, bukan JSON)
	rID, err := uuid.Parse(req.ResourceID)
	if err != nil {
		return nil, nil, errors.New("ID UNIT TIDAK VALID")
	}

	resDetail, err := s.resourceRepo.GetOneWithItems(ctx, rID)
	if err != nil {
		return nil, nil, errors.New("UNIT TIDAK DITEMUKAN")
	}
	// Resource dinonaktifkan tenant (status maintenance) tak bisa dibooking
	// pelanggan; admin (manual) tetap boleh.
	if !isManualWalkIn && strings.EqualFold(strings.TrimSpace(resDetail.Status), "maintenance") {
		return nil, nil, errors.New("UNIT SEDANG TIDAK TERSEDIA")
	}
	tID := resDetail.TenantID

	// Pertanyaan booking kustom tenant: validasi & snapshot jawaban.
	formAnswers := JSONB(`[]`)
	{
		var raw []byte
		_ = s.repo.db.GetContext(ctx, &raw, `SELECT COALESCE(booking_questions, '[]'::jsonb) FROM tenants WHERE id = $1`, tID)
		if qs := bookingform.ForResource(bookingform.Parse(raw), rID.String()); len(qs) > 0 {
			var inputs []bookingform.AnswerInput
			if req.FormAnswers != nil {
				inputs = *req.FormAnswers
			}
			// Wajib hanya ditegakkan utk booking customer. Admin (booking manual,
			// web & mobile) boleh melewati - jawaban bisa dilengkapi belakangan.
			answers, ferr := bookingform.Resolve(qs, inputs, req.FormAnswers != nil && !isManualWalkIn)
			if ferr != nil {
				return nil, nil, ferr
			}
			if b, merr := json.Marshal(answers); merr == nil {
				formAnswers = JSONB(b)
			}
		}
	}

	// 2. PARSE WAKTU MULAI (ISO8601)
	tenantLocation := s.resolveTenantLocation(ctx, tID)
	start, err := parseBookingStartTime(req.StartTime, tenantLocation)
	if err != nil {
		return nil, nil, errors.New("FORMAT WAKTU SALAH, GUNAKAN STANDAR ISO8601")
	}
	start = start.UTC() // Database konsisten menggunakan UTC

	// 3. HITUNG END TIME BERDASARKAN DURASI UNIT
	if len(req.ItemIDs) == 0 {
		return nil, nil, errors.New("PILIH MINIMAL SATU PAKET UTAMA")
	}

	mainItemID, _ := uuid.Parse(req.ItemIDs[0])
	var unitMinutes int = 60 // Default fallback
	// baseLine = harga baris paket DASAR (kena aturan harga); addOnTotal = add-on
	// (tidak kena aturan). Dipisah agar efek % hanya menyentuh harga dasar.
	var baseLine, addOnTotal float64
	mainPriceUnit := "hour"
	var mainItemMetadata *json.RawMessage

	for _, item := range resDetail.Items {
		if item.ID == mainItemID {
			unitMinutes = item.UnitDuration
			mainPriceUnit = strings.ToLower(strings.TrimSpace(item.PriceUnit))
			baseLine += item.Price * float64(req.Duration)
			mainItemMetadata = item.Metadata
			break
		}
	}

	for _, idStr := range req.ItemIDs[1:] {
		itemID, err := uuid.Parse(idStr)
		if err != nil {
			continue
		}
		for _, item := range resDetail.Items {
			if item.ID == itemID && item.ItemType == "add_on" {
				addOnTotal += item.Price
				break
			}
		}
	}

	end := addBookingUnits(start, req.Duration, unitMinutes, mainPriceUnit, tenantLocation)
	localStart, localEnd := bookingWindowInLocation(start, end, tenantLocation)
	if err := s.validateBookingSchedule(ctx, tID, localStart, localEnd, mainPriceUnit, isManualWalkIn); err != nil {
		return nil, nil, err
	}
	// Validasi alignment interval slot (jaring pengaman). Walk-in manual admin
	// boleh jam bebas; unit inter-hari tak punya konsep interval jam-mulai.
	if !isManualWalkIn && !isInterdayPriceUnit(mainPriceUnit) {
		if err := s.validateStartAlignment(ctx, tID, resDetail.SlotIntervalMinutes, unitMinutes, localStart); err != nil {
			return nil, nil, err
		}
	}
	// Penguncian jam paket (opsional): tolak kalau paket dikunci ke rentang jam
	// tertentu dan booking berada di luar rentang itu.
	if err := validatePackageTimeWindow(mainItemMetadata, localStart, localEnd); err != nil {
		return nil, nil, err
	}
	// Penguncian hari paket (opsional): tolak kalau paket dikunci ke hari
	// tertentu (mis. weekday/weekend) dan booking jatuh di luar hari itu.
	if err := validatePackageDayWindow(mainItemMetadata, localStart); err != nil {
		return nil, nil, err
	}

	// 4a. VALIDASI KETERSEDIAAN SLOT (MENCEGAH DOUBLE BOOKING)
	// Dicek sebelum mendaftarkan pelanggan: booking yang gagal karena bentrok
	// tidak boleh meninggalkan akun baru, supaya percobaan berikutnya dengan
	// nomor yang sama tidak dianggap "nomor terdaftar" dan diminta OTP.
	available, err := s.repo.CheckAvailability(ctx, rID, start, end)
	if err != nil || !available {
		return nil, nil, errors.New("MAAF, SLOT WAKTU TERSEBUT SUDAH TERISI")
	}

	// 4. SILENT REGISTER / UPSERT PELANGGAN (CRM INTEGRATION)
	// Nama hanya wajib untuk nomor baru. Nomor terdaftar memakai nama tersimpan
	// (form booking tidak bisa mengganti nama pemilik nomor).
	req.CustomerName = strings.TrimSpace(req.CustomerName)
	existing, err := s.customerService.CheckExistence(ctx, req.CustomerPhone)
	if err != nil {
		return nil, nil, fmt.Errorf("GAGAL MENGIDENTIFIKASI PELANGGAN: %w", err)
	}
	if existing != nil && strings.TrimSpace(existing.Name) != "" {
		req.CustomerName = existing.Name
	} else if req.CustomerName == "" {
		return nil, nil, ErrCustomerNameRequired
	}
	cust, err := s.customerService.Register(ctx, customer.RegisterReq{
		Name:  req.CustomerName,
		Phone: req.CustomerPhone,
	})
	if err != nil {
		return nil, nil, fmt.Errorf("GAGAL MENGIDENTIFIKASI PELANGGAN: %w", err)
	}

	// 6. KONVERSI ITEM IDS KE UUID
	var itemUUIDs []uuid.UUID
	for _, idStr := range req.ItemIDs {
		if uID, err := uuid.Parse(idStr); err == nil {
			itemUUIDs = append(itemUUIDs, uID)
		}
	}

	// Aturan harga fleksibel (Pro) - hanya pada harga baris DASAR (bukan add-on),
	// SEBELUM promo. Dorman bila plan tak berhak. Snapshot disimpan agar nota/
	// laporan/refund konsisten walau aturan diubah kemudian.
	isMember := s.repo.IsMember(ctx, tID, cust.ID)
	effBase, appliedRules := s.applyTenantPricingRules(ctx, tID, rID, localStart, baseLine, isMember)
	pricingRuleDiscount := effBase - baseLine
	grandTotal := effBase + addOnTotal

	// Promo BOGO (beli 1 gratis 1 lintas-booking). Booking ini melengkapi pasangan
	// di slot sama milik customer yang sama → lapangan GRATIS (nolkan effBase).
	// Masuk snapshot pricing agar nota/laporan konsisten. Add-on tetap ditagih.
	bogoFree, bogoPromoName := s.bogoFreeForBooking(ctx, tID, cust.ID, start, end, localStart)
	if bogoFree {
		grandTotal -= effBase
		pricingRuleDiscount -= effBase
		appliedRules = append(appliedRules, pricing.Applied{Name: bogoPromoName, Delta: -effBase})
		if grandTotal < 0 {
			grandTotal = 0
		}
	}

	var pricingRuleSnapshot JSONB
	if len(appliedRules) > 0 {
		if raw, mErr := json.Marshal(appliedRules); mErr == nil {
			pricingRuleSnapshot = JSONB(raw)
		}
	}

	originalGrandTotal := grandTotal
	discountAmount := 0.0
	var promoID *uuid.UUID
	var promoSnapshot JSONB
	var redemption *PromoRedemptionInput
	if s.promoService != nil && strings.TrimSpace(req.PromoCode) != "" {
		applyResult, err := s.promoService.Apply(ctx, promo.ApplyInput{
			TenantID:   tID,
			ResourceID: rID,
			StartTime:  start,
			EndTime:    end,
			LocalStart: localStart,
			Subtotal:   grandTotal,
			CustomerID: &cust.ID,
			Code:       req.PromoCode,
		})
		if err != nil {
			return nil, nil, err
		}
		rawSnapshot, err := json.Marshal(applyResult.Snapshot)
		if err != nil {
			return nil, nil, fmt.Errorf("GAGAL MENYIAPKAN SNAPSHOT PROMO: %w", err)
		}
		grandTotal = applyResult.FinalAmount
		discountAmount = applyResult.DiscountAmount
		originalGrandTotal = applyResult.OriginalAmount
		promoID = &applyResult.Promo.ID
		req.PromoCode = applyResult.Promo.Code
		promoSnapshot = JSONB(rawSnapshot)
		redemption = &PromoRedemptionInput{
			PromoID:         applyResult.Promo.ID,
			CustomerID:      cust.ID,
			PromoCode:       applyResult.Promo.Code,
			DiscountAmount:  applyResult.DiscountAmount,
			OriginalAmount:  applyResult.OriginalAmount,
			FinalAmount:     applyResult.FinalAmount,
			SnapshotPayload: rawSnapshot,
		}
	}

	// Tukar poin loyalti (Fase 1b) - XOR promo: hanya bila tak pakai promo. Hook
	// membatasi poin ke saldo customer & ke subtotal (tak buang poin). Diam-diam
	// no-op bila program bukan tipe poin / saldo kurang → booking tetap jalan.
	loyaltyPointsUsed := 0
	if promoID == nil && req.LoyaltyPoints > 0 && grandTotal > 0 {
		used, disc, perr := s.repo.PreparePointsRedeem(ctx, tID, cust.ID, int64(grandTotal), int64(req.LoyaltyPoints))
		if perr == nil && used > 0 && disc > 0 {
			loyaltyPointsUsed = int(used)
			discountAmount = float64(disc)
			originalGrandTotal = grandTotal
			grandTotal -= float64(disc)
			if grandTotal < 0 {
				grandTotal = 0
			}
		}
	}

	// Tebus hadiah stempel (XOR promo & poin): hanya bila kartu stempel pelanggan
	// penuh. Diskon ber-cap senilai reward_value (dibatasi ke subtotal oleh hook).
	// Stempel baru dipotong saat booking completed+lunas (RedeemBookingRewardTx).
	loyaltyRewardValue := 0
	var loyaltyRewardCardID *uuid.UUID
	if promoID == nil && loyaltyPointsUsed == 0 && req.LoyaltyReward && grandTotal > 0 {
		disc, cardID, rerr := s.repo.PrepareRewardForBooking(ctx, tID, cust.ID, int64(grandTotal))
		// Diminta tebus tapi tak layak (mis. hadiah sudah terpasang di booking
		// lain yg belum selesai) → tolak, jangan diam-diam buat booking tanpa potongan.
		if rerr != nil {
			return nil, nil, rerr
		}
		if disc > 0 && cardID != uuid.Nil {
			loyaltyRewardValue = int(disc)
			loyaltyRewardCardID = &cardID
			discountAmount = float64(disc)
			originalGrandTotal = grandTotal
			grandTotal -= float64(disc)
			if grandTotal < 0 {
				grandTotal = 0
			}
		}
	}

	policy, err := s.repo.ResolveDepositPolicyFull(ctx, tID, rID)
	if err != nil {
		return nil, nil, fmt.Errorf("GAGAL MEMUAT PENGATURAN DP: %w", err)
	}
	var promoCode *string
	if code := strings.TrimSpace(req.PromoCode); code != "" {
		promoCode = &code
	}
	var originalGrandTotalValue *float64
	originalGrandTotalValue = &originalGrandTotal
	bookingStatus, depositAmount, paidAmount, balanceDue, paymentStatus, paymentMethod :=
		lifecycleForPolicy(grandTotal, policy)
	nowUTC := time.Now().UTC()
	var sessionActivatedAt *time.Time
	var lastStatusChangedAt *time.Time
	if bookingStatus == "active" {
		sessionActivatedAt = &nowUTC
		lastStatusChangedAt = &nowUTC
	}
	// Booking 'pending' memegang slot sementara (hold). Lewat masa ini tanpa
	// bayar → scheduler membatalkannya & slot kembali bebas.
	var holdUntil *time.Time
	if bookingStatus == "pending" {
		h := nowUTC.Add(time.Duration(policy.HoldMinutes) * time.Minute)
		holdUntil = &h
	}

	// 8. KONSTRUKSI MODEL BOOKING
	newBooking := Booking{
		ID:                  uuid.New(),
		TenantID:            tID,
		CustomerID:          cust.ID,
		ResourceID:          rID,
		StartTime:           start,
		EndTime:             end,
		AccessToken:         uuid.New(),
		Status:              bookingStatus, // Gunakan status hasil seleksi
		PromoID:             promoID,
		PromoCode:           promoCode,
		OriginalGrandTotal:  originalGrandTotalValue,
		DiscountAmount:      discountAmount,
		PromoSnapshot:       promoSnapshot,
		BaseSubtotal:        baseLine,
		PricingRuleDiscount: pricingRuleDiscount,
		PricingRuleSnapshot: pricingRuleSnapshot,
		LoyaltyPointsUsed:   loyaltyPointsUsed,
		LoyaltyRewardValue:  loyaltyRewardValue,
		LoyaltyRewardCardID: loyaltyRewardCardID,
		GrandTotal:          grandTotal,
		DepositAmount:       depositAmount,
		PaidAmount:          paidAmount,
		BalanceDue:          balanceDue,
		PaymentStatus:       paymentStatus,
		PaymentMethod:       paymentMethod,
		PaymentMode:         policy.Mode,
		SessionActivatedAt:  sessionActivatedAt,
		LastStatusChangedAt: lastStatusChangedAt,
		HoldUntil:           holdUntil,
		FormAnswers:         formAnswers,
		CustomerNote:        cleanCustomerNote(req.CustomerNote),
		CreatedAt:           time.Now().UTC(),
	}

	// 9. EKSEKUSI PENYIMPANAN
	if err := s.repo.CreateWithItems(ctx, newBooking, itemUUIDs, req.Duration, redemption); err != nil {
		return nil, nil, fmt.Errorf("GAGAL MENYIMPAN TRANSAKSI: %w", err)
	}
	// Tandai pembuat di event booking.created: admin (booking manual) atau
	// pelanggan (booking mandiri, actor_name = nama pelanggan). Event lama tanpa
	// nama tak diketahui pembuatnya → daftar tidak menampilkan label.
	creator := actor
	if !isManualWalkIn || creator.Type == "customer" {
		creator = ActorContext{Type: "customer", Name: strings.TrimSpace(req.CustomerName)}
		if creator.Name == "" {
			creator.Name = "Pelanggan"
		}
	}
	{
		if err := s.repo.SetCreatedEventActor(ctx, newBooking.ID, creator); err != nil {
			log.Printf("reservation: gagal tandai pembuat booking %s: %v", newBooking.ID, err)
		}
	}
	s.customerService.InvalidateTenantCache(ctx, tID)
	if detail, detailErr := s.repo.FindByID(ctx, newBooking.ID, tID); detailErr == nil {
		s.emitBookingRealtime(ctx, "booking.created", detail, map[string]any{
			"actor_type": "customer",
		})
	}

	custName := strings.TrimSpace(cust.Name)
	if custName == "" {
		custName = "Customer"
	}
	if isManualWalkIn {
		// Dibuatkan admin → beri tahu customer (bila punya akun terhubung).
		if s.custNotifier != nil && cust.ID != uuid.Nil {
			data := map[string]string{"booking_id": newBooking.ID.String()}
			go s.custNotifier.NotifyCustomer(context.Background(), cust.ID, "booking_created_for_you",
				"Booking dibuatkan", "Tenant membuatkan reservasi untukmu. Cek detailnya di aplikasi.", data)
		}
		// Dibuat admin → admin/staff lain ikut tahu (pelaku dikecualikan).
		s.notifyStaffOfAdminChange(tID, newBooking.ID, actor, "booking.created", "Booking baru")
	} else {
		// Booking mandiri customer → beri tahu staff ada reservasi baru.
		if s.staffNotifier != nil {
			body := custName
			if resName := strings.TrimSpace(resDetail.Name); resName != "" {
				body += " · " + resName
			}
			if newBooking.CustomerNote != nil {
				body += " · Ada pesan: " + truncateRunes(*newBooking.CustomerNote, 60)
			}
			data := map[string]string{"type": "booking.created", "booking_id": newBooking.ID.String()}
			go s.staffNotifier.NotifyTenantStaff(context.Background(), tID.String(), "", "Booking baru", body, data)
		}
	}

	return &newBooking, cust, nil
}

// ExtendSession menangani penambahan durasi dari Admin Panel/POS Live Dashboard
func (s *Service) ExtendSession(ctx context.Context, bookingID string, tenantID string, additionalDuration int, actor ActorContext) error {
	return s.ExtendSessionWithItem(ctx, bookingID, tenantID, additionalDuration, "", actor)
}

// ExtendSessionWithItem: itemID kosong = tambah paket yang sedang dipakai
// (perilaku lama). itemID terisi = tambah paket utama lain dari resource yang
// sama (mis. sesi pagi 4 jam + "Sesi 1 jam"); durasi & harga ikut paket itu.
func (s *Service) ExtendSessionWithItem(ctx context.Context, bookingID string, tenantID string, additionalDuration int, itemID string, actor ActorContext) error {
	bID, _ := uuid.Parse(bookingID)
	tID, _ := uuid.Parse(tenantID)

	booking, err := s.repo.FindByID(ctx, bID, tID)
	if err != nil || booking == nil {
		return errors.New("SESI TIDAK DITEMUKAN")
	}

	unitMinutes := booking.UnitDuration
	if unitMinutes <= 0 {
		unitMinutes = 60
	}
	var item *ExtendItem
	if strings.TrimSpace(itemID) != "" {
		iid, perr := uuid.Parse(strings.TrimSpace(itemID))
		if perr != nil {
			return errors.New("PAKET TIDAK VALID")
		}
		it, ierr := s.repo.GetExtendItem(ctx, booking.ResourceID, iid)
		if ierr != nil || it == nil {
			return errors.New("PAKET TIDAK DITEMUKAN UNTUK RESOURCE INI")
		}
		item = it
		unitMinutes = it.UnitDuration
	}
	mainItem, _ := s.repo.GetBookingMainItem(ctx, bID)
	priceUnit := "hour"
	if item != nil {
		priceUnit = item.PriceUnit
	} else if mainItem != nil {
		priceUnit = mainItem.PriceUnit
	}
	loc := s.resolveTenantLocation(ctx, tID)
	// Bulanan/tahunan = bulan kalender (sama dgn saat booking dibuat).
	newEndTime := addBookingUnits(booking.EndTime, additionalDuration, unitMinutes, priceUnit, loc)
	interday := isInterdayPriceUnit(priceUnit)

	// Paket lain: potongan tambahan [end lama, end baru] wajib memenuhi aturan
	// jam & hari paket itu (mis. paket malam 18–21 tak bisa menyambung 12:00).
	// Paket saat ini juga (mis. sesi pagi 08–12 tak bisa diperpanjang ke 16:00).
	rulesItem := item
	if rulesItem == nil {
		rulesItem = mainItem
	}
	if rulesItem != nil && !interday {
		ls, le := bookingWindowInLocation(booking.EndTime, newEndTime, loc)
		if err := validatePackageTimeWindow(rulesItem.Metadata, ls, le); err != nil {
			return err
		}
		if err := validatePackageDayWindow(rulesItem.Metadata, ls); err != nil {
			return err
		}
	}

	maxEnd := time.Date(
		booking.EndTime.Year(),
		booking.EndTime.Month(),
		booking.EndTime.Day(),
		23, 59, 59, 0,
		booking.EndTime.Location(),
	)
	// Batas "habis hari ini" hanya untuk sesi per jam/sesi; sewa harian s/d
	// tahunan memang melintasi hari (bentrok tetap dicek di repository).
	if !interday && newEndTime.After(maxEnd) {
		return errors.New("MAX EXTENSION SESSION TERCAPAI")
	}

	err = s.repo.ExtendSessionWithValidation(
		ctx,
		bID,
		booking.ResourceID,
		booking.EndTime,
		newEndTime,
		additionalDuration,
		item,
		actor,
	)
	if err == nil {
		s.customerService.InvalidateTenantCache(ctx, tID)
		if detail, detailErr := s.repo.FindByID(ctx, bID, tID); detailErr == nil {
			s.emitBookingRealtime(ctx, "session.extended", detail, map[string]any{
				"actor_type":          actor.Type,
				"actor_user_id":       actorIDString(actor.UserID),
				"actor_name":          actor.Name,
				"actor_role":          actor.Role,
				"additional_duration": additionalDuration,
			})
			s.notifyInSessionActivity(tID, detail, actor,
				"session_extended", "Sesi diperpanjang",
				"Durasi sesi kamu diperpanjang. Cek detail di aplikasi.",
				"Sesi diperpanjang", "Customer memperpanjang durasi sesi.")
		}
	}
	return err
}

// notifyInSessionActivity mengirim push dua arah untuk aktivitas di dalam sesi
// (perpanjang sesi, add-on, F&B). Customer sebagai actor → beri tahu staff;
// staff/admin sebagai actor → beri tahu customer. Best-effort & async.
func (s *Service) notifyInSessionActivity(tenantID uuid.UUID, detail *BookingDetail, actor ActorContext, custType, custTitle, custBody, staffTitle, staffBody string) {
	if detail == nil {
		return
	}
	data := map[string]string{"booking_id": detail.ID.String()}
	if actor.Type == "customer" {
		if s.staffNotifier != nil {
			go s.staffNotifier.NotifyTenantStaff(context.Background(), tenantID.String(), "", staffTitle, staffBody, data)
		}
		return
	}
	if s.custNotifier != nil && detail.CustomerID != uuid.Nil {
		go s.custNotifier.NotifyCustomer(context.Background(), detail.CustomerID, custType, custTitle, custBody, data)
	}
}

// UpdateStatus menangani transisi status (Ongoing, Completed, dll) & Sinkronisasi CRM Stats
func (s *Service) UpdateStatus(ctx context.Context, id, tenantID, status string, actor ActorContext) error {
	bID, _ := uuid.Parse(id)
	tID, _ := uuid.Parse(tenantID)
	status = strings.ToLower(strings.TrimSpace(status))
	if status == "ongoing" {
		status = "active"
	}

	// Ambil detail sebelum update untuk mendapatkan CustomerID & Total Spending
	booking, err := s.repo.FindByID(ctx, bID, tID)
	if err != nil {
		return err
	}
	if err := validateBookingTransition(booking.Status, status, booking.PaymentStatus, booking.DepositAmount, booking.DepositOverrideActive); err != nil {
		return err
	}
	if status == "no_show" && time.Now().Before(booking.StartTime) {
		return errors.New("BELUM WAKTUNYA, JADWAL BOOKING BELUM LEWAT")
	}

	if err := s.repo.UpdateStatus(ctx, bID, tID, status, actor); err != nil {
		return err
	}
	s.customerService.InvalidateTenantCache(ctx, tID)
	s.auditBooking(ctx, tID, bID, actor, "booking_"+status)

	if updatedRealtime, realtimeErr := s.repo.FindByID(ctx, bID, tID); realtimeErr == nil {
		s.emitBookingRealtime(ctx, mapBookingRealtimeType(status), updatedRealtime, map[string]any{
			"actor_type":    actor.Type,
			"actor_user_id": actorIDString(actor.UserID),
			"actor_name":    actor.Name,
			"actor_role":    actor.Role,
		})
	}

	if status == "active" {
		updated, findErr := s.repo.FindByID(ctx, bID, tID)
		if findErr == nil {
			_ = s.sendSessionStarted(ctx, updated)
			if s.deviceService != nil {
				_ = s.deviceService.EnqueueSessionStart(ctx, tID.String(), bID.String())
			}
		}
	}

	// CRM HOOK: Update statistik kunjungan & belanja jika status selesai
	if status == "completed" {
		totalSpent := int64(booking.GrandTotal)
		_ = s.customerService.SyncStats(ctx, booking.CustomerID, totalSpent)
		if s.deviceService != nil {
			_ = s.deviceService.EnqueueTimeout(ctx, tID.String(), bID.String())
			_ = s.deviceService.EnqueueStandbyByResource(ctx, tID.String(), booking.ResourceID.String())
		}
	}

	if status == "cancelled" && s.deviceService != nil {
		_ = s.deviceService.EnqueueStandbyByResource(ctx, tID.String(), booking.ResourceID.String())
	}

	// Notifikasi inbox customer untuk transisi penting (best-effort, async).
	if s.custNotifier != nil && booking.CustomerID != uuid.Nil {
		data := map[string]string{"booking_id": bID.String()}
		switch status {
		case "confirmed":
			go s.custNotifier.NotifyCustomer(context.Background(), booking.CustomerID, "booking_confirmed",
				"Booking dikonfirmasi", "Reservasimu sudah dikonfirmasi tenant. Sampai jumpa!", data)
		case "cancelled":
			go s.custNotifier.NotifyCustomer(context.Background(), booking.CustomerID, "booking_cancelled",
				"Booking dibatalkan", "Booking kamu telah dibatalkan. Cek detail di aplikasi.", data)
		case "completed":
			go s.custNotifier.NotifyCustomer(context.Background(), booking.CustomerID, "booking_completed",
				"Sesi selesai", "Terima kasih! Yuk beri ulasan untuk pengalaman kamu.", data)
		}
	}

	// Awareness loyalti: earn bisa terbit saat booking selesai (bila sudah lunas).
	if status == "completed" && s.loyaltyFlusher != nil && booking.CustomerID != uuid.Nil {
		go s.loyaltyFlusher.Flush(context.Background(), tID, booking.CustomerID)
	}

	// Dibatalkan admin → admin/staff lain ikut tahu.
	if status == "cancelled" {
		s.notifyStaffOfAdminChange(tID, bID, actor, "booking.cancelled", "Booking dibatalkan")
	}

	// Booking dibatalkan oleh CUSTOMER → beri tahu staff (slot kembali kosong).
	if status == "cancelled" && actor.Type == "customer" && s.staffNotifier != nil {
		data := map[string]string{"type": "booking.cancelled", "booking_id": bID.String()}
		go s.staffNotifier.NotifyTenantStaff(context.Background(), tID.String(), "",
			"Booking dibatalkan", "Customer membatalkan reservasi. Slot kembali kosong.", data)
	}

	// Re-evaluasi BOGO: bila yang dibatalkan leg "beli" (berbayar), batalkan leg
	// gratis pasangannya yang jadi yatim. Leg gratis grand<=0 → tak memicu rekursi.
	if status == "cancelled" && booking.GrandTotal > 0 {
		s.revokeOrphanedBogoFree(ctx, tID, booking.CustomerID, booking.StartTime, booking.EndTime)
	}

	return nil
}

// revokeOrphanedBogoFree membatalkan leg gratis BOGO yang kehilangan pasangan
// "beli" di slot ini, lalu emit realtime + notif per leg yang dibatalkan.
func (s *Service) revokeOrphanedBogoFree(ctx context.Context, tenantID, customerID uuid.UUID, start, end time.Time) {
	orphans, err := s.repo.ReevaluateBogoFreeAtSlot(ctx, tenantID, customerID, start, end)
	if err != nil || len(orphans) == 0 {
		return
	}
	s.customerService.InvalidateTenantCache(ctx, tenantID)
	for _, o := range orphans {
		if detail, derr := s.repo.FindByID(ctx, o.ID, tenantID); derr == nil {
			s.emitBookingRealtime(ctx, "booking.cancelled", detail, map[string]any{"actor_type": "system"})
		}
		if s.deviceService != nil {
			_ = s.deviceService.EnqueueStandbyByResource(ctx, tenantID.String(), o.ResourceID.String())
		}
		if s.custNotifier != nil && customerID != uuid.Nil {
			go s.custNotifier.NotifyCustomer(context.Background(), customerID, "booking_cancelled",
				"Booking gratis dibatalkan",
				"Booking gratis dibatalkan karena booking berbayar pasangannya tidak jadi. Slot kembali kosong.",
				map[string]string{"booking_id": o.ID.String()})
		}
	}
}

// Reschedule memindahkan jam/tanggal booking (resource tetap sama) tanpa
// menyentuh status atau histori pembayaran. Hanya booking yang belum berjalan
// (pending/confirmed) yang boleh dijadwal ulang - sesi yang sudah aktif harus
// diselesaikan/dibatalkan lewat jalur normal.
func (s *Service) Reschedule(ctx context.Context, id, tenantID string, newStart, newEnd time.Time, reason string, actor ActorContext) error {
	bID, err := uuid.Parse(id)
	if err != nil {
		return errors.New("booking tidak valid")
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return errors.New("tenant tidak valid")
	}
	if !newEnd.After(newStart) {
		return errors.New("JAM SELESAI HARUS SETELAH JAM MULAI")
	}

	booking, err := s.repo.FindByID(ctx, bID, tID)
	if err != nil {
		return err
	}
	if booking.Status != "pending" && booking.Status != "confirmed" {
		return errors.New("BOOKING YANG SUDAH BERJALAN/SELESAI/BATAL TIDAK BISA DIJADWAL ULANG")
	}

	if err := s.repo.RescheduleBooking(ctx, bID, tID, newStart, newEnd, reason, actor); err != nil {
		return err
	}
	s.customerService.InvalidateTenantCache(ctx, tID)
	s.auditBooking(ctx, tID, bID, actor, "booking_rescheduled")

	if updated, findErr := s.repo.FindByID(ctx, bID, tID); findErr == nil {
		s.emitBookingRealtime(ctx, "booking.rescheduled", updated, map[string]any{
			"actor_type":    actor.Type,
			"actor_user_id": actorIDString(actor.UserID),
			"actor_name":    actor.Name,
			"actor_role":    actor.Role,
		})
	}
	// Jadwal diubah oleh staff → beri tahu customer.
	if actor.Type != "customer" && s.custNotifier != nil && booking.CustomerID != uuid.Nil {
		data := map[string]string{"booking_id": bID.String()}
		go s.custNotifier.NotifyCustomer(context.Background(), booking.CustomerID, "booking_rescheduled",
			"Jadwal diperbarui", "Jadwal booking kamu diubah tenant. Cek detail terbaru di aplikasi.", data)
	}
	s.notifyStaffOfAdminChange(tID, bID, actor, "booking.rescheduled", "Jadwal booking diubah")
	return nil
}

// UpdateInternalNote menyimpan catatan bebas admin pada booking (mis. untuk
// komunikasi antar-shift), tidak terlihat oleh customer.
func (s *Service) UpdateInternalNote(ctx context.Context, id, tenantID, note string, actor ActorContext) error {
	bID, err := uuid.Parse(id)
	if err != nil {
		return errors.New("booking tidak valid")
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return errors.New("tenant tidak valid")
	}
	return s.repo.UpdateInternalNote(ctx, bID, tID, note, actor)
}

func (s *Service) Delete(ctx context.Context, id, tenantID, reason string, actor ActorContext) error {
	bID, err := uuid.Parse(id)
	if err != nil {
		return errors.New("booking tidak valid")
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return errors.New("tenant tidak valid")
	}
	if actor.Type == "" {
		return errors.New("aktor admin tidak valid")
	}

	deleted, err := s.repo.Delete(ctx, bID, tID, reason, actor)
	if err != nil {
		return err
	}
	if deleted != nil {
		s.customerService.InvalidateTenantCache(ctx, tID)
		if s.deviceService != nil && (deleted.Status == "active" || deleted.Status == "ongoing") {
			_ = s.deviceService.EnqueueStandbyByResource(ctx, tID.String(), deleted.ResourceID.String())
		}
	}
	return nil
}

func (s *Service) RecordDepositByAdmin(ctx context.Context, id, tenantID, notes string, amount float64, actor ActorContext) error {
	bID, err := uuid.Parse(id)
	if err != nil {
		return errors.New("ID BOOKING TIDAK VALID")
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return errors.New("ID TENANT TIDAK VALID")
	}

	booking, err := s.repo.FindByID(ctx, bID, tID)
	if err != nil || booking == nil {
		return errors.New("BOOKING TIDAK DITEMUKAN")
	}

	status := strings.ToLower(strings.TrimSpace(booking.Status))
	if status != "pending" && status != "confirmed" {
		return errors.New("PENCATATAN DP HANYA TERSEDIA UNTUK BOOKING YANG BELUM DIMULAI")
	}
	if booking.DepositAmount <= 0 {
		return errors.New("BOOKING INI TIDAK MEMERLUKAN DP")
	}
	if amount < 0 {
		return errors.New("NOMINAL DP TIDAK VALID")
	}
	if amount > 0 && amount > booking.GrandTotal {
		return errors.New("NOMINAL DP MELEBIHI TOTAL BOOKING")
	}
	paymentStatus := strings.ToLower(strings.TrimSpace(booking.PaymentStatus))
	if paymentStatus == "partial_paid" || paymentStatus == "paid" || paymentStatus == "settled" {
		return errors.New("DP SUDAH TERCATAT")
	}
	for _, item := range booking.PaymentAttempts {
		if strings.EqualFold(strings.TrimSpace(item.PaymentScope), "deposit") &&
			(strings.EqualFold(strings.TrimSpace(item.Status), "submitted") || strings.EqualFold(strings.TrimSpace(item.Status), "awaiting_verification")) {
			return errors.New("SUDAH ADA PEMBAYARAN DP MANUAL YANG MENUNGGU VERIFIKASI")
		}
	}

	if err := s.repo.RecordDepositByAdmin(ctx, bID, tID, strings.TrimSpace(notes), amount, actor); err != nil {
		return err
	}
	s.customerService.InvalidateTenantCache(ctx, tID)
	s.auditBooking(ctx, tID, bID, actor, "booking_deposit_recorded")

	if updated, findErr := s.repo.FindByID(ctx, bID, tID); findErr == nil && updated != nil {
		s.emitBookingRealtime(ctx, "payment.dp.paid", updated, map[string]any{
			"actor_type":    actor.Type,
			"actor_user_id": actorIDString(actor.UserID),
			"actor_name":    actor.Name,
			"actor_role":    actor.Role,
			"payment_mode":  "admin_recorded",
		})
	}
	return nil
}

func (s *Service) OverrideDepositRequirement(ctx context.Context, id, tenantID, reason string, actor ActorContext) error {
	bID, err := uuid.Parse(id)
	if err != nil {
		return errors.New("ID BOOKING TIDAK VALID")
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return errors.New("ID TENANT TIDAK VALID")
	}

	booking, err := s.repo.FindByID(ctx, bID, tID)
	if err != nil || booking == nil {
		return errors.New("BOOKING TIDAK DITEMUKAN")
	}

	status := strings.ToLower(strings.TrimSpace(booking.Status))
	if status != "pending" && status != "confirmed" {
		return errors.New("OVERRIDE DP HANYA BISA DIBERIKAN SEBELUM SESI DIMULAI")
	}
	if booking.DepositAmount <= 0 {
		return errors.New("BOOKING INI TIDAK MEMERLUKAN DP")
	}
	paymentStatus := strings.ToLower(strings.TrimSpace(booking.PaymentStatus))
	if paymentStatus == "partial_paid" || paymentStatus == "paid" || paymentStatus == "settled" {
		return errors.New("DP SUDAH TERCATAT, OVERRIDE TIDAK DIPERLUKAN")
	}
	for _, item := range booking.PaymentAttempts {
		if strings.EqualFold(strings.TrimSpace(item.PaymentScope), "deposit") &&
			(strings.EqualFold(strings.TrimSpace(item.Status), "submitted") || strings.EqualFold(strings.TrimSpace(item.Status), "awaiting_verification")) {
			return errors.New("SELESAIKAN DULU REVIEW DP MANUAL YANG SUDAH DIKIRIM")
		}
	}
	if booking.DepositOverrideActive {
		return errors.New("OVERRIDE DP SUDAH AKTIF")
	}

	if err := s.repo.OverrideDepositRequirement(ctx, bID, tID, strings.TrimSpace(reason), actor); err != nil {
		return err
	}
	s.customerService.InvalidateTenantCache(ctx, tID)
	s.auditBooking(ctx, tID, bID, actor, "booking_deposit_override")

	if updated, findErr := s.repo.FindByID(ctx, bID, tID); findErr == nil && updated != nil {
		s.emitBookingRealtime(ctx, "booking.dp_override.enabled", updated, map[string]any{
			"actor_type":              actor.Type,
			"actor_user_id":           actorIDString(actor.UserID),
			"actor_name":              actor.Name,
			"actor_role":              actor.Role,
			"deposit_override_active": true,
			"deposit_override_reason": strings.TrimSpace(reason),
		})
	}
	return nil
}

func (s *Service) ActivateForCustomer(ctx context.Context, bookingID, tenantID, customerID string) (*BookingDetail, error) {
	detail, err := s.GetDetailForCustomer(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return nil, err
	}

	status := strings.ToLower(strings.TrimSpace(detail.Status))
	if status == "active" || status == "ongoing" {
		return detail, nil
	}
	if status == "completed" || status == "cancelled" {
		return nil, errors.New("SESI SUDAH TIDAK BISA DIAKTIFKAN")
	}

	// Validasi Waktu: Tidak bisa diaktifkan sebelum StartTime
	now := time.Now().UTC()
	if now.Before(detail.StartTime) {
		return nil, errors.New("SESI BELUM BISA DIAKTIFKAN SEBELUM WAKTUNYA DIMULAI")
	}

	// Validasi Pembayaran: Wajib sudah bayar DP (status minimal partial_paid, paid, atau settled)
	paymentStatus := strings.ToLower(strings.TrimSpace(detail.PaymentStatus))
	if paymentStatus == "pending" || paymentStatus == "expired" || paymentStatus == "failed" {
		if detail.DepositAmount > 0 {
			return nil, errors.New("SELESAIKAN PEMBAYARAN DP TERLEBIH DAHULU UNTUK MENGAKTIFKAN SESI")
		}
	}

	if err := s.UpdateStatus(ctx, bookingID, detail.TenantID.String(), "active", ActorContext{Type: "customer"}); err != nil {
		return nil, err
	}
	return s.GetDetailForCustomer(ctx, bookingID, detail.TenantID.String(), customerID)
}

// RecordAdminCancellation menyimpan alasan + mencatat timeline saat admin
// membatalkan booking. Non-fatal (best effort).
func (s *Service) RecordAdminCancellation(ctx context.Context, bookingID, tenantID, reason string, actor ActorContext) {
	bID, err := uuid.Parse(bookingID)
	if err != nil {
		return
	}
	tID, _ := uuid.Parse(tenantID)
	trimmed := strings.TrimSpace(reason)
	by := actor.Type
	if by == "" {
		by = "admin"
	}
	_ = s.repo.SetCancellationReason(ctx, bID, by, trimmed)
	_ = s.repo.LogBookingEvent(ctx, BookingEventInput{
		BookingID:   bID,
		TenantID:    tID,
		ActorUserID: actor.UserID,
		ActorType:   by,
		ActorName:   actor.Name,
		ActorRole:   actor.Role,
		EventType:   "booking_cancelled",
		Title:       "Booking dibatalkan oleh admin",
		Description: trimmed,
		Metadata: map[string]any{
			"cancelled_by": by,
			"reason":       trimmed,
		},
	})
}

// CancelForCustomer membatalkan booking dari sisi customer, tunduk pada
// kebijakan pembatalan tenant (aktif/tidak, status, cutoff, wajib alasan).
func (s *Service) CancelForCustomer(ctx context.Context, bookingID, tenantID, customerID, reason string) (*BookingDetail, error) {
	detail, err := s.GetDetailForCustomer(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return nil, err
	}

	policy, err := s.repo.GetCancellationPolicy(ctx, detail.TenantID)
	if err != nil {
		return nil, err
	}
	// Booking yang belum dibayar (paid_amount <= 0) tak berkewajiban apa pun →
	// customer selalu boleh batal (tetap tunduk status & cutoff di bawah),
	// walau tenant belum mengaktifkan pembatalan mandiri. Hanya booking yang
	// sudah ada uang masuk (DP/lunas) yang butuh toggle tenant (ada implikasi
	// refund sesuai refund_mode).
	freeCancel := detail.PaidAmount <= 0
	if !policy.CustomerCancelEnabled && !freeCancel {
		return nil, errors.New("PEMBATALAN MANDIRI TIDAK DIAKTIFKAN OLEH BISNIS")
	}

	status := strings.ToLower(strings.TrimSpace(detail.Status))
	allowed := false
	for _, a := range strings.Split(policy.AllowedStatuses, ",") {
		if strings.ToLower(strings.TrimSpace(a)) == status {
			allowed = true
			break
		}
	}
	if !allowed {
		return nil, errors.New("BOOKING TIDAK BISA DIBATALKAN PADA STATUS INI")
	}

	if policy.RequireReason && strings.TrimSpace(reason) == "" {
		return nil, errors.New("ALASAN PEMBATALAN WAJIB DIISI")
	}

	if policy.CutoffHours > 0 {
		cutoff := detail.StartTime.Add(-time.Duration(policy.CutoffHours) * time.Hour)
		if time.Now().UTC().After(cutoff) {
			return nil, errors.New("SUDAH MELEWATI BATAS WAKTU PEMBATALAN")
		}
	}

	if err := s.UpdateStatus(ctx, bookingID, detail.TenantID.String(), "cancelled", ActorContext{Type: "customer"}); err != nil {
		return nil, err
	}

	// Persist alasan + catat ke timeline audit. Non-fatal kalau gagal.
	trimmedReason := strings.TrimSpace(reason)
	_ = s.repo.SetCancellationReason(ctx, detail.ID, "customer", trimmedReason)
	var custPtr *uuid.UUID
	if cid, perr := uuid.Parse(customerID); perr == nil {
		custPtr = &cid
	}
	_ = s.repo.LogBookingEvent(ctx, BookingEventInput{
		BookingID:   detail.ID,
		TenantID:    detail.TenantID,
		CustomerID:  custPtr,
		ActorType:   "customer",
		ActorName:   detail.CustomerName,
		EventType:   "booking_cancelled",
		Title:       "Booking dibatalkan oleh customer",
		Description: trimmedReason,
		Metadata: map[string]any{
			"cancelled_by": "customer",
			"refund_mode":  policy.RefundMode,
			"reason":       trimmedReason,
		},
	})
	// Refund diproses manual oleh admin sesuai refund_mode kebijakan.
	return s.GetDetailForCustomer(ctx, bookingID, detail.TenantID.String(), customerID)
}

// RescheduleForCustomer memindah jadwal booking oleh customer sendiri. Gate:
// self-service pembatalan aktif (dipakai sbg izin ubah jadwal), status masih
// pending/confirmed, dan belum lewat cutoff. Ketersediaan slot dicek klien via
// endpoint availability sebelum submit.
func (s *Service) RescheduleForCustomer(ctx context.Context, bookingID, tenantID, customerID string, newStart, newEnd time.Time, reason string) (*BookingDetail, error) {
	detail, err := s.GetDetailForCustomer(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return nil, err
	}

	policy, err := s.repo.GetCancellationPolicy(ctx, detail.TenantID)
	if err != nil {
		return nil, err
	}
	if !policy.CustomerCancelEnabled {
		return nil, errors.New("UBAH JADWAL MANDIRI TIDAK DIAKTIFKAN OLEH BISNIS")
	}

	status := strings.ToLower(strings.TrimSpace(detail.Status))
	if status != "pending" && status != "confirmed" {
		return nil, errors.New("BOOKING PADA STATUS INI TIDAK BISA DIJADWAL ULANG")
	}
	if policy.CutoffHours > 0 {
		cutoff := detail.StartTime.Add(-time.Duration(policy.CutoffHours) * time.Hour)
		if time.Now().UTC().After(cutoff) {
			return nil, errors.New("SUDAH MELEWATI BATAS WAKTU UBAH JADWAL")
		}
	}

	// Reschedule mandiri customer memakai grid slot → jam-mulai baru wajib
	// sejajar interval (jaring pengaman; reschedule oleh staff tetap bebas).
	interval := s.GetResourceSlotInterval(ctx, detail.ResourceID.String())
	totalMin := int(newEnd.Sub(newStart).Minutes())
	localStart := newStart.In(s.resolveTenantLocation(ctx, detail.TenantID))
	if err := s.validateStartAlignment(ctx, detail.TenantID, interval, totalMin, localStart); err != nil {
		return nil, err
	}

	if err := s.Reschedule(ctx, bookingID, detail.TenantID.String(), newStart, newEnd, strings.TrimSpace(reason), ActorContext{Type: "customer", Name: detail.CustomerName}); err != nil {
		return nil, err
	}
	return s.GetDetailForCustomer(ctx, bookingID, detail.TenantID.String(), customerID)
}

func (s *Service) CompleteForCustomer(ctx context.Context, bookingID, tenantID, customerID string) (*BookingDetail, error) {
	detail, err := s.GetDetailForCustomer(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return nil, err
	}

	status := strings.ToLower(strings.TrimSpace(detail.Status))
	if status != "active" && status != "ongoing" {
		return nil, errors.New("HANYA SESI YANG SEDANG AKTIF YANG BISA DIAKHIRI")
	}

	if err := s.UpdateStatus(ctx, bookingID, detail.TenantID.String(), "completed", ActorContext{Type: "customer"}); err != nil {
		return nil, err
	}
	return s.GetDetailForCustomer(ctx, bookingID, detail.TenantID.String(), customerID)
}

func (s *Service) SettleCash(ctx context.Context, id, tenantID string, actor ActorContext) error {
	bID, err := uuid.Parse(id)
	if err != nil {
		return errors.New("ID BOOKING TIDAK VALID")
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return errors.New("ID TENANT TIDAK VALID")
	}
	detail, err := s.repo.FindByID(ctx, bID, tID)
	if err != nil || detail == nil {
		return errors.New("BOOKING TIDAK DITEMUKAN")
	}
	status := strings.ToLower(strings.TrimSpace(detail.Status))
	if status != "completed" {
		return errors.New("PELUNASAN CASH HANYA TERSEDIA SETELAH SESI SELESAI")
	}
	if detail.BalanceDue <= 0 || strings.EqualFold(strings.TrimSpace(detail.PaymentStatus), "settled") {
		return errors.New("BOOKING INI SUDAH TIDAK MEMILIKI SISA TAGIHAN")
	}
	if err := s.repo.SettlePaymentCash(ctx, bID, tID, actor, nil, nil); err != nil {
		return err
	}
	s.customerService.InvalidateTenantCache(ctx, tID)

	detail, err = s.repo.FindByID(ctx, bID, tID)
	if err != nil || detail == nil {
		return nil
	}
	s.emitBookingRealtime(ctx, "payment.cash.settled", detail, map[string]any{
		"actor_type":      actor.Type,
		"actor_user_id":   actorIDString(actor.UserID),
		"actor_name":      actor.Name,
		"actor_role":      actor.Role,
		"settlement_mode": "cash",
	})
	// Awareness loyalti: pelunasan cash → earn stempel terbit (completed+settled).
	if s.loyaltyFlusher != nil && detail.CustomerID != uuid.Nil {
		go s.loyaltyFlusher.Flush(context.Background(), detail.TenantID, detail.CustomerID)
	}

	tenantSlug, err := s.repo.GetTenantSlug(ctx, tID)
	if err != nil {
		return nil
	}

	payCash := wamsg.Payment{GrandTotal: detail.GrandTotal, Deposit: detail.DepositAmount, Paid: detail.PaidAmount}
	msg := wamsg.PaymentReceived(detail.CustomerName, "pelunasan cash", detail.ID.String(), detail.ResourceName, payCash, bookingVerifyURL(tenantSlug, detail.AccessToken.String()))
	// Awareness loyalti via WhatsApp (menjangkau customer tanpa app). Earn sudah
	// terbit di SettlePaymentCash, jadi WALine membaca state kartu terbaru.
	if s.loyaltyFlusher != nil && detail.CustomerID != uuid.Nil {
		if line := s.loyaltyFlusher.WALine(ctx, detail.TenantID, detail.CustomerID); line != "" {
			msg += "\n\n" + line
		}
	}
	_, _ = fonnte.SendAutoForTenant(detail.TenantID.String(), detail.CustomerPhone, msg)
	return nil
}

func (s *Service) emitBookingRealtime(ctx context.Context, eventType string, booking *BookingDetail, meta map[string]any) {
	if booking != nil && s.calendarKicker != nil {
		s.calendarKicker.KickString(booking.TenantID.String())
	}
	if s.realtime == nil || booking == nil {
		return
	}

	event := platformrealtime.NewEvent(eventType)
	event.TenantID = booking.TenantID.String()
	event.EntityType = "booking"
	event.EntityID = booking.ID.String()
	event.Summary = map[string]any{
		"status":                  booking.Status,
		"payment_status":          booking.PaymentStatus,
		"resource_name":           booking.ResourceName,
		"customer_name":           booking.CustomerName,
		"start_time":              booking.StartTime,
		"end_time":                booking.EndTime,
		"grand_total":             booking.GrandTotal,
		"balance_due":             booking.BalanceDue,
		"deposit_override_active": booking.DepositOverrideActive,
		"deposit_override_reason": booking.DepositOverrideReason,
		"deposit_override_by":     booking.DepositOverrideBy,
		"deposit_override_at":     booking.DepositOverrideAt,
	}
	event.Refs = map[string]any{
		"booking_id":  booking.ID.String(),
		"resource_id": booking.ResourceID.String(),
		"customer_id": booking.CustomerID.String(),
	}
	event.Meta = meta

	_ = s.realtime.Publish(platformrealtime.TenantBookingsChannel(booking.TenantID.String()), event)
	_ = s.realtime.Publish(platformrealtime.TenantBookingChannel(booking.TenantID.String(), booking.ID.String()), event)
	_ = s.realtime.Publish(platformrealtime.TenantDashboardChannel(booking.TenantID.String()), event)
	if booking.CustomerID != uuid.Nil {
		_ = s.realtime.Publish(platformrealtime.CustomerBookingsChannel(booking.CustomerID.String()), event)
		_ = s.realtime.Publish(platformrealtime.CustomerBookingChannel(booking.CustomerID.String(), booking.ID.String()), event)
	}
	_ = ctx
}

func mapBookingRealtimeType(status string) string {
	switch status {
	case "confirmed":
		return "booking.confirmed"
	case "active":
		return "session.activated"
	case "completed":
		return "session.completed"
	case "cancelled":
		return "booking.cancelled"
	case "no_show":
		return "booking.no_show"
	default:
		return "booking.updated"
	}
}

func (s *Service) resolveTenantLocation(ctx context.Context, tenantID uuid.UUID) *time.Location {
	if s != nil && s.repo != nil && tenantID != uuid.Nil {
		if timezone, err := s.repo.GetTenantTimezone(ctx, tenantID); err == nil {
			if location, loadErr := time.LoadLocation(strings.TrimSpace(timezone)); loadErr == nil {
				return location
			}
		}
	}
	return time.Local
}

func parseBookingStartTime(raw string, location *time.Location) (time.Time, error) {
	start, err := time.Parse(time.RFC3339, raw)
	if err == nil {
		return start, nil
	}
	layout := "2006-01-02T15:04:05"
	return time.ParseInLocation(layout, raw, location)
}

func bookingWindowInLocation(start, end time.Time, location *time.Location) (time.Time, time.Time) {
	if location == nil {
		location = time.Local
	}
	return start.In(location), end.In(location)
}

func (s *Service) ExchangeAccessToken(ctx context.Context, accessToken string) (*BookingDetail, *customer.Customer, string, error) {
	tokenUUID, err := uuid.Parse(accessToken)
	if err != nil {
		return nil, nil, "", errors.New("LINK SUDAH KADALUARSA ATAU TIDAK VALID")
	}

	booking, err := s.repo.GetByToken(ctx, tokenUUID)
	if err != nil || booking == nil {
		return nil, nil, "", errors.New("LINK SUDAH KADALUARSA ATAU TIDAK VALID")
	}

	cust, err := s.customerService.GetDetail(ctx, booking.CustomerID.String(), booking.TenantID.String())
	if err != nil || cust == nil {
		return nil, nil, "", errors.New("DATA PELANGGAN TIDAK DITEMUKAN")
	}

	tenantSlug, _ := s.repo.GetTenantSlug(ctx, booking.TenantID)
	sessionToken, err := customer.GenerateAuthToken(
		cust.ID.String(),
		booking.TenantID.String(),
		tenantSlug,
		time.Hour*72,
	)
	if err != nil {
		return nil, nil, "", fmt.Errorf("GAGAL MENUKAR AKSES: %w", err)
	}

	return booking, cust, sessionToken, nil
}

// AddAddonOrder menambahkan layanan tambahan (Add-on on-the-spot)
func (s *Service) AddAddonOrder(ctx context.Context, bookingID string, tenantID string, itemID string, actor ActorContext) error {
	bID, _ := uuid.Parse(bookingID)
	tID, _ := uuid.Parse(tenantID)
	iID, _ := uuid.Parse(itemID)

	booking, err := s.repo.FindByID(ctx, bID, tID)
	if err != nil || booking == nil {
		return errors.New("SESI TIDAK DITEMUKAN")
	}

	if booking.Status != "active" && booking.Status != "ongoing" {
		return errors.New("ADD-ON HANYA BISA DITAMBAHKAN PADA SESI YANG SEDANG BERJALAN")
	}
	if !booking.ControllerFeatures.EnableAddons {
		return errors.New("FITUR ADD-ON SEDANG DINONAKTIFKAN OLEH TENANT")
	}

	err = s.repo.AddAddonOrder(ctx, bID, iID, actor)
	if err == nil {
		s.customerService.InvalidateTenantCache(ctx, tID)
		if detail, detailErr := s.repo.FindByID(ctx, bID, tID); detailErr == nil {
			s.emitBookingRealtime(ctx, "order.addon.added", detail, map[string]any{
				"actor_type":    actor.Type,
				"actor_user_id": actorIDString(actor.UserID),
				"actor_name":    actor.Name,
				"actor_role":    actor.Role,
				"item_id":       itemID,
			})
			s.notifyInSessionActivity(tID, detail, actor,
				"addon_added", "Add-on ditambahkan",
				"Add-on baru ditambahkan ke sesimu. Cek detail di aplikasi.",
				"Add-on baru", "Customer menambahkan add-on ke sesi.")
		}
	}
	return err
}

func (s *Service) ensureCustomerLiveSessionAccessible(ctx context.Context, bookingID, tenantID, customerID string) (*BookingDetail, error) {
	detail, err := s.GetDetailForCustomer(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return nil, err
	}

	status := strings.ToLower(strings.TrimSpace(detail.Status))
	if status != "active" && status != "ongoing" {
		return nil, errors.New("LIVE CONTROLLER HANYA BISA DIAKSES SAAT SESI AKTIF")
	}

	return detail, nil
}

// GetActiveSessions untuk Live Monitoring Grid di Dashboard
func (s *Service) GetActiveSessions(ctx context.Context, tenantID string) ([]BookingDetail, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, errors.New("ID TENANT TIDAK VALID")
	}
	return s.repo.FindActiveSessions(ctx, tID)
}

// AddFnbOrder integrasi pesanan makanan dari sistem POS ke billing reservasi
func (s *Service) AddFnbOrder(ctx context.Context, bookingID string, tenantID string, req AddOrderReq, actor ActorContext) error {
	bID, _ := uuid.Parse(bookingID)
	tID, _ := uuid.Parse(tenantID)

	booking, err := s.repo.FindByID(ctx, bID, tID)
	if err != nil || booking == nil {
		return errors.New("DATA BOOKING TIDAK DITEMUKAN")
	}

	if booking.Status != "active" && booking.Status != "ongoing" {
		return errors.New("PESANAN HANYA BISA DITAMBAHKAN PADA SESI AKTIF")
	}
	if !booking.ControllerFeatures.EnableFnb {
		return errors.New("FITUR MENU SEDANG DINONAKTIFKAN OLEH TENANT")
	}

	err = s.repo.AddFnbOrder(ctx, bID, req.FnbItemID, req.Quantity, req.ChoiceIDs, actor)
	if err == nil {
		s.customerService.InvalidateTenantCache(ctx, tID)
		if detail, detailErr := s.repo.FindByID(ctx, bID, tID); detailErr == nil {
			s.emitBookingRealtime(ctx, "order.fnb.added", detail, map[string]any{
				"actor_type":    actor.Type,
				"actor_user_id": actorIDString(actor.UserID),
				"actor_name":    actor.Name,
				"actor_role":    actor.Role,
				"fnb_item_id":   req.FnbItemID,
				"quantity":      req.Quantity,
			})
			s.notifyInSessionActivity(tID, detail, actor,
				"fnb_added", "Pesanan menu ditambahkan",
				"Pesanan makanan/minuman ditambahkan ke sesimu. Cek detail di aplikasi.",
				"Pesanan menu baru", "Customer memesan menu di sesinya.")
		}
	}
	return err
}

// --- UTILITIES & SEARCH ---

// GetResourceSlotInterval mengembalikan granularitas jam-mulai resource (menit
// antar-slot kandidat). 0 = "Auto" (klien menurunkan dari durasi paket). Kembali
// 0 (Auto) bila tak diset / invalid - bukan 30, agar default aman = back-to-back.
func (s *Service) GetResourceSlotInterval(ctx context.Context, resourceID string) int {
	rID, err := uuid.Parse(resourceID)
	if err != nil || s == nil || s.resourceRepo == nil {
		return 0
	}
	r, err := s.resourceRepo.GetOneWithItems(ctx, rID)
	if err != nil || r == nil || r.SlotIntervalMinutes < 0 {
		return 0
	}
	return r.SlotIntervalMinutes
}

// autoFineStepMin = granularitas jam-mulai default ("Auto"): halus 15 menit
// supaya customer bisa mulai kapan pun slot kosong (mis. paket 75m bisa mulai
// 09:15) - lepas dari durasi paket.
const autoFineStepMin = 15

// effectiveSlotStep = granularitas jam-mulai EFEKTIF.
//   - interval <= 0  → "Auto": granularitas halus (15m) → jam-mulai fleksibel.
//   - interval  > 0  → override manual (mis. 30/60) untuk slot lebih sedikit.
//
// Selalu di-clamp min(step, durasi) agar tak pernah lebih kasar dari sesinya
// sendiri. Minimal 1. Harus konsisten dengan slot_engine.dart (mobile) &
// slot-engine.ts (web).
func effectiveSlotStep(intervalMin, durationMin int) int {
	window := durationMin
	if window <= 0 {
		window = 60
	}
	step := intervalMin
	if step <= 0 {
		step = autoFineStepMin // Auto = halus 15m (fleksibel)
	}
	if step > window {
		step = window
	}
	if step < 1 {
		step = 1
	}
	return step
}

// validateStartAlignment menolak jam-mulai yang tidak sejajar interval slot
// efektif (relatif jam buka). Ini jaring pengaman tingkat server agar interval
// jadi aturan nyata, bukan sekadar filter UI - klien lama/bug/panggilan API
// langsung tak bisa menembus. Dilewati untuk unit inter-hari & walk-in manual.
// effectiveWindow = jendela operasional efektif dlm menit [openMin, closeMin).
//   - is24h            → 00:00–24:00 (buka penuh).
//   - close <= open    → lewat tengah malam: close dinaikkan +24j (mis. 18:00–
//     02:00 = 18:00–26:00), BUKAN di-clamp ke 24:00.
//
// Harus konsisten dgn operatingWindow() di slot_engine.dart (mobile) & web.
func effectiveWindow(openTime, closeTime string, is24h bool) (int, int) {
	if is24h {
		return 0, 24 * 60
	}
	openMin := clockMinutes(openTime, 9*60)
	closeMin := clockMinutes(closeTime, 22*60)
	if closeMin <= openMin {
		closeMin += 24 * 60
	}
	return openMin, closeMin
}

// operatingWindowForDate mengambil jam operasional efektif tenant untuk satu
// tanggal lokal (menghormati jadwal per-hari + hari libur). Fallback ke default
// 09:00–22:00 bila repo/DB tak tersedia. isClosed=true → tenant tutup tanggal itu.
func (s *Service) operatingWindowForDate(ctx context.Context, tenantID uuid.UUID, localDate time.Time) (openTime, closeTime string, is24h, isClosed bool) {
	openTime, closeTime, is24h = "09:00", "22:00", false
	if s != nil && s.repo != nil {
		if o, c, h, closed, err := s.repo.GetOperatingWindowForDate(ctx, tenantID, localDate); err == nil {
			return o, c, h, closed
		}
	}
	return openTime, closeTime, is24h, false
}

func (s *Service) validateStartAlignment(ctx context.Context, tenantID uuid.UUID, intervalMin, unitMinutes int, localStart time.Time) error {
	openTime, closeTime, is24h, isClosed := s.operatingWindowForDate(ctx, tenantID, localStart)
	if isClosed {
		return errors.New("TENANT TUTUP PADA HARI INI")
	}
	openMin, closeMin := effectiveWindow(openTime, closeTime, is24h)
	step := effectiveSlotStep(intervalMin, unitMinutes)
	startMin := localStart.Hour()*60 + localStart.Minute()
	// Overnight: jam dini hari (< open) termasuk bagian setelah tengah malam.
	if startMin < openMin {
		startMin += 24 * 60
	}
	diff := startMin - openMin
	if diff < 0 || startMin >= closeMin || diff%step != 0 {
		return errors.New("WAKTU MULAI TIDAK SESUAI INTERVAL SLOT")
	}
	return nil
}

func (s *Service) GetAvailability(ctx context.Context, resourceID string, date time.Time) ([]map[string]string, error) {
	rID, err := uuid.Parse(resourceID)
	if err != nil {
		return nil, errors.New("ID UNIT TIDAK VALID")
	}

	location := locationForTimezone("Asia/Jakarta")
	if s != nil && s.resourceRepo != nil {
		if resDetail, resErr := s.resourceRepo.GetOneWithItems(ctx, rID); resErr == nil {
			location = locationForTimezone(s.resolveTenantTimezone(ctx, resDetail.TenantID))
		}
	}
	localDate := date.In(location)
	startOfDay := time.Date(localDate.Year(), localDate.Month(), localDate.Day(), 0, 0, 0, 0, location)
	endOfDay := startOfDay.Add(24 * time.Hour)

	bookings, err := s.repo.ListUpcoming(ctx, rID, startOfDay)
	if err != nil {
		return nil, err
	}

	busySlots := []map[string]string{}
	for _, b := range bookings {
		// Konversi UTC ke Local agar frontend tidak geser jamnya
		localStart := b.StartTime.In(location)
		localEnd := b.EndTime.In(location)
		if !localEnd.After(startOfDay) || !localStart.Before(endOfDay) {
			continue
		}
		if localStart.Before(startOfDay) {
			localStart = startOfDay
		}
		if localEnd.After(endOfDay) {
			localEnd = endOfDay
		}

		busySlots = append(busySlots, map[string]string{
			"id":         b.ID.String(),
			"start_time": localStart.Format("15:04"),
			"end_time":   localEnd.Format("15:04"),
		})
	}

	return busySlots, nil
}

// GetResourceOperatingWindow mengembalikan jam operasional efektif unit pada
// satu tanggal (menghormati jadwal per-hari + hari libur tenant). Dipakai
// endpoint availability publik agar klien menghitung slot per-tanggal.
func (s *Service) GetResourceOperatingWindow(ctx context.Context, resourceID string, date time.Time) (openTime, closeTime string, is24h, isClosed bool, err error) {
	rID, perr := uuid.Parse(resourceID)
	if perr != nil {
		return "", "", false, false, errors.New("ID UNIT TIDAK VALID")
	}
	location := locationForTimezone("Asia/Jakarta")
	var tenantID uuid.UUID
	if s != nil && s.resourceRepo != nil {
		if resDetail, resErr := s.resourceRepo.GetOneWithItems(ctx, rID); resErr == nil {
			tenantID = resDetail.TenantID
			location = locationForTimezone(s.resolveTenantTimezone(ctx, tenantID))
		}
	}
	localDate := date.In(location)
	o, c, h, closed := s.operatingWindowForDate(ctx, tenantID, localDate)
	return o, c, h, closed, nil
}

func (s *Service) validateBookingSchedule(ctx context.Context, tenantID uuid.UUID, localStart, localEnd time.Time, priceUnit string, isManualWalkIn bool) error {
	if !isManualWalkIn && localStart.Before(time.Now().In(localStart.Location()).Add(-1*time.Minute)) {
		return errors.New("WAKTU BOOKING SUDAH LEWAT")
	}

	if !localEnd.After(localStart) {
		return errors.New("JADWAL DI LUAR JAM OPERASIONAL")
	}

	openTime, closeTime, is24h, isClosed := s.operatingWindowForDate(ctx, tenantID, localStart)
	if isClosed {
		return errors.New("TENANT TUTUP PADA HARI INI")
	}
	// Buka 24 jam → tak ada batas jam (termasuk booking melintasi tengah malam).
	if is24h {
		return nil
	}

	openMinutes, closeMinutes := effectiveWindow(openTime, closeTime, false)
	startMinutes := localStart.Hour()*60 + localStart.Minute()
	// Overnight: start dini hari (< open) = bagian setelah tengah malam.
	if startMinutes < openMinutes {
		startMinutes += 24 * 60
	}
	// End relatif thd start → benar walau melintasi tengah malam.
	endMinutes := startMinutes + int(localEnd.Sub(localStart).Minutes())

	if isInterdayPriceUnit(priceUnit) {
		if startMinutes < openMinutes || startMinutes >= closeMinutes {
			return errors.New("WAKTU MULAI DI LUAR JAM OPERASIONAL")
		}
		return nil
	}

	if startMinutes < openMinutes || endMinutes > closeMinutes {
		return errors.New("JADWAL DI LUAR JAM OPERASIONAL")
	}
	return nil
}

func isInterdayPriceUnit(value string) bool {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "day", "week", "month", "year":
		return true
	default:
		return false
	}
}

func clockMinutes(value string, fallback int) int {
	parts := strings.Split(strings.TrimSpace(value), ":")
	if len(parts) < 2 {
		return fallback
	}
	var hour, minute int
	if _, err := fmt.Sscanf(parts[0]+":"+parts[1], "%d:%d", &hour, &minute); err != nil {
		return fallback
	}
	if hour < 0 {
		hour = 0
	}
	if hour > 23 {
		hour = 23
	}
	if minute < 0 {
		minute = 0
	}
	if minute > 59 {
		minute = 59
	}
	return hour*60 + minute
}

func (s *Service) GetStatusByToken(ctx context.Context, token string) (*BookingDetail, error) {
	tkn, err := uuid.Parse(token)
	if err != nil {
		return nil, errors.New("TOKEN AKSES TIDAK VALID")
	}
	return s.repo.GetByToken(ctx, tkn)
}

func (s *Service) GetDetailForCustomer(ctx context.Context, id, tenantID, customerID string) (*BookingDetail, error) {
	bID, err := uuid.Parse(id)
	if err != nil {
		return nil, errors.New("ID BOOKING TIDAK VALID")
	}

	if strings.TrimSpace(tenantID) == "" {
		cID, err := uuid.Parse(customerID)
		if err != nil {
			return nil, errors.New("ID CUSTOMER TIDAK VALID")
		}
		detail, err := s.repo.FindByIDForCustomerGlobal(ctx, bID, cID)
		if err == nil {
			s.annotateCustomerCancel(ctx, detail)
		}
		return detail, err
	}

	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, errors.New("ID TENANT TIDAK VALID")
	}
	cID, err := uuid.Parse(customerID)
	if err != nil {
		return nil, errors.New("ID CUSTOMER TIDAK VALID")
	}

	detail, err := s.repo.FindByIDForCustomer(ctx, bID, tID, cID)
	// Fallback: token sesi customer meng-embed tenant tertentu (mis. dari sesi
	// login sebelumnya untuk tenant lain), tapi booking ini milik customer yang
	// sama di tenant berbeda. Lookup ber-tenant bisa 404 keliru padahal booking
	// itu miliknya. Coba lookup global (cek customer saja) sebelum menyerah -
	// kepemilikan tetap dijaga lewat customer_id.
	if errors.Is(err, sql.ErrNoRows) {
		detail, err = s.repo.FindByIDForCustomerGlobal(ctx, bID, cID)
	}
	if err == nil {
		s.annotateCustomerCancel(ctx, detail)
	}
	return detail, err
}

// annotateCustomerCancel mengisi flag apakah customer boleh membatalkan booking
// ini (untuk gating tombol di UI), memakai kebijakan pembatalan tenant.
func (s *Service) annotateCustomerCancel(ctx context.Context, detail *BookingDetail) {
	if detail == nil {
		return
	}
	policy, err := s.repo.GetCancellationPolicy(ctx, detail.TenantID)
	if err != nil {
		return
	}
	detail.CancelRequireReason = policy.RequireReason
	detail.CanCustomerCancel = evaluateCustomerCancel(policy, detail.Status, detail.StartTime, detail.PaidAmount)
	// Info utk UI: tombol batal hilang karena batas waktu (bukan karena dimatikan).
	if !detail.CanCustomerCancel && policy.CutoffHours > 0 {
		relaxed := policy
		relaxed.CutoffHours = 0
		if evaluateCustomerCancel(relaxed, detail.Status, detail.StartTime, detail.PaidAmount) {
			detail.CancelCutoffPassed = true
			detail.CancelCutoffHours = policy.CutoffHours
			detail.TenantWhatsapp = s.repo.TenantWhatsapp(ctx, detail.TenantID)
		}
	}
	detail.CanCustomerReschedule = evaluateCustomerReschedule(policy, detail.Status, detail.StartTime)
}

// evaluateCustomerReschedule mencerminkan gerbang RescheduleForCustomer: butuh
// self-service tenant aktif (CustomerCancelEnabled), status pending/confirmed,
// dan belum lewat cutoff. Dipakai untuk menyembunyikan tombol "Ubah jadwal" saat
// tenant tak mengizinkannya (dulu tombol tetap muncul lalu gagal saat ditekan).
func evaluateCustomerReschedule(policy CancellationPolicy, status string, startTime time.Time) bool {
	if !policy.CustomerCancelEnabled {
		return false
	}
	current := strings.ToLower(strings.TrimSpace(status))
	if current != "pending" && current != "confirmed" {
		return false
	}
	if policy.CutoffHours > 0 {
		cutoff := startTime.Add(-time.Duration(policy.CutoffHours) * time.Hour)
		if time.Now().UTC().After(cutoff) {
			return false
		}
	}
	return true
}

// evaluateCustomerCancel menentukan apakah booking boleh dibatalkan customer
// sekarang. Gerbang: status termasuk allowed + belum lewat cutoff, DAN salah
// satu dari - tenant mengaktifkan pembatalan mandiri, ATAU belum ada uang masuk
// (paidAmount <= 0). Booking yang belum dibayar tak menimbulkan kewajiban/refund
// apa pun, jadi customer selalu boleh membatalkannya (tetap tunduk cutoff),
// terlepas dari toggle tenant yang defaultnya nonaktif.
func evaluateCustomerCancel(policy CancellationPolicy, status string, startTime time.Time, paidAmount float64) bool {
	freeCancel := paidAmount <= 0
	if !policy.CustomerCancelEnabled && !freeCancel {
		return false
	}
	current := strings.ToLower(strings.TrimSpace(status))
	allowed := false
	for _, a := range strings.Split(policy.AllowedStatuses, ",") {
		if strings.ToLower(strings.TrimSpace(a)) == current {
			allowed = true
			break
		}
	}
	if !allowed {
		return false
	}
	if policy.CutoffHours > 0 {
		cutoff := startTime.Add(-time.Duration(policy.CutoffHours) * time.Hour)
		if time.Now().UTC().After(cutoff) {
			return false
		}
	}
	return true
}

func (s *Service) GetCustomerResources(ctx context.Context, tenantID string) (any, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, errors.New("ID TENANT TIDAK VALID")
	}
	resources, category, bType, err := s.resourceRepo.ListByTenant(ctx, tID)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"business_category": category,
		"business_type":     bType,
		"resources":         resources,
	}, nil
}

func (s *Service) GetCustomerFnbMenu(ctx context.Context, tenantID string, search string) ([]fnb.Item, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, errors.New("ID TENANT TIDAK VALID")
	}
	if s.fnbService == nil {
		return nil, errors.New("layanan fnb tidak tersedia")
	}
	return s.fnbService.GetMenu(ctx, tID, search)
}

func (s *Service) GetCustomerFnbMenuByBooking(ctx context.Context, bookingID, tenantID, customerID, search string) ([]fnb.Item, error) {
	detail, err := s.GetDetailForCustomer(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return nil, err
	}
	if !detail.ControllerFeatures.EnableFnb {
		return []fnb.Item{}, nil
	}
	return s.GetCustomerFnbMenu(ctx, detail.TenantID.String(), search)
}

// BookingAvailability = payload availability untuk picker reschedule customer:
// slot sibuk (KECUALI booking ini sendiri, agar bisa geser menutupi slot lama),
// granularitas interval, dan jam operasional tenant untuk batas grid.
type BookingAvailability struct {
	Busy        []map[string]string `json:"busy_slots"`
	IntervalMin int                 `json:"slot_interval_minutes"`
	OpenTime    string              `json:"open_time"`
	CloseTime   string              `json:"close_time"`
	Is24h       bool                `json:"is_24h"`
	IsClosed    bool                `json:"is_closed"`
}

func (s *Service) GetCustomerAvailabilityByBooking(ctx context.Context, bookingID, tenantID, customerID string, date time.Time) (*BookingAvailability, error) {
	detail, err := s.ensureCustomerLiveSessionAccessible(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return nil, err
	}
	busy, err := s.GetAvailability(ctx, detail.ResourceID.String(), date)
	if err != nil {
		return nil, err
	}
	// Buang okupansi booking ini sendiri → customer boleh menggeser jadwal
	// melewati/menimpa slot lamanya sendiri.
	filtered := make([]map[string]string, 0, len(busy))
	for _, b := range busy {
		if b["id"] != bookingID {
			filtered = append(filtered, b)
		}
	}
	// Window per-tanggal: honor jadwal per-hari + hari libur untuk tanggal picker.
	localDate := date.In(locationForTimezone(s.resolveTenantTimezone(ctx, detail.TenantID)))
	openTime, closeTime, is24h, isClosed := s.operatingWindowForDate(ctx, detail.TenantID, localDate)
	return &BookingAvailability{
		Busy:        filtered,
		IntervalMin: s.GetResourceSlotInterval(ctx, detail.ResourceID.String()),
		OpenTime:    openTime,
		CloseTime:   closeTime,
		Is24h:       is24h,
		IsClosed:    isClosed,
	}, nil
}

func (s *Service) GetCustomerLiveSnapshot(ctx context.Context, bookingID, tenantID, customerID string, date time.Time) (map[string]any, error) {
	detail, err := s.ensureCustomerLiveSessionAccessible(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return nil, err
	}
	busySlots, err := s.GetAvailability(ctx, detail.ResourceID.String(), date)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"booking":    detail,
		"busy_slots": busySlots,
	}, nil
}

func (s *Service) CustomerExtendSession(ctx context.Context, bookingID, tenantID, customerID string, additionalDuration int) error {
	detail, err := s.ensureCustomerLiveSessionAccessible(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return err
	}
	return s.ExtendSession(ctx, bookingID, detail.TenantID.String(), additionalDuration, ActorContext{Type: "customer"})
}

func (s *Service) CustomerAddFnbOrder(ctx context.Context, bookingID, tenantID, customerID string, req AddOrderReq) error {
	detail, err := s.ensureCustomerLiveSessionAccessible(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return err
	}
	return s.AddFnbOrder(ctx, bookingID, detail.TenantID.String(), req, ActorContext{Type: "customer"})
}

func (s *Service) CustomerAddAddonOrder(ctx context.Context, bookingID, tenantID, customerID, itemID string) error {
	detail, err := s.ensureCustomerLiveSessionAccessible(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return err
	}
	return s.AddAddonOrder(ctx, bookingID, detail.TenantID.String(), itemID, ActorContext{Type: "customer"})
}

func (s *Service) ListByTenant(ctx context.Context, tenantID, status, from, to, by string, limit int) ([]BookingDetail, error) {
	tID, _ := uuid.Parse(tenantID)
	return s.repo.FindAllByTenant(ctx, tID, status, from, to, by, limit)
}

func (s *Service) GetAnalyticsSummary(ctx context.Context, tenantID string, days int) (*BookingAnalyticsSummary, error) {
	tID, _ := uuid.Parse(tenantID)
	if days <= 0 {
		days = 30
	}
	if days > 90 {
		days = 90
	}
	return s.repo.GetAnalyticsSummary(ctx, tID, days)
}

func (s *Service) GetAdvancedAnalytics(ctx context.Context, tenantID string, days int) (*BookingAnalyticsAdvanced, error) {
	tID, _ := uuid.Parse(tenantID)
	if days <= 0 {
		days = 30
	}
	if days > 90 {
		days = 90
	}
	return s.repo.GetAdvancedAnalytics(ctx, tID, days)
}

func (s *Service) GetDetailForAdmin(ctx context.Context, id, tenantID string) (*BookingDetail, error) {
	bID, _ := uuid.Parse(id)
	tID, _ := uuid.Parse(tenantID)
	d, err := s.repo.FindByID(ctx, bID, tID)
	if err != nil || d == nil {
		return d, err
	}
	d.AllowedActions = computeAllowedActions(d, time.Now(), fonnte.ServerReceiptAllowed(tenantID))
	if d.AccessToken != uuid.Nil {
		d.CustomerLink = bookingVerifyURL(d.TenantSlug, d.AccessToken.String())
	}
	return d, nil
}

func (s *Service) SyncSessionState(ctx context.Context, bookingID, tenantID string) (*BookingDetail, error) {
	bID, err := uuid.Parse(bookingID)
	if err != nil {
		return nil, errors.New("ID BOOKING TIDAK VALID")
	}

	var tID uuid.UUID
	if tenantID != "" {
		tID, err = uuid.Parse(tenantID)
		if err != nil {
			return nil, errors.New("ID TENANT TIDAK VALID")
		}
	} else {
		tID, err = s.repo.GetTenantIDByBookingID(ctx, bID)
		if err != nil {
			return nil, errors.New("SESI TIDAK DITEMUKAN")
		}
	}

	booking, err := s.repo.FindByID(ctx, bID, tID)
	if err != nil {
		return nil, err
	}

	_ = s.sendSessionReminders(ctx, booking)
	return booking, nil
}

func (s *Service) SendBookingConfirmation(ctx context.Context, booking *Booking, cust *customer.Customer, tenantSlug string) error {
	if cust == nil {
		return nil
	}

	timezone := s.resolveTenantTimezone(ctx, booking.TenantID)
	detailURL := bookingVerifyURL(tenantSlug, booking.AccessToken.String())
	pay := wamsg.Payment{GrandTotal: booking.GrandTotal, Deposit: booking.DepositAmount, Paid: 0}
	msg := wamsg.BookingCreated(cust.Name, booking.ID.String(), formatBookingWindow(booking.StartTime, booking.EndTime, timezone), pay, detailURL)
	if strings.ToLower(strings.TrimSpace(os.Getenv("GIN_MODE"))) != "release" {
		fmt.Printf("[WA BOOKING] event=booking_created tenant=%s booking=%s phone=%s message_len=%d url=%s\n", tenantSlug, booking.ID.String(), cust.Phone, len(msg), detailURL)
	}
	_, _ = fonnte.SendAutoForTenant(booking.TenantID.String(), cust.Phone, msg)
	return nil
}

func bookingVerifyURL(tenantSlug, accessToken string) string {
	return env.PlatformURL(fmt.Sprintf("/user/verify?code=%s", accessToken))
}

func (s *Service) resolveTenantTimezone(ctx context.Context, tenantID uuid.UUID) string {
	if s != nil && s.repo != nil && tenantID != uuid.Nil {
		if timezone, err := s.repo.GetTenantTimezone(ctx, tenantID); err == nil && strings.TrimSpace(timezone) != "" {
			return strings.TrimSpace(timezone)
		}
	}
	return "Asia/Jakarta"
}

func locationForTimezone(timezone string) *time.Location {
	timezone = strings.TrimSpace(timezone)
	if timezone == "" {
		timezone = "Asia/Jakarta"
	}
	loc, err := time.LoadLocation(timezone)
	if err != nil {
		loc, err = time.LoadLocation("Asia/Jakarta")
		if err != nil {
			return time.FixedZone("UTC+7", 7*60*60)
		}
	}
	return loc
}

func formatBookingTime(t time.Time, timezone string) string {
	return t.In(locationForTimezone(timezone)).Format("02 Jan 2006, 15:04 MST")
}

func formatBookingWindow(start, end time.Time, timezone string) string {
	loc := locationForTimezone(timezone)
	localStart := start.In(loc)
	localEnd := end.In(loc)
	if localStart.Format("2006-01-02") == localEnd.Format("2006-01-02") {
		return fmt.Sprintf("%s - %s", localStart.Format("02 Jan 2006, 15:04 MST"), localEnd.Format("15:04 MST"))
	}
	return fmt.Sprintf("%s - %s", localStart.Format("02 Jan 2006, 15:04 MST"), localEnd.Format("02 Jan 2006, 15:04 MST"))
}

func (s *Service) sendSessionStarted(ctx context.Context, booking *BookingDetail) error {
	if booking == nil {
		return nil
	}
	phone := booking.CustomerPhone
	if phone == "" {
		return nil
	}
	tenantSlug, _ := s.repo.GetTenantSlug(ctx, booking.TenantID)
	timezone := s.resolveTenantTimezone(ctx, booking.TenantID)
	url := bookingVerifyURL(tenantSlug, booking.AccessToken.String())
	msg := fmt.Sprintf(
		"Sesi Dimulai\n\n"+
			"Halo *%s*, sesi booking kamu sudah aktif.\n\n"+
			"Lokasi      : *%s* (%s)\n"+
			"Unit        : *%s*\n"+
			"Jadwal      : %s\n\n"+
			"Kontrol sesi, pesan menu, dan perpanjang waktu langsung di sini:\n%s",
		booking.CustomerName,
		booking.TenantName,
		booking.TenantSlug,
		booking.ResourceName,
		formatBookingWindow(booking.StartTime, booking.EndTime, timezone),
		url,
	)
	_, _ = fonnte.SendAutoForTenant(booking.TenantID.String(), phone, msg)
	return nil
}

func (s *Service) sendSessionReminders(ctx context.Context, booking *BookingDetail) error {
	if booking == nil {
		return nil
	}
	phone := booking.CustomerPhone
	if phone == "" {
		return nil
	}
	now := time.Now().UTC()
	due := booking.StartTime.Sub(now)
	tenantSlug, _ := s.repo.GetTenantSlug(ctx, booking.TenantID)
	timezone := s.resolveTenantTimezone(ctx, booking.TenantID)
	url := bookingVerifyURL(tenantSlug, booking.AccessToken.String())

	if due <= 20*time.Minute && due > 19*time.Minute && booking.Reminder20MSentAt == nil {
		msg := waSessionReminderMessage(booking.CustomerName, booking.TenantName, booking.ResourceName, 20, booking.StartTime, url, timezone)
		_, _ = fonnte.SendAutoForTenant(booking.TenantID.String(), phone, msg)
		_ = s.repo.MarkReminderSent(ctx, booking.ID, booking.TenantID, "reminder_20m_sent_at")
	}

	if due <= 5*time.Minute && due > 4*time.Minute && booking.Reminder5MSentAt == nil {
		msg := waSessionReminderMessage(booking.CustomerName, booking.TenantName, booking.ResourceName, 5, booking.StartTime, url, timezone)
		_, _ = fonnte.SendAutoForTenant(booking.TenantID.String(), phone, msg)
		_ = s.repo.MarkReminderSent(ctx, booking.ID, booking.TenantID, "reminder_5m_sent_at")
	}
	return nil
}

func waSessionReminderMessage(name, tenantName, resourceName string, minutes int, startTime time.Time, detailURL, timezone string) string {
	return fmt.Sprintf(
		"Reminder: %d Menit Lagi\n\n"+
			"Halo *%s*, sesi kamu di *%s* mulai %d menit lagi.\n\n"+
			"Unit        : *%s*\n"+
			"Mulai       : %s\n\n"+
			"Buka detail booking:\n%s",
		minutes,
		name,
		tenantName,
		minutes,
		resourceName,
		formatBookingTime(startTime, timezone),
		detailURL,
	)
}

// reopenPaymentStatus menurunkan status pembayaran dari lunas ke 'partial_paid'
// ketika total booking bertambah (mis. perpanjang durasi) sehingga muncul sisa
// tagihan. Hanya menurunkan; tidak pernah menaikkan status tanpa pembayaran.
func reopenPaymentStatus(current string, balanceDue float64) string {
	if balanceDue > 0 {
		switch strings.ToLower(strings.TrimSpace(current)) {
		case "settled", "paid":
			return "partial_paid"
		}
	}
	return current
}

func calculateDepositAmount(grandTotal float64, enabled bool, percentage float64) float64 {
	if !enabled || grandTotal <= 0 {
		return 0
	}
	if percentage <= 0 {
		return 0
	}
	dp := math.Round(grandTotal * (percentage / 100))
	if dp < 10000 {
		dp = 10000
	}
	if dp > grandTotal {
		dp = grandTotal
	}
	return dp
}

func resolveBookingLifecycle(grandTotal float64, paymentMode string, dpPercentage float64) (status string, depositAmount float64, paidAmount float64, balanceDue float64, paymentStatus string, paymentMethod string) {
	// Booking gratis sepenuhnya (mis. BOGO beli 1 gratis 1, atau tertutup penuh
	// promo/poin/hadiah): tak ada yang ditagih. Langsung confirmed & lunas TANPA
	// hold - kalau dibiarkan 'pending' + hold, scheduler akan meng-auto-cancel-nya
	// karena "belum dibayar", padahal memang nol. Berlaku lintas mode bayar.
	if grandTotal <= 0 {
		return "confirmed", 0, 0, 0, "paid", ""
	}

	// Semua booking melewati lifecycle normal (pending/confirmed → aktivasi
	// manual). Tidak ada jalur "walk-in" yang melompati state penting; customer
	// yang datang langsung tetap dibuat sebagai booking biasa lalu diaktifkan.
	switch paymentMode {
	case tenant.PaymentModeNone:
		// Tanpa DP: booking langsung terkonfirmasi, tidak ada tagihan di muka,
		// sisa dibayar di tempat.
		return "confirmed", 0, 0, grandTotal, "unpaid", ""
	case tenant.PaymentModeFull:
		// Bayar lunas di awal: tagih penuh sebagai "deposit", sisa 0.
		return "pending", grandTotal, 0, 0, "pending", ""
	default:
		// Partial (DP sebagian).
		depositAmount = calculateDepositAmount(grandTotal, true, dpPercentage)
		balanceDue = grandTotal
		if depositAmount > 0 {
			balanceDue = grandTotal - depositAmount
			if balanceDue < 0 {
				balanceDue = 0
			}
		}
		return "pending", depositAmount, 0, balanceDue, "pending", ""
	}
}

func validateBookingTransition(currentStatus, nextStatus, paymentStatus string, depositAmount float64, depositOverrideActive bool) error {
	currentStatus = strings.ToLower(strings.TrimSpace(currentStatus))
	nextStatus = strings.ToLower(strings.TrimSpace(nextStatus))
	paymentStatus = strings.ToLower(strings.TrimSpace(paymentStatus))
	if nextStatus == "ongoing" {
		nextStatus = "active"
	}
	if currentStatus == nextStatus {
		return nil
	}
	if currentStatus == "completed" || currentStatus == "cancelled" {
		return errors.New("BOOKING SUDAH FINAL DAN TIDAK BISA DIUBAH")
	}
	if nextStatus == "cancelled" {
		if currentStatus != "pending" && currentStatus != "confirmed" {
			return errors.New("BOOKING YANG SUDAH DIMULAI HARUS DIAKHIRI, BUKAN DIBATALKAN")
		}
		return nil
	}
	if nextStatus == "confirmed" {
		if currentStatus != "pending" {
			return errors.New("HANYA BOOKING PENDING YANG BISA DIKONFIRMASI")
		}
		// Boleh walau DP belum masuk: "Kunci slot (DP menyusul)" - slot aman dari
		// auto-batal, tapi sesi tetap tak bisa dimulai sebelum DP / override.
		return nil
	}
	if nextStatus == "active" {
		if currentStatus != "pending" && currentStatus != "confirmed" {
			return errors.New("HANYA BOOKING PENDING/CONFIRMED YANG BISA DIMULAI")
		}
		if depositAmount > 0 && !depositOverrideActive && paymentStatus != "partial_paid" && paymentStatus != "paid" && paymentStatus != "settled" {
			return errors.New("DP HARUS TERCATAT SEBELUM SESI DIMULAI")
		}
		return nil
	}
	if nextStatus == "completed" {
		if currentStatus != "active" {
			return errors.New("HANYA SESI AKTIF YANG BISA DISELESAIKAN")
		}
		return nil
	}
	if nextStatus == "no_show" {
		if currentStatus != "confirmed" {
			return errors.New("HANYA BOOKING TERKONFIRMASI YANG BELUM DIMULAI YANG BISA DITANDAI TIDAK HADIR")
		}
		return nil
	}
	return errors.New("STATUS BOOKING TIDAK VALID")
}

// MarkRefunded menandai dana booking "perlu refund" sudah dikembalikan admin
// (refund dilakukan manual di luar sistem) → hilang dari "perlu aksi".
func (s *Service) MarkRefunded(ctx context.Context, id, tenantID, note, method string, actor ActorContext) error {
	bID, err := uuid.Parse(id)
	if err != nil {
		return errors.New("ID BOOKING TIDAK VALID")
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return errors.New("ID TENANT TIDAK VALID")
	}
	// Cara pengembalian: tunai (dari laci shift) | transfer (rekening tenant).
	// Kosong = transfer (klien lama) → tak menyentuh laci.
	method = strings.ToLower(strings.TrimSpace(method))
	if method == "" {
		method = "transfer"
	}
	if method != "cash" && method != "transfer" {
		return errors.New("CARA PENGEMBALIAN TIDAK VALID (TUNAI/TRANSFER)")
	}
	note = strings.TrimSpace(note)
	tx, err := s.repo.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var paid float64
	if err := tx.GetContext(ctx, &paid, `SELECT COALESCE(paid_amount, 0) FROM bookings
		WHERE id = $1 AND tenant_id = $2 AND needs_refund = TRUE FOR UPDATE`, bID, tID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return errors.New("BOOKING INI TIDAK MEMERLUKAN REFUND")
		}
		return err
	}
	// Dana sudah kembali ke pelanggan → bukan uang bisnis lagi: paid_amount 0 &
	// status bayar 'refunded' (laporan tak menghitungnya sebagai pendapatan).
	if _, err := tx.ExecContext(ctx, `UPDATE bookings SET needs_refund = FALSE,
			paid_amount = 0, balance_due = 0, payment_status = 'refunded', updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2`, bID, tID); err != nil {
		return err
	}
	reason := "Refund booking"
	if note != "" {
		reason += " · " + note
	}
	if method == "cash" {
		if err := cashdrawer.RecordRefundTx(ctx, tx, tID, actor.UserID, int64(math.Round(paid)), &bID, reason); err != nil {
			return err
		}
	}
	// Dibayar QRIS otomatis: jejak di ledger (saldo tetap milik tenant & dicairkan).
	if err := bpay.RecordTenantRefundTx(ctx, tx, tID, bID, bpay.LedgerSourceBooking, paid, method, note, "booking_id"); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	how := map[string]string{"cash": "tunai", "transfer": "transfer"}[method]
	desc := fmt.Sprintf("Rp%s dikembalikan (%s)", formatReceiptIDR(paid), how)
	if note != "" {
		desc += " · " + note
	}
	_ = s.repo.LogBookingEvent(ctx, BookingEventInput{
		BookingID:   bID,
		TenantID:    tID,
		ActorUserID: actor.UserID,
		ActorType:   actor.Type,
		ActorName:   actor.Name,
		ActorRole:   actor.Role,
		EventType:   "booking_refunded",
		Title:       "Dana dikembalikan ke pelanggan",
		Description: desc,
	})
	s.auditBooking(ctx, tID, bID, actor, "booking_refunded")
	if d, derr := s.repo.FindByID(ctx, bID, tID); derr == nil {
		s.repo.InvalidateBookingCache(ctx, d.Booking)
		s.emitBookingRealtime(ctx, "booking.updated", d, map[string]any{"actor_type": actor.Type})
	}
	return nil
}

// ApplyCancelRefundChoice: pilihan admin saat membatalkan booking yang sudah
// dibayar menimpa kebijakan default tenant - refund=true → masuk "Perlu
// refund"; false → uang hangus (pendapatan). No-op bila belum ada pembayaran.
func (s *Service) ApplyCancelRefundChoice(ctx context.Context, id, tenantID string, refund bool) {
	bID, err := uuid.Parse(id)
	if err != nil {
		return
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return
	}
	reason := "Booking dibatalkan admin, dana dikembalikan ke pelanggan."
	_, _ = s.repo.db.ExecContext(ctx, `UPDATE bookings
		SET needs_refund = $3,
			needs_refund_reason = CASE WHEN $3 THEN $4 ELSE NULL END,
			updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2 AND status = 'cancelled' AND COALESCE(paid_amount, 0) > 0`,
		bID, tID, refund, reason)
	if d, derr := s.repo.FindByID(ctx, bID, tID); derr == nil {
		s.repo.InvalidateBookingCache(ctx, d.Booking)
	}
}

// ensureItemsEditable: rincian boleh diubah selama sesi BERJALAN atau SELESAI,
// belum lunas & tak menunggu verifikasi bayar. Booking lunas terkunci.
func (s *Service) ensureItemsEditable(ctx context.Context, bID, tID uuid.UUID) (*BookingDetail, error) {
	detail, err := s.repo.FindByID(ctx, bID, tID)
	if err != nil || detail == nil {
		return nil, errors.New("BOOKING TIDAK DITEMUKAN")
	}
	if !computeAllowedActions(detail, time.Now(), false).EditItems {
		return nil, errors.New("RINCIAN TERKUNCI, BOOKING SUDAH LUNAS, MENUNGGU VERIFIKASI, ATAU BELUM DIMULAI")
	}
	return detail, nil
}

func parseBookingTenant(bookingID, tenantID string) (uuid.UUID, uuid.UUID, error) {
	bID, err := uuid.Parse(bookingID)
	if err != nil {
		return uuid.Nil, uuid.Nil, errors.New("ID BOOKING TIDAK VALID")
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return uuid.Nil, uuid.Nil, errors.New("ID TENANT TIDAK VALID")
	}
	return bID, tID, nil
}

// AddBookingItemReq: kind = package | addon | fnb (item_id, qty) | custom (label, amount).
type AddBookingItemReq struct {
	Kind   string  `json:"kind"`
	ItemID string  `json:"item_id"`
	Qty    int     `json:"qty"`
	Label  string  `json:"label"`
	Amount float64 `json:"amount"`
	// Pilihan opsi menu (kind=fnb).
	ChoiceIDs []string `json:"choice_ids"`
}

// AddBookingItem menambah item ke rincian.
//   - sesi berjalan: paket = perpanjang (jam selesai mundur), add-on/menu = alur lama.
//   - sesi selesai: hanya menambah tagihan (jadwal tak berubah), ditandai post_session.
func (s *Service) AddBookingItem(ctx context.Context, bookingID, tenantID string, req AddBookingItemReq, actor ActorContext) error {
	bID, tID, err := parseBookingTenant(bookingID, tenantID)
	if err != nil {
		return err
	}
	detail, err := s.ensureItemsEditable(ctx, bID, tID)
	if err != nil {
		return err
	}
	kind := strings.ToLower(strings.TrimSpace(req.Kind))
	active := isActiveStatus(detail.Status)
	qty := req.Qty
	if qty < 1 {
		qty = 1
	}

	switch kind {
	case "package":
		if active {
			return s.ExtendSessionWithItem(ctx, bookingID, tenantID, qty, req.ItemID, actor)
		}
	case "addon":
		if active {
			return s.AddAddonOrder(ctx, bookingID, tenantID, req.ItemID, actor)
		}
	case "fnb":
		fID, err := uuid.Parse(strings.TrimSpace(req.ItemID))
		if err != nil {
			return errors.New("MENU WAJIB DIPILIH")
		}
		if active {
			return s.AddFnbOrder(ctx, bookingID, tenantID, AddOrderReq{FnbItemID: fID, Quantity: qty, ChoiceIDs: req.ChoiceIDs}, actor)
		}
		if !detail.ControllerFeatures.EnableFnb {
			return errors.New("FITUR MENU SEDANG DINONAKTIFKAN OLEH TENANT")
		}
		if err := s.repo.AddFnbOrder(ctx, bID, fID, qty, req.ChoiceIDs, actor); err != nil {
			return err
		}
		s.afterItemsChange(ctx, bID, tID, "charge.item.added", actor)
		return nil
	case "custom":
	default:
		return errors.New("JENIS TAMBAHAN TIDAK VALID")
	}

	ch := PostSessionCharge{Kind: kind, PostSession: !active}
	switch kind {
	case "package", "addon":
		iid, err := uuid.Parse(strings.TrimSpace(req.ItemID))
		if err != nil {
			return errors.New("ITEM WAJIB DIPILIH")
		}
		ch.ItemID = &iid
		if kind == "package" {
			// Tambah durasi setelah sesi = sambungan [jam selesai, +durasi paket]:
			// wajib lolos aturan jam & hari paket itu (sesi malam tak bisa
			// ditambah paket pagi), sama seperti perpanjang saat sesi berjalan.
			it, ierr := s.repo.GetExtendItem(ctx, detail.ResourceID, iid)
			if ierr != nil || it == nil {
				return errors.New("PAKET TIDAK DITEMUKAN UNTUK RESOURCE INI")
			}
			loc := s.resolveTenantLocation(ctx, tID)
			ls, le := bookingWindowInLocation(detail.EndTime, detail.EndTime.Add(time.Duration(it.UnitDuration)*time.Minute), loc)
			if err := validatePackageTimeWindow(it.Metadata, ls, le); err != nil {
				return err
			}
			if err := validatePackageDayWindow(it.Metadata, ls); err != nil {
				return err
			}
		}
	case "custom":
		ch.Label = strings.TrimSpace(req.Label)
		if r := []rune(ch.Label); len(r) > 60 {
			ch.Label = string(r[:60])
		}
		if ch.Label == "" {
			return errors.New("NAMA BIAYA WAJIB DIISI")
		}
		if req.Amount < 1 || req.Amount > 100_000_000 {
			return errors.New("NOMINAL TIDAK VALID")
		}
		ch.Amount = math.Round(req.Amount)
	}
	if err := s.repo.AddPostSessionCharge(ctx, bID, ch, actor); err != nil {
		return err
	}
	s.afterItemsChange(ctx, bID, tID, "charge.item.added", actor)
	return nil
}

// ReduceBookingItem mengurangi 1 unit item rincian (kind = option | order).
func (s *Service) ReduceBookingItem(ctx context.Context, bookingID, tenantID, kind, itemID string, actor ActorContext) error {
	bID, tID, err := parseBookingTenant(bookingID, tenantID)
	if err != nil {
		return err
	}
	iID, err := uuid.Parse(itemID)
	if err != nil {
		return errors.New("ITEM TIDAK DITEMUKAN")
	}
	detail, err := s.ensureItemsEditable(ctx, bID, tID)
	if err != nil {
		return err
	}
	switch kind {
	case "option":
		err = s.repo.ReduceBookingOption(ctx, bID, iID, isActiveStatus(detail.Status), actor)
	case "order":
		err = s.repo.ReduceBookingOrderItem(ctx, bID, iID, actor)
	default:
		return errors.New("JENIS ITEM TIDAK VALID")
	}
	if err != nil {
		return err
	}
	s.afterItemsChange(ctx, bID, tID, "charge.item.removed", actor)
	return nil
}

func isActiveStatus(status string) bool {
	st := strings.ToLower(strings.TrimSpace(status))
	return st == "active" || st == "ongoing"
}

func (s *Service) afterItemsChange(ctx context.Context, bID, tID uuid.UUID, event string, actor ActorContext) {
	s.customerService.InvalidateTenantCache(ctx, tID)
	if detail, err := s.repo.FindByID(ctx, bID, tID); err == nil {
		s.emitBookingRealtime(ctx, event, detail, map[string]any{
			"actor_type":    actor.Type,
			"actor_user_id": actorIDString(actor.UserID),
			"actor_name":    actor.Name,
			"actor_role":    actor.Role,
		})
	}
}

// SwapBookingPackage mengganti paket AWAL booking dgn paket lain milik resource
// yang sama. Aturan jam & hari paket baru dicek terhadap jendela booking yang
// sebenarnya [mulai, mulai + unit×durasi]. Sesi berjalan → jam selesai
// dihitung ulang (+ cek bentrok); sesi selesai → hanya harga.
func (s *Service) SwapBookingPackage(ctx context.Context, bookingID, tenantID, optionID, newItemID string, actor ActorContext) error {
	bID, tID, err := parseBookingTenant(bookingID, tenantID)
	if err != nil {
		return err
	}
	oID, err := uuid.Parse(optionID)
	if err != nil {
		return errors.New("PAKET TIDAK DITEMUKAN DI BOOKING INI")
	}
	nID, err := uuid.Parse(strings.TrimSpace(newItemID))
	if err != nil {
		return errors.New("PAKET BARU WAJIB DIPILIH")
	}
	detail, err := s.ensureItemsEditable(ctx, bID, tID)
	if err != nil {
		return err
	}
	info, err := s.repo.GetSwapOptionInfo(ctx, bID, oID)
	if err != nil {
		return err
	}
	isMain := info.ItemType == "main_option" || info.ItemType == "console_option" || info.ItemType == "main"
	if !isMain || info.Base <= 0 || info.PostSession {
		return errors.New("HANYA PAKET AWAL YANG BISA DIGANTI")
	}
	if info.ResourceItemID != nil && *info.ResourceItemID == nID {
		return errors.New("PAKET BARU SAMA DENGAN PAKET SEKARANG")
	}
	newItem, err := s.repo.GetExtendItem(ctx, detail.ResourceID, nID)
	if err != nil || newItem == nil {
		return errors.New("PAKET TIDAK DITEMUKAN UNTUK RESOURCE INI")
	}

	baseEnd := detail.StartTime.Add(time.Duration(info.Qty*newItem.UnitDuration) * time.Minute)
	loc := s.resolveTenantLocation(ctx, tID)
	ls, le := bookingWindowInLocation(detail.StartTime, baseEnd, loc)
	if err := validatePackageTimeWindow(newItem.Metadata, ls, le); err != nil {
		return err
	}
	if err := validatePackageDayWindow(newItem.Metadata, ls); err != nil {
		return err
	}

	var newEnd *time.Time
	if isActiveStatus(detail.Status) {
		end := baseEnd.Add(time.Duration(info.OtherMinutes) * time.Minute)
		newEnd = &end
	}
	if err := s.repo.SwapBookingPackage(ctx, bID, detail.ResourceID, oID, info.Name, newItem, info.Qty, detail.StartTime, newEnd, actor); err != nil {
		return err
	}
	s.afterItemsChange(ctx, bID, tID, "charge.package.swapped", actor)
	return nil
}

// UpdateFormAnswers mengganti jawaban pertanyaan booking (admin). Wajib tak
// ditegakkan; pertanyaan diambil dari pengaturan tenant saat ini & disaring
// per resource. Snapshot label ikut diperbarui.
func (s *Service) UpdateFormAnswers(ctx context.Context, bookingID, tenantID string, inputs []bookingform.AnswerInput, actor ActorContext) ([]bookingform.Answer, error) {
	bID, tID, err := parseBookingTenant(bookingID, tenantID)
	if err != nil {
		return nil, err
	}
	detail, err := s.repo.FindByID(ctx, bID, tID)
	if err != nil || detail == nil {
		return nil, errors.New("BOOKING TIDAK DITEMUKAN")
	}
	var raw []byte
	_ = s.repo.db.GetContext(ctx, &raw, `SELECT COALESCE(booking_questions, '[]'::jsonb) FROM tenants WHERE id = $1`, tID)
	qs := bookingform.ForResource(bookingform.Parse(raw), detail.ResourceID.String())
	answers, err := bookingform.Resolve(qs, inputs, false)
	if err != nil {
		return nil, err
	}
	if err := s.repo.UpdateFormAnswers(ctx, bID, tID, answers, actor); err != nil {
		return nil, err
	}
	if fresh, ferr := s.repo.FindByID(ctx, bID, tID); ferr == nil {
		s.emitBookingRealtime(ctx, "booking.form_answers.updated", fresh, map[string]any{
			"actor_type": actor.Type, "actor_user_id": actorIDString(actor.UserID), "actor_name": actor.Name, "actor_role": actor.Role,
		})
	}
	return answers, nil
}

// SetLoyaltyReward memasang (attach=true) / melepas hadiah stempel pada booking
// yang sudah ada, lalu memancarkan realtime agar layar lain ikut segar.
func (s *Service) SetLoyaltyReward(ctx context.Context, tenantID, bookingID string, attach bool, actor ActorContext) error {
	bID, err := uuid.Parse(bookingID)
	if err != nil {
		return errors.New("BOOKING TIDAK VALID")
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return errors.New("TENANT TIDAK VALID")
	}
	if attach {
		err = s.repo.AttachLoyaltyReward(ctx, tID, bID, actor)
	} else {
		err = s.repo.DetachLoyaltyReward(ctx, tID, bID, actor)
	}
	if err != nil {
		return err
	}
	s.customerService.InvalidateTenantCache(ctx, tID)
	if detail, derr := s.repo.FindByID(ctx, bID, tID); derr == nil {
		ev := "booking.reward_detached"
		if attach {
			ev = "booking.reward_attached"
		}
		s.emitBookingRealtime(ctx, ev, detail, map[string]any{"actor_type": actor.Type, "actor_name": actor.Name})
	}
	return nil
}

// SetLoyaltyRewardForCustomer = customer memasang/melepas hadiah stempel di
// booking miliknya sendiri (dari detail transaksi). Validasi kepemilikan via
// GetDetailForCustomer; aturan pasang/lepas sama dengan sisi admin.
func (s *Service) SetLoyaltyRewardForCustomer(ctx context.Context, bookingID, tenantID, customerID string, attach bool) (*BookingDetail, error) {
	detail, err := s.GetDetailForCustomer(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return nil, err
	}
	actor := ActorContext{Type: "customer", Name: strings.TrimSpace(detail.CustomerName)}
	if err := s.SetLoyaltyReward(ctx, detail.TenantID.String(), bookingID, attach, actor); err != nil {
		return nil, err
	}
	return s.GetDetailForCustomer(ctx, bookingID, detail.TenantID.String(), customerID)
}

// cleanCustomerNote: rapikan pesan customer (trim, maks 500 karakter); kosong → nil.
func cleanCustomerNote(note string) *string {
	n := strings.TrimSpace(note)
	if n == "" {
		return nil
	}
	n = truncateRunes(n, 500)
	return &n
}

func truncateRunes(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max]) + "…"
}

// UpdateCustomerNoteForCustomer: customer mengubah/menghapus pesan untuk bisnis.
// Hanya selama booking masih berjalan (belum selesai/batal).
func (s *Service) UpdateCustomerNoteForCustomer(ctx context.Context, bookingID, tenantID, customerID, note string) (string, error) {
	detail, err := s.GetDetailForCustomer(ctx, bookingID, tenantID, customerID)
	if err != nil {
		return "", errors.New("BOOKING TIDAK DITEMUKAN")
	}
	switch strings.ToLower(strings.TrimSpace(detail.Status)) {
	case "completed", "cancelled", "no_show":
		return "", errors.New("pesan tidak bisa diubah, booking sudah selesai atau dibatalkan")
	}
	clean := cleanCustomerNote(note)
	name := strings.TrimSpace(detail.CustomerName)
	if name == "" {
		name = "Pelanggan"
	}
	if err := s.repo.UpdateCustomerNote(ctx, detail.ID, detail.TenantID, clean, name); err != nil {
		return "", err
	}
	if s.staffNotifier != nil {
		body := name + " memperbarui pesan booking"
		if clean != nil {
			body += ": " + truncateRunes(*clean, 60)
		}
		data := map[string]string{"type": "booking.customer_note_updated", "booking_id": detail.ID.String()}
		go s.staffNotifier.NotifyTenantStaff(context.Background(), detail.TenantID.String(), "", "Pesan pelanggan", body, data)
	}
	if clean == nil {
		return "", nil
	}
	return *clean, nil
}

package sales

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/helwiza/backend/internal/platform/bpay"
	"math"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/billing"
	"github.com/helwiza/backend/internal/customer"
	"github.com/helwiza/backend/internal/fnboption"
	"github.com/helwiza/backend/internal/platform/env"
	"github.com/helwiza/backend/internal/platform/midtrans"
	platformrealtime "github.com/helwiza/backend/internal/platform/realtime"
	"github.com/helwiza/backend/internal/pricing"
	"github.com/helwiza/backend/internal/promo"
	"github.com/helwiza/backend/internal/resource"
	"github.com/helwiza/backend/internal/tables"
	"github.com/jmoiron/sqlx"
)

type Service struct {
	repo           *Repository
	resourceRepo   *resource.Repository
	billingRepo    *billing.Repository
	customerSvc    *customer.Service
	db             *sqlx.DB
	http           *http.Client
	realtime       realtimeBroadcaster
	notifier       StaffNotifier
	custNotifier   CustomerNotifier
	loyaltyFlusher LoyaltyFlusher
	tables         TableValidator
	promoSvc       *promo.Service // apply/lepas promo di kasir (opsional; nil = fitur off)
}

// SetPromoService menyuntik service promo untuk apply promo di kasir POS.
func (s *Service) SetPromoService(p *promo.Service) { s.promoSvc = p }

// ApplyPromo menerapkan kode promo pada order kasir yang belum lunas. Diskon
// dihitung dari subtotal efektif (setelah aturan harga fleksibel), disimpan di
// order, dan total dihitung ulang. Redemption tercatat per sales_order.
func (s *Service) ApplyPromo(ctx context.Context, tenantID, orderID uuid.UUID, code string) (*Order, error) {
	if s.promoSvc == nil {
		return nil, errors.New("fitur promo tidak aktif")
	}
	code = strings.TrimSpace(code)
	if code == "" {
		return nil, errors.New("kode promo wajib diisi")
	}
	octx, err := s.repo.LoadPromoOrderContext(ctx, tenantID, orderID)
	if err != nil {
		return nil, err
	}
	// Hanya order yang masih bisa dibayar (belum lunas/selesai/batal).
	if octx.PaymentStatus == "settled" || octx.Status == "completed" ||
		octx.Status == "paid" || octx.Status == "cancelled" {
		return nil, errors.New("order sudah lunas/selesai, promo tak bisa diterapkan")
	}
	// Reward XOR promo (D9): tak boleh pasang promo bila reward sudah dipakai.
	if octx.MembershipID != nil && *octx.MembershipID != uuid.Nil {
		return nil, errors.New("order sudah pakai reward, lepas reward dulu untuk memakai promo")
	}
	// Poin XOR promo: lepas tukar poin dulu bila aktif.
	if octx.LoyaltyPointsUsed > 0 {
		return nil, errors.New("order sudah pakai tukar poin, lepas poin dulu untuk memakai promo")
	}
	res, err := s.promoSvc.Apply(ctx, promo.ApplyInput{
		TenantID:   tenantID,
		StartTime:  time.Now(),
		Subtotal:   octx.EffectiveSubtotal,
		CustomerID: octx.CustomerID,
		Code:       code,
	})
	if err != nil {
		return nil, err // termasuk *promo.InvalidPromoError (pesan ramah)
	}
	snapshot, err := promo.SnapshotJSON(res.Snapshot)
	if err != nil {
		return nil, err
	}
	if err := s.repo.ApplyOrderPromoTx(ctx, tenantID, orderID, res.Promo.ID, res.Promo.Code,
		res.DiscountAmount, res.OriginalAmount, res.FinalAmount, snapshot, octx.CustomerID); err != nil {
		return nil, err
	}
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return nil, err
	}
	s.fillPromoName(ctx, tenantID, order)
	return order, nil
}

// RemovePromo melepas promo dari order kasir.
func (s *Service) RemovePromo(ctx context.Context, tenantID, orderID uuid.UUID) (*Order, error) {
	octx, err := s.repo.LoadPromoOrderContext(ctx, tenantID, orderID)
	if err != nil {
		return nil, err
	}
	// Melepas promo menaikkan total → bon lunas jadi berpiutang. Tolak spt ApplyPromo.
	if octx.PaymentStatus == "settled" || octx.Status == "completed" ||
		octx.Status == "paid" || octx.Status == "cancelled" {
		return nil, errors.New("order sudah lunas/selesai, promo tak bisa dilepas")
	}
	if err := s.repo.RemoveOrderPromo(ctx, tenantID, orderID); err != nil {
		return nil, err
	}
	return s.repo.GetByID(ctx, tenantID, orderID)
}

// ApplyReward menebus 1 reward credit membership pelanggan sebagai diskon pada
// order kasir yang belum lunas (reward XOR promo). Credit di-reserve; ditebus
// (redeemed) saat order lunas, atau dikembalikan bila dilepas/dibatalkan.
func (s *Service) ApplyReward(ctx context.Context, tenantID, orderID uuid.UUID) (*Order, error) {
	octx, err := s.repo.LoadPromoOrderContext(ctx, tenantID, orderID)
	if err != nil {
		return nil, err
	}
	if octx.PaymentStatus == "settled" || octx.Status == "completed" ||
		octx.Status == "paid" || octx.Status == "cancelled" {
		return nil, errors.New("order sudah lunas/selesai, reward tak bisa diterapkan")
	}
	if octx.CustomerID == nil || *octx.CustomerID == uuid.Nil {
		return nil, errors.New("pilih pelanggan dulu untuk memakai reward")
	}
	if octx.PromoID != nil && *octx.PromoID != uuid.Nil {
		return nil, errors.New("order sudah pakai promo, lepas promo dulu untuk memakai reward")
	}
	if octx.LoyaltyPointsUsed > 0 {
		return nil, errors.New("order sudah pakai tukar poin, lepas poin dulu untuk memakai reward")
	}
	if err := s.repo.ApplyReward(ctx, tenantID, orderID, *octx.CustomerID, int64(octx.EffectiveSubtotal)); err != nil {
		return nil, err
	}
	return s.repo.GetByID(ctx, tenantID, orderID)
}

// RemoveReward melepas reward dari order kasir & mengembalikan credit.
func (s *Service) RemoveReward(ctx context.Context, tenantID, orderID uuid.UUID) (*Order, error) {
	if err := s.repo.RemoveOrderReward(ctx, tenantID, orderID); err != nil {
		return nil, err
	}
	return s.repo.GetByID(ctx, tenantID, orderID)
}

// ApplyPoints menukar poin loyalti pelanggan sebagai diskon pada order kasir yang
// belum lunas (poin XOR promo/reward). Poin disimpan sbg kuantitas; baru dipotong
// dari saldo (ledger) saat order lunas, atau dibatalkan bila dilepas.
func (s *Service) ApplyPoints(ctx context.Context, tenantID, orderID uuid.UUID, points int64) (*Order, error) {
	if points <= 0 {
		return nil, errors.New("jumlah poin harus lebih dari 0")
	}
	octx, err := s.repo.LoadPromoOrderContext(ctx, tenantID, orderID)
	if err != nil {
		return nil, err
	}
	if octx.PaymentStatus == "settled" || octx.Status == "completed" ||
		octx.Status == "paid" || octx.Status == "cancelled" {
		return nil, errors.New("order sudah lunas/selesai, poin tak bisa ditukar")
	}
	if octx.CustomerID == nil || *octx.CustomerID == uuid.Nil {
		return nil, errors.New("pilih pelanggan dulu untuk menukar poin")
	}
	if octx.PromoID != nil && *octx.PromoID != uuid.Nil {
		return nil, errors.New("order sudah pakai promo, lepas promo dulu untuk menukar poin")
	}
	if octx.MembershipID != nil && *octx.MembershipID != uuid.Nil {
		return nil, errors.New("order sudah pakai reward, lepas reward dulu untuk menukar poin")
	}
	if _, _, err := s.repo.ApplyPoints(ctx, tenantID, orderID, *octx.CustomerID, int64(octx.EffectiveSubtotal), points); err != nil {
		return nil, err
	}
	return s.repo.GetByID(ctx, tenantID, orderID)
}

// RemovePoints melepas tukar poin dari order kasir.
func (s *Service) RemovePoints(ctx context.Context, tenantID, orderID uuid.UUID) (*Order, error) {
	if err := s.repo.RemoveOrderPoints(ctx, tenantID, orderID); err != nil {
		return nil, err
	}
	return s.repo.GetByID(ctx, tenantID, orderID)
}

// TableValidator memvalidasi meja dine-in milik tenant & aktif, mengembalikan
// label meja untuk snapshot order. Diimplementasi oleh tables.Service; di-set via
// SetTableValidator (opsional - dipakai hanya oleh alur dine-in).
type TableValidator interface {
	Resolve(ctx context.Context, token string) (*tables.ResolvedTable, error)
	ValidateTable(ctx context.Context, tenantID, tableID uuid.UUID) (string, error)
	// ValidateTakeaway checks whether public ordering without a table is enabled.
	ValidateTakeaway(ctx context.Context, tenantID uuid.UUID) error
}

// SetTableValidator menyuntik validator meja (best-effort; boleh nil).
func (s *Service) SetTableValidator(v TableValidator) { s.tables = v }

// StaffNotifier mengirim push "pesanan masuk" ke perangkat staff tenant.
// Diimplementasi oleh push.Service; di-set via SetStaffNotifier (opsional).
type StaffNotifier interface {
	NotifyTenantStaff(ctx context.Context, tenantID, excludeOwnerID, title, body string, data map[string]string)
}

// SetStaffNotifier menyuntik notifier push (best-effort; boleh nil).
func (s *Service) SetStaffNotifier(n StaffNotifier) { s.notifier = n }

// CustomerNotifier menyimpan+push notifikasi ke inbox customer (diimplementasi
// oleh notification.Service). Dipakai untuk kabari customer atas keputusan
// pembayaran self-order-nya (diterima / ditolak).
type CustomerNotifier interface {
	NotifyCustomer(ctx context.Context, customerID uuid.UUID, typ, title, body string, data map[string]string)
}

// SetCustomerNotifier menyuntik notifier inbox+push customer (best-effort; nil).
func (s *Service) SetCustomerNotifier(n CustomerNotifier) { s.custNotifier = n }

// LoyaltyFlusher mengirim notifikasi awareness loyalti (earn/redeem) ke customer
// setelah order lunas. Diimplementasi loyalty.Service. Best-effort.
type LoyaltyFlusher interface {
	Flush(ctx context.Context, tenantID, customerID uuid.UUID)
}

// SetLoyaltyFlusher menyuntik pengirim notifikasi awareness loyalti.
func (s *Service) SetLoyaltyFlusher(f LoyaltyFlusher) { s.loyaltyFlusher = f }

type realtimeBroadcaster interface {
	Publish(channel string, event platformrealtime.Event) error
}

func NewService(repo *Repository, resourceRepo *resource.Repository, billingRepo *billing.Repository, customerSvc *customer.Service, db *sqlx.DB, realtime ...realtimeBroadcaster) *Service {
	var broadcaster realtimeBroadcaster
	if len(realtime) > 0 {
		broadcaster = realtime[0]
	}
	// Engine aturan harga fleksibel bersama (dipakai juga oleh booking). POS
	// menerapkan hanya aturan ber-scope 'all' (item menu tak punya resource).
	repo.pricing = pricing.New(db)
	return &Service{
		repo:         repo,
		resourceRepo: resourceRepo,
		billingRepo:  billingRepo,
		customerSvc:  customerSvc,
		db:           db,
		http:         &http.Client{Timeout: 20 * time.Second},
		realtime:     broadcaster,
	}
}

// CreateMenuOrder membuat sales order jenis "menu" (kasir F&B standalone) tanpa
// resource. Item diambil dari katalog fnb tenant; harga di-snapshot dari server.
// Order ini masuk buku terpisah (source sales_order), lepas dari booking.
// PricingPreview - hasil hitung harga efektif untuk sebuah subtotal keranjang.
type PricingPreview struct {
	BaseSubtotal        float64           `json:"base_subtotal"`
	GrandTotal          float64           `json:"grand_total"`
	PricingRuleDiscount float64           `json:"pricing_rule_discount"`
	AppliedPricingRules []pricing.Applied `json:"applied_pricing_rules,omitempty"`
	// Promo keranjang (opsional): dihitung tanpa membuat order. GrandTotal sudah
	// dikurangi PromoDiscount. PromoError terisi bila kode tak berlaku.
	PromoCode     string  `json:"promo_code,omitempty"`
	PromoName     string  `json:"promo_name,omitempty"`
	PromoDiscount float64 `json:"promo_discount,omitempty"`
	PromoError    string  `json:"promo_error,omitempty"`
	// Reward membership & tukar poin keranjang (XOR dgn promo), juga tanpa order.
	RewardDiscount float64 `json:"reward_discount,omitempty"`
	RewardError    string  `json:"reward_error,omitempty"`
	PointsUsed     int64   `json:"points_used,omitempty"`
	PointsDiscount float64 `json:"points_discount,omitempty"`
	PointsError    string  `json:"points_error,omitempty"`
}

// CartDiscountRequest = potongan yg diminta keranjang kasir (paling banyak satu:
// promo XOR reward XOR poin, sama dgn aturan di order).
type CartDiscountRequest struct {
	PromoCode string
	UseReward bool
	Points    int64
}

// PreviewCartPromo = PreviewPricing + validasi kode promo pada keranjang kasir
// TANPA membuat order (dulu promo butuh order pending → muncul sbg bon terbuka).
// Basis promo sama dgn ApplyPromo: subtotal setelah aturan harga, tanpa opsi.
func (s *Service) PreviewCartPromo(ctx context.Context, tenantID uuid.UUID, subtotal, optionExtra float64, code string, customerID *uuid.UUID) PricingPreview {
	return s.PreviewCart(ctx, tenantID, subtotal, optionExtra, CartDiscountRequest{PromoCode: code}, customerID)
}

// PreviewCart = harga keranjang + satu potongan (promo/reward/poin) dihitung
// TANPA membuat order; potongan baru dipasang saat order dibuat.
func (s *Service) PreviewCart(ctx context.Context, tenantID uuid.UUID, subtotal, optionExtra float64, req CartDiscountRequest, customerID *uuid.UUID) PricingPreview {
	p := s.PreviewPricing(ctx, tenantID, subtotal, optionExtra)
	ruleEff := p.GrandTotal
	if optionExtra > 0 && optionExtra <= subtotal {
		ruleEff -= optionExtra
	}
	discount := func(d float64) {
		p.GrandTotal -= d
		if p.GrandTotal < 0 {
			p.GrandTotal = 0
		}
	}
	noCustomer := customerID == nil || *customerID == uuid.Nil
	switch {
	case req.UseReward:
		if noCustomer {
			p.RewardError = "pilih pelanggan dulu untuk memakai reward"
			return p
		}
		amt, err := s.repo.PreviewReward(ctx, tenantID, *customerID, int64(ruleEff))
		if err != nil {
			p.RewardError = err.Error()
			return p
		}
		p.RewardDiscount = float64(amt)
		discount(float64(amt))
		return p
	case req.Points > 0:
		if noCustomer {
			p.PointsError = "pilih pelanggan dulu untuk menukar poin"
			return p
		}
		used, disc, err := s.repo.PreviewPoints(ctx, tenantID, *customerID, int64(ruleEff), req.Points)
		if err != nil {
			p.PointsError = err.Error()
			return p
		}
		p.PointsUsed = used
		p.PointsDiscount = float64(disc)
		discount(float64(disc))
		return p
	}
	code := strings.TrimSpace(req.PromoCode)
	if code == "" {
		return p
	}
	if s.promoSvc == nil {
		p.PromoError = "fitur promo tidak aktif"
		return p
	}
	res, err := s.promoSvc.Apply(ctx, promo.ApplyInput{
		TenantID:   tenantID,
		StartTime:  time.Now(),
		Subtotal:   ruleEff,
		CustomerID: customerID,
		Code:       code,
	})
	if err != nil {
		p.PromoError = err.Error()
		return p
	}
	p.PromoCode = res.Promo.Code
	p.PromoName = res.Promo.Name
	p.PromoDiscount = res.DiscountAmount
	discount(res.DiscountAmount)
	return p
}

// PreviewPricing menerapkan aturan harga fleksibel tenant pada subtotal keranjang
// (jam sekarang, tz tenant). Server-authoritative untuk keranjang kasir/self-order.
// optionExtra = total tambahan opsi menu (Cup dst.) di subtotal - dikecualikan
// dari aturan harga (happy hour) agar tambahan tetap utuh; sama dgn
// computeOrderPricingTx.
func (s *Service) PreviewPricing(ctx context.Context, tenantID uuid.UUID, subtotal, optionExtra float64) PricingPreview {
	if optionExtra < 0 || optionExtra > subtotal {
		optionExtra = 0
	}
	ruleBase := subtotal - optionExtra
	eff, applied := s.repo.PreviewPricing(ctx, tenantID, ruleBase)
	return PricingPreview{
		BaseSubtotal:        subtotal,
		GrandTotal:          eff + optionExtra,
		PricingRuleDiscount: eff - ruleBase,
		AppliedPricingRules: applied,
	}
}

func (s *Service) CreateMenuOrder(ctx context.Context, tenantID uuid.UUID, createdByUserID *uuid.UUID, actorPushID string, input CreateMenuOrderInput) (*Order, error) {
	if len(input.Items) == 0 {
		return nil, errors.New("keranjang menu masih kosong")
	}

	var customerID *uuid.UUID
	if raw := strings.TrimSpace(input.CustomerID); raw != "" {
		parsed, err := uuid.Parse(raw)
		if err != nil {
			return nil, errors.New("customer_id invalid")
		}
		customerID = &parsed
	} else if phone := strings.TrimSpace(input.CustomerPhone); phone != "" {
		// Tanpa id tapi ada nomor → find-or-create pelanggan by phone (upsert),
		// pola sama seperti booking. customerSvc opsional; bila nil, tolak jelas.
		if s.customerSvc == nil {
			return nil, errors.New("layanan pelanggan tidak tersedia")
		}
		cust, err := s.customerSvc.Register(ctx, customer.RegisterReq{
			Name:  strings.TrimSpace(input.CustomerName),
			Phone: phone,
		})
		if err != nil {
			return nil, fmt.Errorf("gagal menyiapkan data pelanggan: %w", err)
		}
		customerID = &cust.ID
	}

	// Meja opsional: bila di-set, validasi milik-tenant & aktif lalu snapshot
	// label. Channel tetap "kasir" - ini order walk-in staff, bukan self-order
	// dine-in customer; meja hanya relasi/label untuk operasional & laporan.
	var tableID *uuid.UUID
	tableLabel := ""
	if raw := strings.TrimSpace(input.TableID); raw != "" {
		if s.tables == nil {
			return nil, errors.New("fitur meja belum aktif")
		}
		parsed, err := uuid.Parse(raw)
		if err != nil {
			return nil, errors.New("table_id invalid")
		}
		lbl, err := s.tables.ValidateTable(ctx, tenantID, parsed)
		if err != nil {
			return nil, err
		}
		tableID = &parsed
		tableLabel = lbl
	}

	// Channel: order kasir yang DITAUTKAN ke customer diperlakukan seperti
	// self-order (muncul di app customer + punya state penyiapan + notif) -
	// kasir bisa membuatkan pesanan atas nama pelanggan. Dengan meja → dinein,
	// tanpa meja → takeaway. Tanpa customer = walk-in biasa (channel 'kasir',
	// tanpa alur penyiapan).
	//
	// Alur penyiapan (dapur) hanya untuk tenant yang menerima pesanan customer
	// (fnb_published). Studio/toko non-F&B: order kasir atas nama customer tetap
	// channel 'kasir' - tak ada "Mulai siapkan", langsung selesai saat lunas.
	channel := "kasir"
	if customerID != nil && s.repo.TenantUsesKitchenFlow(ctx, tenantID) {
		if tableID != nil {
			channel = "dinein"
		} else {
			channel = "takeaway"
		}
	}

	// Validasi & resolve SEMUA item dulu (parse, snapshot, ketersediaan, stok)
	// SEBELUM membuat header order. Kalau tidak, order kosong keburu tersimpan
	// lalu gagal di tengah loop → orphan "SO-… Rp0 tanpa item".
	type resolvedLine struct {
		itemID uuid.UUID
		name   string
		price  float64
		qty    int
		meta   *json.RawMessage
	}
	resolved := make([]resolvedLine, 0, len(input.Items))
	for _, line := range input.Items {
		itemID, err := uuid.Parse(strings.TrimSpace(line.FnbItemID))
		if err != nil {
			return nil, errors.New("fnb_item_id invalid")
		}
		snap, err := s.repo.GetTenantFnbItem(ctx, tenantID, itemID)
		if err != nil {
			return nil, errors.New("item menu tidak ditemukan")
		}
		if !snap.IsAvailable {
			return nil, fmt.Errorf("menu %q sedang tidak tersedia", snap.Name)
		}
		qty := line.Quantity
		if qty <= 0 {
			qty = 1
		}
		if err := s.repo.CheckStock(ctx, tenantID, itemID, float64(qty)); err != nil {
			return nil, fmt.Errorf("stok %q tidak mencukupi", snap.Name)
		}
		price, meta, err := s.resolveFnbOptions(ctx, tenantID, itemID, snap.Price, line.ChoiceIDs)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", snap.Name, err)
		}
		resolved = append(resolved, resolvedLine{itemID: itemID, name: snap.Name, price: price, qty: qty, meta: meta})
	}

	now := time.Now()
	order := Order{
		ID:              uuid.New(),
		TenantID:        tenantID,
		CustomerID:      customerID,
		ResourceID:      nil,
		OrderKind:       "menu",
		Channel:         channel,
		TableID:         tableID,
		TableLabel:      tableLabel,
		AccessToken:     uuid.New(),
		OrderNumber:     generateOrderNumber(now),
		Status:          "open",
		PaymentStatus:   "unpaid",
		Notes:           strings.TrimSpace(input.Notes),
		CreatedByUserID: createdByUserID,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	if _, err := s.repo.CreateOrder(ctx, order); err != nil {
		return nil, err
	}
	s.repo.LogAudit(ctx, tenantID, createdByUserID, "pos_order_created", "sales_order", &order.ID,
		map[string]any{"order_number": order.OrderNumber, "kind": order.OrderKind})

	for _, line := range resolved {
		if _, err := s.addItemInternal(ctx, tenantID, order.ID, AddItemInput{
			FnbItemID: line.itemID.String(),
			ItemName:  line.name,
			ItemType:  "fnb",
			Quantity:  line.qty,
			UnitPrice: line.price,
			Metadata:  line.meta,
		}); err != nil {
			return nil, err
		}
	}

	// Promo dari keranjang kasir dipasang saat order benar-benar dibuat. Gagal
	// (mis. kuota habis sejak preview) → order tetap tanpa promo; kasir melihat
	// selisih harga lewat cek total di aplikasi.
	// Sama utk reward & tukar poin (XOR; urutan = prioritas bila klien kirim >1).
	var discErr error
	discKind := ""
	switch {
	case input.UseReward:
		discKind = "reward"
		_, discErr = s.ApplyReward(ctx, tenantID, order.ID)
	case input.Points > 0:
		discKind = "points"
		_, discErr = s.ApplyPoints(ctx, tenantID, order.ID, input.Points)
	case strings.TrimSpace(input.PromoCode) != "":
		discKind = "promo"
		_, discErr = s.ApplyPromo(ctx, tenantID, order.ID, strings.TrimSpace(input.PromoCode))
	}
	if discErr != nil {
		s.repo.LogAudit(ctx, tenantID, createdByUserID, "pos_order_discount_failed", "sales_order", &order.ID,
			map[string]any{"kind": discKind, "error": discErr.Error()})
	}

	s.recordEvent(ctx, tenantID, order.ID, "created", "Pesanan dibuat", 0, "")
	s.notifyOrderChange(ctx, tenantID, order.ID, "order.menu.created", nil, actorPushID)
	// Pelanggan yang di-attach kini "milik" tenant (muncul di CRM POS). Refresh cache
	// daftar pelanggan agar langsung tampil, tak perlu tunggu TTL.
	if customerID != nil && s.customerSvc != nil {
		s.customerSvc.InvalidateTenantCache(ctx, tenantID)
	}
	// Order kasir yang ditautkan ke customer = self-order atas namanya → kabari
	// customer agar muncul & bisa dipantau di app-nya (push + inbox).
	if customerID != nil && s.custNotifier != nil {
		go s.custNotifier.NotifyCustomer(context.Background(), *customerID,
			"order_created_for_you", "Pesanan dibuat untukmu",
			"Kasir membuat pesanan atas namamu. Pantau & bayar di aplikasi.",
			map[string]string{"order_id": order.ID.String(), "type": "order"})
	}
	return s.repo.GetByID(ctx, tenantID, order.ID)
}

// maxOpenDineInPerCustomer membatasi order menu "open" (belum dibayar) milik satu
// customer per tenant. Cukup longgar untuk beberapa ronde pesan di satu kunjungan,
// tapi mencegah banjir self-order publik ke POS lane.
const maxOpenDineInPerCustomer = 8

// CreateDineInOrder membuat sales order self-order dine-in dari aplikasi customer.
// Sama seperti order menu kasir (order_kind="menu", tanpa resource) tapi ditandai
// channel="dinein" + terikat meja, dan wajib punya customer (dari sesi login).
// Guard meja-milik-tenant & app_mode divalidasi pemanggil (customer handler)
// sebelum method ini; harga item selalu di-snapshot dari server.
func (s *Service) CreateDineInOrder(ctx context.Context, tenantID, customerID uuid.UUID, tableID *uuid.UUID, items []MenuOrderItemInput, notes string) (*Order, error) {
	if len(items) == 0 {
		return nil, errors.New("keranjang menu masih kosong")
	}
	if s.tables == nil {
		return nil, errors.New("fitur pesan di meja belum aktif")
	}
	// Ops-lock: bila langganan tenant kena kunci (fase 15+), transaksi baru
	// ditolak - konsisten dgn create order staff. Di-cek di service karena request
	// customer membawa tenant di body, bukan context.
	if allowed, err := s.repo.TenantTransactionsAllowed(ctx, tenantID); err == nil && !allowed {
		return nil, errors.New("bisnis ini sedang tidak menerima pesanan baru")
	}
	// Rem anti-spam: batasi order "open" (belum dibayar) milik satu customer per
	// tenant agar POS lane tak dibanjiri self-order publik. Order yang sudah
	// dibayar/ditutup kasir keluar dari hitungan, jadi pemakaian normal tak kena.
	if n, err := s.repo.CountOpenCustomerMenuOrders(ctx, tenantID, customerID); err == nil && n >= maxOpenDineInPerCustomer {
		return nil, errors.New("kamu masih punya pesanan yang belum dibayar di sini. Selesaikan dulu di kasir sebelum memesan lagi")
	}
	// Dua alur: (a) dengan meja (scan / pilih meja) → validasi meja milik tenant &
	// aktif; (b) tanpa meja (takeaway/bawa pulang) → validasi tenant opt-in dine-in.
	channel := "dinein"
	tableLabel := ""
	if tableID != nil {
		lbl, err := s.tables.ValidateTable(ctx, tenantID, *tableID)
		if err != nil {
			return nil, err
		}
		tableLabel = lbl
	} else {
		if err := s.tables.ValidateTakeaway(ctx, tenantID); err != nil {
			return nil, err
		}
		channel = "takeaway"
	}
	// Validasi & snapshot SEMUA item DULU (sebelum membuat header order) agar
	// kegagalan validasi (id invalid / tak ditemukan / Habis) tidak meninggalkan
	// order "orphan" open/unpaid di POS lane. Harga di-snapshot server-side.
	resolved := make([]AddItemInput, 0, len(items))
	for _, line := range items {
		itemID, err := uuid.Parse(strings.TrimSpace(line.FnbItemID))
		if err != nil {
			return nil, errors.New("fnb_item_id invalid")
		}
		snap, err := s.repo.GetTenantFnbItem(ctx, tenantID, itemID)
		if err != nil {
			return nil, errors.New("item menu tidak ditemukan")
		}
		if !snap.IsAvailable {
			return nil, fmt.Errorf("menu %q sedang tidak tersedia", snap.Name)
		}
		qty := line.Quantity
		if qty <= 0 {
			qty = 1
		}
		if err := s.repo.CheckStock(ctx, tenantID, itemID, float64(qty)); err != nil {
			return nil, fmt.Errorf("stok %q tidak mencukupi", snap.Name)
		}
		price, meta, err := s.resolveFnbOptions(ctx, tenantID, itemID, snap.Price, line.ChoiceIDs)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", snap.Name, err)
		}
		resolved = append(resolved, AddItemInput{
			FnbItemID: itemID.String(),
			ItemName:  snap.Name,
			ItemType:  "fnb",
			Quantity:  qty,
			UnitPrice: price,
			Metadata:  meta,
		})
	}

	custID := customerID
	now := time.Now()
	order := Order{
		ID:            uuid.New(),
		TenantID:      tenantID,
		CustomerID:    &custID,
		ResourceID:    nil,
		OrderKind:     "menu",
		Channel:       channel,
		TableID:       tableID,
		TableLabel:    tableLabel,
		AccessToken:   uuid.New(),
		OrderNumber:   generateOrderNumber(now),
		Status:        "open",
		PaymentStatus: "unpaid",
		Notes:         strings.TrimSpace(notes),
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	if _, err := s.repo.CreateOrder(ctx, order); err != nil {
		return nil, err
	}
	s.repo.LogAudit(ctx, tenantID, nil, "dinein_order_created", "sales_order", &order.ID,
		map[string]any{"order_number": order.OrderNumber, "table": tableLabel})

	for _, item := range resolved {
		if _, err := s.addItemInternal(ctx, tenantID, order.ID, item); err != nil {
			// Kegagalan langka (mis. error DB) setelah header dibuat: batalkan order
			// (best-effort) agar tak menyisakan orphan open/unpaid di POS lane.
			_ = s.repo.Cancel(ctx, tenantID, order.ID)
			return nil, err
		}
	}

	desc := "Pesanan dibawa pulang dibuat"
	if tableLabel != "" {
		desc = "Pesanan dine-in dibuat (" + tableLabel + ")"
	}
	s.recordEvent(ctx, tenantID, order.ID, "created", desc, 0, "")
	// order.created → kartu muncul di POS lane admin (dgn nomor meja / takeaway) &
	// detail order customer auto-refresh, lewat channel realtime yang sudah ada.
	// order.created → emitOrderRealtime SUDAH push ke staff untuk event ber-"created"
	// (label meja/takeaway ikut, lihat emitOrderRealtime). Tak perlu push eksplisit
	// kedua di sini - dulu menyebabkan notifikasi dobel.
	s.notifyOrderChange(ctx, tenantID, order.ID, "order.created", map[string]any{
		"flow":  channel,
		"table": tableLabel,
	})
	// Self-order customer kini terhitung pelanggan tenant → refresh cache CRM POS.
	if s.customerSvc != nil {
		s.customerSvc.InvalidateTenantCache(ctx, tenantID)
	}
	return s.GetByID(ctx, tenantID, order.ID)
}

func (s *Service) GetByID(ctx context.Context, tenantID, orderID uuid.UUID) (*Order, error) {
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return nil, err
	}
	methods, err := s.listTenantPaymentMethods(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if err := s.repo.HydrateOrderPayments(ctx, order, methods); err != nil {
		return nil, err
	}
	s.fillPromoName(ctx, tenantID, order)
	return order, nil
}

// fillPromoName mengisi nama promo (untuk tampilan) dari promo_id order.
// Best-effort: bila promo tak ditemukan, klien jatuh ke kode promo.
func (s *Service) fillPromoName(ctx context.Context, tenantID uuid.UUID, order *Order) {
	if s.promoSvc == nil || order == nil || order.PromoID == nil || *order.PromoID == uuid.Nil {
		return
	}
	if name, err := s.promoSvc.NameByID(ctx, tenantID, *order.PromoID); err == nil && strings.TrimSpace(name) != "" {
		order.PromoName = &name
	}
}

func (s *Service) GetByIDForCustomer(ctx context.Context, tenantID *uuid.UUID, orderID, customerID uuid.UUID) (*Order, error) {
	var (
		order *Order
		err   error
	)
	if tenantID != nil && *tenantID != uuid.Nil {
		order, err = s.repo.GetByCustomer(ctx, *tenantID, customerID, orderID)
	} else {
		order, err = s.repo.GetByCustomerGlobal(ctx, customerID, orderID)
	}
	if err != nil {
		return nil, err
	}
	methods, err := s.listTenantPaymentMethods(ctx, order.TenantID)
	if err != nil {
		return nil, err
	}
	if err := s.repo.HydrateOrderPayments(ctx, order, methods); err != nil {
		return nil, err
	}
	// Sertakan konfig alur bayar self-order agar app tahu kapan mengarahkan bayar.
	if order.Channel == "dinein" || order.Channel == "takeaway" {
		if timing, tErr := s.repo.GetSelfOrderPaymentTiming(ctx, order.TenantID); tErr == nil {
			order.SelfOrderPaymentTiming = timing
		}
	}
	// Slug tenant → app bisa "Pesan lagi" balik ke tenant landing dari detail.
	if slug, sErr := s.repo.GetTenantSlug(ctx, order.TenantID); sErr == nil {
		order.TenantSlug = slug
	}
	return order, nil
}

// CreateGuestDineInOrder membuat self-order dine-in TANPA login/OTP: siapkan
// customer dari nama dan nomor WA, lalu berikan akses ke pesanan itu saja.
func (s *Service) CreateGuestDineInOrder(ctx context.Context, tenantID uuid.UUID, name, phone string, tableID *uuid.UUID, items []MenuOrderItemInput, notes string) (*Order, string, error) {
	if s.customerSvc == nil {
		return nil, "", errors.New("layanan pelanggan tidak tersedia")
	}
	// Reject a closed takeaway channel before preparing a guest customer.
	if tableID == nil && s.tables != nil {
		if err := s.tables.ValidateTakeaway(ctx, tenantID); err != nil {
			return nil, "", err
		}
	}
	cust, err := s.customerSvc.EnsureGuest(ctx, name, phone)
	if err != nil {
		return nil, "", err
	}
	if cust == nil {
		return nil, "", errors.New("data pelanggan berubah. Coba kirim pesanan lagi")
	}
	order, err := s.CreateDineInOrder(ctx, tenantID, cust.ID, tableID, items, notes)
	if err != nil {
		return nil, "", err
	}
	token, err := issueGuestOrderToken(order)
	return order, token, err
}

func (s *Service) ExchangeAccessToken(ctx context.Context, accessToken string) (*Order, *customer.Customer, string, error) {
	tokenUUID, err := uuid.Parse(strings.TrimSpace(accessToken))
	if err != nil {
		return nil, nil, "", errors.New("LINK SUDAH KADALUARSA ATAU TIDAK VALID")
	}

	order, err := s.repo.GetByToken(ctx, tokenUUID)
	if err != nil || order == nil || order.CustomerID == nil {
		return nil, nil, "", errors.New("LINK SUDAH KADALUARSA ATAU TIDAK VALID")
	}
	if order.Channel == "dinein" || order.Channel == "dine_in" || order.Channel == "takeaway" {
		token, err := issueGuestOrderToken(order)
		return order, nil, token, err
	}
	if s.customerSvc == nil {
		return nil, nil, "", errors.New("CUSTOMER SERVICE TIDAK TERSEDIA")
	}

	cust, err := s.customerSvc.GetDetail(ctx, order.CustomerID.String(), order.TenantID.String())
	if err != nil || cust == nil {
		return nil, nil, "", errors.New("DATA PELANGGAN TIDAK DITEMUKAN")
	}

	tenantSlug, _ := s.repo.GetTenantSlug(ctx, order.TenantID)
	sessionToken, err := customer.GenerateAuthToken(
		cust.ID.String(),
		order.TenantID.String(),
		tenantSlug,
		time.Hour*72,
	)
	if err != nil {
		return nil, nil, "", fmt.Errorf("GAGAL MENUKAR AKSES: %w", err)
	}

	return order, cust, sessionToken, nil
}

func (s *Service) ListByTenant(ctx context.Context, tenantID uuid.UUID, limit int, status, search string, kinds []string) ([]Order, error) {
	return s.repo.ListByTenant(ctx, tenantID, limit, status, search, kinds)
}

func (s *Service) ListHistory(ctx context.Context, tenantID uuid.UUID, kinds []string, rng, search string, limit, offset int) (HistoryPage, error) {
	return s.repo.ListHistory(ctx, tenantID, kinds, rng, search, limit, offset)
}

func (s *Service) ListOpenByTenant(ctx context.Context, tenantID uuid.UUID, limit int) ([]Order, error) {
	return s.repo.ListOpenByTenant(ctx, tenantID, limit)
}

func (s *Service) ListPOSActionFeed(ctx context.Context, tenantID uuid.UUID, limit int, windowMinutes int, search string) ([]POSActionFeedItem, error) {
	return s.repo.ListPOSActionFeed(ctx, tenantID, limit, windowMinutes, search)
}

func (s *Service) ListPOSActionFeedPosOnly(ctx context.Context, tenantID uuid.UUID, limit int, search string) ([]POSActionFeedItem, error) {
	return s.repo.ListPOSActionFeedPosOnly(ctx, tenantID, limit, search)
}

// AddItem menambah item ke order lalu mencatat event 'item_added' (dipakai
// endpoint kasir untuk menambah pesanan ke bon berjalan). Pembuatan order awal
// memakai addItemInternal agar item awal tidak jadi event terpisah.
func (s *Service) AddItem(ctx context.Context, tenantID, orderID uuid.UUID, input AddItemInput) (*OrderItem, error) {
	item, err := s.addItemInternal(ctx, tenantID, orderID, input)
	if err != nil {
		return nil, err
	}
	label := strings.TrimSpace(item.ItemName)
	if item.Quantity > 1 {
		label = fmt.Sprintf("%s ×%d", label, item.Quantity)
	}
	s.recordEvent(ctx, tenantID, orderID, "item_added", label, 0, "")
	return item, nil
}

func (s *Service) addItemInternal(ctx context.Context, tenantID, orderID uuid.UUID, input AddItemInput) (*OrderItem, error) {
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return nil, errors.New("sales order not found")
	}
	if order.Status == "completed" || order.Status == "cancelled" {
		return nil, errors.New("sales order sudah ditutup")
	}

	item, err := s.prepareOrderItem(ctx, tenantID, orderID, input)
	if err != nil {
		return nil, err
	}
	return s.repo.CreateItem(ctx, orderID, *item)
}

func (s *Service) UpdateItem(ctx context.Context, tenantID, orderID, itemID uuid.UUID, input UpdateItemInput) error {
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return errors.New("sales order not found")
	}
	if order.Status == "completed" || order.Status == "cancelled" {
		return errors.New("sales order sudah ditutup")
	}
	old, err := s.findItem(ctx, orderID, itemID)
	if err != nil {
		return err
	}
	if input.Quantity <= 0 {
		return s.DeleteItem(ctx, tenantID, orderID, itemID)
	}

	// Ubah qty/harga tanpa menyebut opsi → pertahankan pilihan opsi lama (mis.
	// Cup) agar tak terreset ke default.
	if input.ChoiceIDs == nil {
		input.ChoiceIDs = choiceIDsFromMetadata(old.Metadata)
	}
	item, err := s.prepareOrderItem(ctx, tenantID, orderID, input)
	if err != nil {
		return err
	}
	if err := guardBelowPaid(order, item.Subtotal-old.Subtotal); err != nil {
		return err
	}
	item.UpdatedAt = time.Now()
	if err := s.repo.UpdateItem(ctx, tenantID, orderID, itemID, *item); err != nil {
		return err
	}
	label := strings.TrimSpace(item.ItemName)
	if old.Quantity != item.Quantity {
		label = fmt.Sprintf("%s %d → %d", label, old.Quantity, item.Quantity)
	} else {
		label += " (opsi diubah)"
	}
	s.recordEvent(ctx, tenantID, orderID, "item_updated", label, 0, "")
	return nil
}

func (s *Service) DeleteItem(ctx context.Context, tenantID, orderID, itemID uuid.UUID) error {
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return errors.New("sales order not found")
	}
	if order.Status == "completed" || order.Status == "cancelled" {
		return errors.New("sales order sudah ditutup")
	}
	old, err := s.findItem(ctx, orderID, itemID)
	if err != nil {
		return err
	}
	if items, err := s.repo.ListItemsByOrder(ctx, orderID); err == nil && len(items) <= 1 {
		return errors.New("item terakhir tak bisa dihapus, batalkan pesanan saja")
	}
	if err := guardBelowPaid(order, -old.Subtotal); err != nil {
		return err
	}
	if err := s.repo.DeleteItem(ctx, tenantID, orderID, itemID); err != nil {
		return err
	}
	label := strings.TrimSpace(old.ItemName)
	if old.Quantity > 1 {
		label = fmt.Sprintf("%s ×%d", label, old.Quantity)
	}
	s.recordEvent(ctx, tenantID, orderID, "item_removed", label, 0, "")
	return nil
}

func (s *Service) findItem(ctx context.Context, orderID, itemID uuid.UUID) (*OrderItem, error) {
	items, err := s.repo.ListItemsByOrder(ctx, orderID)
	if err != nil {
		return nil, err
	}
	for i := range items {
		if items[i].ID == itemID {
			return &items[i], nil
		}
	}
	return nil, errors.New("item tidak ditemukan")
}

// guardBelowPaid menolak perubahan yg membuat total < yg sudah dibayar (belum
// ada alur refund/kembalian otomatis utk bon terbuka).
func guardBelowPaid(order *Order, delta float64) error {
	if delta >= 0 || order.PaidAmount <= 0 {
		return nil
	}
	if order.GrandTotal+delta < order.PaidAmount-0.5 {
		return fmt.Errorf("sudah dibayar Rp%s, total tak boleh di bawahnya (kurangi lewat refund)", formatThousands(order.PaidAmount))
	}
	return nil
}

func formatThousands(v float64) string {
	n := int64(math.Round(v))
	str := strconv.FormatInt(n, 10)
	out := []byte{}
	for i, c := range []byte(str) {
		if i > 0 && (len(str)-i)%3 == 0 {
			out = append(out, '.')
		}
		out = append(out, c)
	}
	return string(out)
}

func (s *Service) Checkout(ctx context.Context, tenantID, orderID uuid.UUID, input CheckoutInput) error {
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return errors.New("sales order not found")
	}
	if len(order.Items) == 0 {
		return errors.New("sales order belum punya item")
	}
	if order.Status == "completed" || order.Status == "cancelled" {
		return errors.New("sales order sudah ditutup")
	}
	if err := s.repo.UpdateCheckout(ctx, tenantID, orderID, normalizePaymentMethod(input.PaymentMethod), strings.TrimSpace(input.Notes)); err != nil {
		return err
	}
	// Awareness loyalti: order lunas → earn stempel terbit (bila ada program).
	if s.loyaltyFlusher != nil && order.CustomerID != nil && *order.CustomerID != uuid.Nil {
		go s.loyaltyFlusher.Flush(context.Background(), tenantID, *order.CustomerID)
	}
	return nil
}

func (s *Service) CheckoutPayment(ctx context.Context, tenantID, orderID uuid.UUID, input PaymentCheckoutInput) (PaymentCheckoutRes, error) {
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return PaymentCheckoutRes{}, errors.New("sales order not found")
	}
	if len(order.Items) == 0 {
		return PaymentCheckoutRes{}, errors.New("sales order belum punya item")
	}
	if order.Status == "completed" || order.Status == "cancelled" {
		return PaymentCheckoutRes{}, errors.New("sales order sudah ditutup")
	}
	if order.BalanceDue <= 0 {
		return PaymentCheckoutRes{}, errors.New("sales order ini sudah lunas")
	}
	payAmount := roundCurrencyAmount(order.BalanceDue)
	if payAmount <= 0 {
		return PaymentCheckoutRes{}, errors.New("nominal settlement direct sale tidak valid")
	}

	methodCode := strings.ToLower(strings.TrimSpace(input.Method))
	if methodCode == "" {
		methodCode = strings.ToLower(strings.TrimSpace(os.Getenv("BOOKINAJA_DEFAULT_GATEWAY_METHOD")))
	}
	if methodCode == "" {
		methodCode = "midtrans"
	}
	useBPay := methodCode == billing.MethodBookinajaQRIS
	var method billing.PaymentMethodOption
	if useBPay {
		if !bpay.Ready(ctx, s.db, tenantID) {
			return PaymentCheckoutRes{}, errors.New("pembayaran QRIS belum aktif untuk bisnis ini")
		}
		method = billing.BookinajaQRISMethod()
	} else {
		var err error
		method, err = s.billingRepo.GetTenantPaymentMethod(ctx, s.db, tenantID, methodCode)
		if err != nil {
			return PaymentCheckoutRes{}, errors.New("metode pembayaran gateway tidak aktif untuk tenant ini")
		}
	}
	if method.VerificationType != "auto" {
		return PaymentCheckoutRes{}, errors.New("metode pembayaran ini tidak mendukung verifikasi otomatis")
	}

	const gatewayAttemptTTL = 30 * time.Minute
	// Bereskan attempt gateway lama yang menggantung supaya tak jadi orphan pending.
	if err := s.repo.ExpireStalePendingGatewayAttempts(ctx, orderID, gatewayAttemptTTL); err != nil {
		return PaymentCheckoutRes{}, err
	}
	// Kalau masih ada attempt gateway yang segar (scope+metode+nominal sama), pakai ulang
	// alih-alih membuat charge baru - mencegah riwayat pembayaran pending menumpuk.
	if reuse, err := s.repo.FindReusablePendingGatewayAttempt(ctx, orderID, "settlement", method.Code, payAmount, gatewayAttemptTTL); err != nil {
		return PaymentCheckoutRes{}, err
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
			return PaymentCheckoutRes{
				PayAmount:    meta.PayAmount,
				UniqueCode:   meta.UniqueCode,
				OrderID:      reuse.GatewayOrderID,
				SnapToken:    meta.SnapToken,
				RedirectURL:  meta.RedirectURL,
				QRString:     meta.QRString,
				QRURL:        meta.QRURL,
				ExpiryTime:   billing.NormalizeMidtransTime(meta.ExpiryTime),
				Amount:       float64(reuse.Amount),
				Currency:     "IDR",
				SalesOrderID: orderID.String(),
				DisplayLabel: "Pelunasan",
				MethodCode:   reuse.MethodCode,
				MethodLabel:  reuse.MethodLabel,
				Status:       "pending",
			}, nil
		}
	}

	orderRef := midtrans.SalesOrderPaymentOrderID(orderID, "settlement")
	var snapToken, redirectURL string
	var qr billing.QRISCharge
	rawInit := map[string]any{}
	if useBPay {
		var err error
		qr, err = billing.CreateBookinajaQRISCharge(ctx, s.db, s.http, orderRef, payAmount, "Pembayaran pesanan")
		if err != nil {
			return PaymentCheckoutRes{}, err
		}
		rawInit["qr_string"], rawInit["qr_url"], rawInit["expiry_time"] = qr.QRString, qr.QRURL, qr.ExpiryTime
		rawInit["pay_amount"], rawInit["unique_code"] = qr.PayAmount, qr.UniqueCode
		rawInit["bookinaja_pay"] = true
		if input.CloseOnPaid {
			rawInit["close_on_paid"] = true
		}
	} else {
		var err error
		returnPath := "/user/me/orders/" + orderID.String()
		if input.guestOrder {
			returnPath = "/user/order/" + orderID.String()
		}
		snapToken, redirectURL, err = billing.CreateTenantCharge(ctx, s.db, s.http, tenantID, env.PlatformURL(returnPath), orderRef, payAmount, "Pelunasan Direct Sale")
		if err != nil {
			return PaymentCheckoutRes{}, err
		}
		rawInit["snap_token"], rawInit["redirect_url"] = snapToken, redirectURL
	}
	rawBytes, _ := json.Marshal(rawInit)
	now := time.Now().UTC()
	attempt := paymentAttemptRecord{
		ID:               uuid.New(),
		SalesOrderID:     orderID,
		TenantID:         tenantID,
		CustomerID:       order.CustomerID,
		MethodCode:       method.Code,
		MethodLabel:      method.DisplayName,
		Category:         method.Category,
		VerificationType: method.VerificationType,
		PaymentScope:     "settlement",
		Amount:           payAmount,
		Status:           "pending",
		ReferenceCode:    buildReferenceCode("SOPAY"),
		GatewayOrderID:   orderRef,
		Metadata:         rawBytes,
		CreatedAt:        now,
		UpdatedAt:        now,
	}
	if err := s.repo.CreatePaymentAttempt(ctx, attempt); err != nil {
		return PaymentCheckoutRes{}, err
	}
	if err := s.repo.UpdateCheckout(ctx, tenantID, orderID, method.Code, order.Notes); err != nil {
		return PaymentCheckoutRes{}, err
	}
	s.notifyOrderChange(ctx, tenantID, orderID, "payment.pending", map[string]any{
		"method_code": method.Code,
		"flow":        "direct_sale",
	})

	return PaymentCheckoutRes{
		OrderID:      orderRef,
		SnapToken:    snapToken,
		RedirectURL:  redirectURL,
		QRString:     qr.QRString,
		QRURL:        qr.QRURL,
		ExpiryTime:   qr.ExpiryTime,
		PayAmount:    qr.PayAmount,
		UniqueCode:   qr.UniqueCode,
		Amount:       float64(payAmount),
		Currency:     "IDR",
		SalesOrderID: orderID.String(),
		DisplayLabel: "Pelunasan",
		MethodCode:   method.Code,
		MethodLabel:  method.DisplayName,
		Status:       "pending",
	}, nil
}

func (s *Service) SubmitManualPayment(ctx context.Context, tenantID, orderID uuid.UUID, input ManualPaymentInput) (PaymentCheckoutRes, error) {
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return PaymentCheckoutRes{}, errors.New("sales order not found")
	}
	if len(order.Items) == 0 {
		return PaymentCheckoutRes{}, errors.New("sales order belum punya item")
	}
	if order.Status == "completed" || order.Status == "cancelled" {
		return PaymentCheckoutRes{}, errors.New("sales order sudah ditutup")
	}
	if order.BalanceDue <= 0 {
		return PaymentCheckoutRes{}, errors.New("sales order ini sudah lunas")
	}

	methodCode := strings.ToLower(strings.TrimSpace(input.Method))
	method, err := s.billingRepo.GetTenantPaymentMethod(ctx, s.db, tenantID, methodCode)
	if err != nil {
		return PaymentCheckoutRes{}, errors.New("metode pembayaran tidak aktif")
	}
	if method.VerificationType != "manual" {
		return PaymentCheckoutRes{}, errors.New("metode ini tidak memakai verifikasi manual")
	}
	// Metode offline (cash, QRIS/Debit EDC) hanya diterima langsung di lokasi.
	// Jalur customer (bukan AutoVerify kasir) tak boleh mengajukan pembayaran
	// online untuk metode offline - pertahanan server bila klien lama masih
	// menampilkannya. Kasir yang mencatat di counter (AutoVerify) tetap boleh.
	if !input.AutoVerify && strings.EqualFold(strings.TrimSpace(method.Channel), "offline") {
		return PaymentCheckoutRes{}, errors.New("metode ini hanya bisa dibayar langsung di kasir")
	}

	// Blokir pengajuan ganda hanya untuk jalur customer. Kasir yang mencatat
	// pembayaran (AutoVerify) boleh menimpa klaim customer yang belum
	// terverifikasi - attempt basi itu dibatalkan otomatis di bawah.
	if !input.AutoVerify {
		exists, err := s.repo.HasPendingManualPaymentAttempt(ctx, orderID)
		if err != nil {
			return PaymentCheckoutRes{}, err
		}
		if exists {
			return PaymentCheckoutRes{}, errors.New("sudah ada pembayaran manual yang menunggu verifikasi admin")
		}
	}

	now := time.Now().UTC()
	submittedAt := now
	reference := buildReferenceCode("SOMAN")
	verificationOwner := "tenant"
	settlementStatus := "not_applicable"
	attemptStatus := "awaiting_verification"
	meta := map[string]any{
		"previous_payment_status": order.PaymentStatus,
		"previous_order_status":   order.Status,
		"previous_paid_amount":    order.PaidAmount,
		"previous_balance_due":    order.BalanceDue,
	}
	attempt := paymentAttemptRecord{
		ID:                uuid.New(),
		SalesOrderID:      orderID,
		TenantID:          tenantID,
		CustomerID:        order.CustomerID,
		MethodCode:        method.Code,
		MethodLabel:       method.DisplayName,
		Category:          method.Category,
		VerificationType:  method.VerificationType,
		VerificationOwner: verificationOwner,
		SettlementStatus:  settlementStatus,
		PaymentScope:      "settlement",
		Amount:            int64(order.BalanceDue),
		Status:            attemptStatus,
		ReferenceCode:     reference,
		PayerNote:         strings.TrimSpace(input.Note),
		ProofURL:          strings.TrimSpace(input.ProofURL),
		Metadata:          mustJSON(meta),
		SubmittedAt:       &submittedAt,
		CreatedAt:         now,
		UpdatedAt:         now,
	}
	if err := s.repo.CreatePaymentAttempt(ctx, attempt); err != nil {
		return PaymentCheckoutRes{}, err
	}

	// Dicatat langsung oleh staff kasir → settle seketika (auto-verified),
	// tidak perlu langkah verifikasi terpisah.
	if input.AutoVerify {
		if err := s.repo.ApplyManualSettlementPayment(ctx, orderID, method.Code, input.KeepOpen); err != nil {
			return PaymentCheckoutRes{}, err
		}
		// Kasir mencatat pembayaran langsung → batalkan attempt customer lain yang
		// masih menunggu verifikasi (kecuali attempt kasir ini) agar tak keliru
		// diverifikasi ganda. Best-effort.
		_ = s.repo.VoidPendingManualAttempts(ctx, orderID, attempt.ID, "Dibatalkan otomatis: pembayaran dicatat di kasir")
		adminNote := strings.TrimSpace(input.Note)
		if err := s.repo.MarkPaymentAttemptStatus(ctx, attempt.ID, "verified", nil, &adminNote); err != nil {
			return PaymentCheckoutRes{}, err
		}
		s.notifyOrderChange(ctx, tenantID, orderID, "payment.manual.verified", map[string]any{
			"method_code": method.Code,
			"attempt_id":  attempt.ID.String(),
			"flow":        "direct_sale",
		})
		s.recordEvent(ctx, tenantID, orderID, "payment", "Pembayaran diterima", int64(order.BalanceDue), method.Code)
		// Prabayar (keepOpen) tidak menutup bon → jangan emit completed. Self-order
		// yang dibayar sebelum 'ready' berhenti di 'paid' (belum completed) -
		// penutupan menyusul saat penyiapan mencapai 'ready'. Cek status aktual.
		if !input.KeepOpen {
			if closed, _ := s.repo.GetByID(ctx, tenantID, orderID); closed != nil && closed.Status == "completed" {
				s.recordEvent(ctx, tenantID, orderID, "closed", "Bon ditutup", 0, "")
				s.notifyOrderChange(ctx, tenantID, orderID, "order.completed", map[string]any{
					"flow": "direct_sale",
				})
				s.syncCustomerVisit(ctx, order)
			}
		}
		return PaymentCheckoutRes{
			Amount:       order.BalanceDue,
			Currency:     "IDR",
			SalesOrderID: orderID.String(),
			DisplayLabel: "Pelunasan",
			MethodCode:   method.Code,
			MethodLabel:  method.DisplayName,
			Status:       "settled",
			Instructions: method.Instructions,
			Reference:    reference,
		}, nil
	}

	if err := s.repo.MarkOrderAwaitingVerification(ctx, orderID); err != nil {
		return PaymentCheckoutRes{}, err
	}
	s.recordEvent(ctx, tenantID, orderID, "payment_submitted", "Pembayaran diajukan (menunggu verifikasi)", int64(order.BalanceDue), method.Code)
	s.notifyOrderChange(ctx, tenantID, orderID, "payment.awaiting_verification", map[string]any{
		"method_code": method.Code,
		"flow":        "direct_sale",
	})
	// Push staff: bukti bayar order menunggu diverifikasi.
	if s.notifier != nil {
		body := fmt.Sprintf("Order kirim bukti transfer Rp%.0f. Tinjau di kasir.", order.BalanceDue)
		data := map[string]string{"type": "order.awaiting_verification", "order_id": orderID.String()}
		go s.notifier.NotifyTenantStaff(context.Background(), tenantID.String(), "", "Perlu verifikasi", body, data)
	}

	return PaymentCheckoutRes{
		Amount:       order.BalanceDue,
		Currency:     "IDR",
		SalesOrderID: orderID.String(),
		DisplayLabel: "Pelunasan",
		MethodCode:   method.Code,
		MethodLabel:  method.DisplayName,
		Status:       attemptStatus,
		Instructions: method.Instructions,
		Reference:    reference,
		ProofUpload:  true,
	}, nil
}

func (s *Service) VerifyManualPayment(ctx context.Context, tenantID, attemptID uuid.UUID, approve bool, notes string) error {
	return s.verifyManualPayment(ctx, tenantID, attemptID, approve, notes, false, "")
}

func (s *Service) verifyManualPayment(ctx context.Context, tenantID, attemptID uuid.UUID, approve bool, notes string, platform bool, actor string) error {
	attempt, err := s.repo.GetPaymentAttempt(ctx, attemptID, tenantID)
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

	// Order terkait - dipakai untuk guard "sudah lunas" & penutupan bon menu.
	order, _ := s.repo.GetByID(ctx, tenantID, attempt.SalesOrderID)

	adminNote := strings.TrimSpace(notes)
	// Guard anti dobel: bila order sudah lunas dari jalur lain (mis. tunai kasir)
	// saat attempt ini masih menggantung, jangan terapkan pembayaran lagi -
	// cukup batalkan attempt basi ini.
	if approve && order != nil && order.BalanceDue <= 0 {
		staleNote := strings.TrimSpace(adminNote + " (order sudah lunas dari pembayaran lain)")
		if err := s.repo.MarkPaymentAttemptStatus(ctx, attempt.ID, "cancelled", nil, &staleNote); err != nil {
			return err
		}
		s.notifyOrderChange(ctx, tenantID, attempt.SalesOrderID, "payment.manual.verified", map[string]any{
			"attempt_id": attempt.ID.String(),
			"flow":       "direct_sale",
			"stale":      true,
		})
		return nil
	}
	if !approve {
		var meta map[string]any
		_ = json.Unmarshal(attempt.Metadata, &meta)
		if meta == nil {
			meta = map[string]any{}
		}
		previousPaymentStatus := getMetadataString(meta, "previous_payment_status", "pending")
		previousOrderStatus := getMetadataString(meta, "previous_order_status", "pending_payment")
		previousPaidAmount := getMetadataFloat(meta, "previous_paid_amount")
		previousBalanceDue := getMetadataFloat(meta, "previous_balance_due")
		if err := s.repo.RestoreOrderPaymentStatus(ctx, attempt.SalesOrderID, previousPaymentStatus, previousPaidAmount, previousBalanceDue, previousOrderStatus); err != nil {
			return err
		}
		if err := s.repo.MarkPaymentAttemptStatus(ctx, attempt.ID, "rejected", nil, &adminNote); err != nil {
			return err
		}
		if platform {
			if err := s.repo.MarkPaymentAttemptPlatformReviewed(ctx, attempt.ID, actor, "cancelled"); err != nil {
				return err
			}
		}
		s.recordEvent(ctx, tenantID, attempt.SalesOrderID, "payment_rejected", "Pembayaran ditolak", attempt.Amount, attempt.MethodCode)
		s.notifyOrderChange(ctx, tenantID, attempt.SalesOrderID, "payment.rejected", map[string]any{
			"attempt_id": attempt.ID.String(),
			"flow":       "direct_sale",
		})
		// Kabari customer: pembayarannya ditolak → perlu ajukan ulang / bayar lagi.
		if s.custNotifier != nil && order != nil && order.CustomerID != nil {
			body := "Pembayaran pesananmu ditolak. Cek detail lalu ajukan pembayaran ulang."
			if adminNote != "" {
				body = "Pembayaran ditolak: " + adminNote
			}
			go s.custNotifier.NotifyCustomer(context.Background(), *order.CustomerID,
				"order_payment_rejected", "Pembayaran ditolak", body, map[string]string{
					"order_id": attempt.SalesOrderID.String(),
					"type":     "order",
				})
		}
		return nil
	}

	if err := s.repo.ApplyManualSettlementPayment(ctx, attempt.SalesOrderID, attempt.MethodCode, false); err != nil {
		return err
	}
	if err := s.repo.MarkPaymentAttemptStatus(ctx, attempt.ID, "verified", nil, &adminNote); err != nil {
		return err
	}
	if platform {
		if err := s.repo.MarkPaymentAttemptPlatformReviewed(ctx, attempt.ID, actor, "available"); err != nil {
			return err
		}
	}
	s.recordEvent(ctx, tenantID, attempt.SalesOrderID, "payment", "Pembayaran terverifikasi", attempt.Amount, attempt.MethodCode)
	s.notifyOrderChange(ctx, tenantID, attempt.SalesOrderID, "payment.manual.verified", map[string]any{
		"attempt_id": attempt.ID.String(),
		"flow":       "direct_sale",
	})
	// Kabari customer: pembayaran diterima → pesanan mulai disiapkan.
	if s.custNotifier != nil && order != nil && order.CustomerID != nil {
		go s.custNotifier.NotifyCustomer(context.Background(), *order.CustomerID,
			"order_payment_verified", "Pembayaran diterima", "Pembayaran pesananmu diterima. Pesanan segera disiapkan.",
			map[string]string{"order_id": attempt.SalesOrderID.String(), "type": "order"})
	}
	// Konsisten dgn jalur tunai & auto-verify kasir: verifikasi lunas menutup bon
	// order menu (ApplyManualSettlementPayment sudah set 'completed' di DB), jadi
	// catat "closed" & emit order.completed agar POS lane/dashboard membuang order
	// dari daftar aktif dan timeline lengkap.
	if order != nil && order.OrderKind == "menu" {
		s.recordEvent(ctx, tenantID, attempt.SalesOrderID, "closed", "Bon ditutup", 0, "")
		s.notifyOrderChange(ctx, tenantID, attempt.SalesOrderID, "order.completed", map[string]any{
			"flow": "direct_sale",
		})
		s.syncCustomerVisit(ctx, order)
	}
	return nil
}

// WithdrawCustomerManualPayment membatalkan pengajuan pembayaran manual yang
// masih menunggu verifikasi, atas permintaan customer sendiri. Status order
// dikembalikan ke kondisi sebelum pengajuan (dari metadata attempt) sehingga
// order kembali bisa dibayar. Guard: order milik customer & ada attempt pending.
func (s *Service) WithdrawCustomerManualPayment(ctx context.Context, tenantID *uuid.UUID, orderID, customerID uuid.UUID) error {
	var (
		order *Order
		err   error
	)
	if tenantID != nil && *tenantID != uuid.Nil {
		order, err = s.repo.GetByCustomer(ctx, *tenantID, customerID, orderID)
	} else {
		order, err = s.repo.GetByCustomerGlobal(ctx, customerID, orderID)
	}
	if err != nil || order == nil {
		return errors.New("sales order not found")
	}
	attempt, err := s.repo.GetPendingManualAttempt(ctx, orderID)
	if err != nil {
		return err
	}
	if attempt == nil {
		return errors.New("tidak ada pengajuan pembayaran yang bisa dibatalkan")
	}
	var meta map[string]any
	_ = json.Unmarshal(attempt.Metadata, &meta)
	if meta == nil {
		meta = map[string]any{}
	}
	previousPaymentStatus := getMetadataString(meta, "previous_payment_status", "pending")
	previousOrderStatus := getMetadataString(meta, "previous_order_status", "pending_payment")
	previousPaidAmount := getMetadataFloat(meta, "previous_paid_amount")
	previousBalanceDue := getMetadataFloat(meta, "previous_balance_due")
	if err := s.repo.RestoreOrderPaymentStatus(ctx, order.ID, previousPaymentStatus, previousPaidAmount, previousBalanceDue, previousOrderStatus); err != nil {
		return err
	}
	note := "Dibatalkan oleh customer"
	if err := s.repo.MarkPaymentAttemptStatus(ctx, attempt.ID, "cancelled", nil, &note); err != nil {
		return err
	}
	s.recordEvent(ctx, order.TenantID, order.ID, "payment_cancelled", "Pengajuan pembayaran ditarik customer", attempt.Amount, attempt.MethodCode)
	s.notifyOrderChange(ctx, order.TenantID, order.ID, "payment.rejected", map[string]any{
		"attempt_id": attempt.ID.String(),
		"flow":       "direct_sale",
		"withdrawn":  true,
	})
	return nil
}

func (s *Service) SettleCash(ctx context.Context, tenantID, orderID uuid.UUID, input CashSettleInput) error {
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return errors.New("sales order not found")
	}
	if len(order.Items) == 0 {
		return errors.New("sales order belum punya item")
	}
	if order.Status == "completed" || order.Status == "cancelled" {
		return errors.New("sales order sudah ditutup")
	}
	if err := s.repo.SettleCash(ctx, tenantID, orderID, normalizePaymentMethod(input.PaymentMethod), strings.TrimSpace(input.Notes), input.KeepOpen); err != nil {
		return err
	}
	// Order lunas tunai di kasir → batalkan attempt manual customer yang masih
	// menunggu verifikasi agar tak diverifikasi ganda (best-effort).
	_ = s.repo.VoidPendingManualAttempts(ctx, orderID, uuid.Nil, "Dibatalkan otomatis: pesanan dibayar tunai di kasir")
	s.notifyOrderChange(ctx, tenantID, orderID, "payment.cash.settled", map[string]any{
		"flow": "direct_sale",
	})
	s.recordEvent(ctx, tenantID, orderID, "payment", "Pembayaran tunai diterima", int64(order.BalanceDue), normalizePaymentMethod(input.PaymentMethod))
	// Walk-in tunai langsung tertutup di SettleCash (lihat repo). Emit
	// order.completed agar POS feed & dashboard membuangnya dari daftar aktif.
	// Prabayar (keepOpen) tidak menutup bon → jangan emit completed. Self-order
	// yang dibayar sebelum 'ready' berhenti di 'paid' - penutupan menyusul saat
	// penyiapan mencapai 'ready'. Cek status aktual sebelum emit.
	if !input.KeepOpen {
		if closed, _ := s.repo.GetByID(ctx, tenantID, orderID); closed != nil && closed.Status == "completed" {
			s.recordEvent(ctx, tenantID, orderID, "closed", "Bon ditutup", 0, "")
			s.notifyOrderChange(ctx, tenantID, orderID, "order.completed", map[string]any{
				"flow": "direct_sale",
			})
			s.syncCustomerVisit(ctx, order)
		}
	}
	return nil
}

// syncCustomerVisit menambah statistik CRM (kunjungan + belanja) SEKALI saat
// order POS selesai (lunas & bon ditutup) - analog hook booking "completed".
// Best-effort & hanya untuk order yang tertaut pelanggan; transisi "completed"
// bersifat sekali per order sehingga tak terjadi hitung ganda.
func (s *Service) syncCustomerVisit(ctx context.Context, order *Order) {
	if s.customerSvc == nil || order == nil || order.CustomerID == nil {
		return
	}
	_ = s.customerSvc.SyncStats(ctx, *order.CustomerID, int64(order.GrandTotal))
}

func (s *Service) Close(ctx context.Context, tenantID, orderID uuid.UUID) error {
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return errors.New("sales order not found")
	}
	if order.BalanceDue > 0 {
		return errors.New("sales order masih punya sisa tagihan")
	}
	if order.Status == "completed" {
		return nil
	}
	if err := s.repo.Close(ctx, tenantID, orderID); err != nil {
		return err
	}
	// Self-order: menutup bon = pesanan sudah diantar (meja) / diambil.
	desc := "Bon ditutup"
	switch order.Channel {
	case "dinein":
		desc = "Pesanan sudah diantar"
	case "takeaway":
		desc = "Pesanan sudah diambil"
	}
	s.recordEvent(ctx, tenantID, orderID, "closed", desc, 0, "")
	s.notifyOrderChange(ctx, tenantID, orderID, "order.completed", map[string]any{
		"flow": "direct_sale",
	})
	if desc != "Bon ditutup" && s.custNotifier != nil && order.CustomerID != nil {
		go s.custNotifier.NotifyCustomer(context.Background(), *order.CustomerID,
			"order_completed", desc, "Terima kasih sudah memesan. Selamat menikmati!",
			map[string]string{"order_id": orderID.String(), "type": "order"})
	}
	s.syncCustomerVisit(ctx, order)
	return nil
}

func (s *Service) Cancel(ctx context.Context, tenantID, orderID uuid.UUID) error {
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return errors.New("sales order not found")
	}
	if order.Status == "cancelled" {
		return nil
	}
	if order.Status != "open" && order.Status != "pending_payment" {
		return errors.New("hanya order yang belum terbayar bisa dibatalkan")
	}
	// Sudah ada pembayaran (mis. bayar di muka, bon tetap terbuka) → wajib lewat
	// "Batalkan & refund" agar uang yg dikembalikan tercatat.
	if order.PaidAmount > 0.5 {
		return errors.New("pesanan sudah dibayar Rp" + formatThousands(order.PaidAmount) + ", gunakan Batalkan & refund")
	}
	if err := s.repo.Cancel(ctx, tenantID, orderID); err != nil {
		return err
	}
	s.recordEvent(ctx, tenantID, orderID, "cancelled", "Pesanan dibatalkan", 0, "")
	s.notifyOrderChange(ctx, tenantID, orderID, "order.cancelled", map[string]any{
		"flow": "direct_sale",
	})
	return nil
}

// Refund mencatat uang yg dikembalikan tenant ke pelanggan (tunai/transfer
// manual - QiosPay tak punya API refund). Cancel=true → sekaligus batalkan
// pesanan (wajib refund penuh). Berlaku juga utk pesanan lunas (paid/completed).
func (s *Service) Refund(ctx context.Context, tenantID, orderID uuid.UUID, in RefundInput) error {
	in.Method = strings.TrimSpace(strings.ToLower(in.Method))
	if in.Method != "cash" && in.Method != "transfer" {
		return errors.New("cara pengembalian tidak valid (tunai/transfer)")
	}
	in.Reason = strings.TrimSpace(in.Reason)
	if in.Reason == "" {
		return errors.New("alasan refund wajib diisi")
	}
	if err := s.repo.Refund(ctx, tenantID, orderID, in); err != nil {
		return err
	}
	how := map[string]string{"cash": "tunai", "transfer": "transfer"}[in.Method]
	desc := fmt.Sprintf("Refund Rp%s (%s) · %s", formatThousands(in.Amount), how, in.Reason)
	s.recordEvent(ctx, tenantID, orderID, "refunded", desc, int64(in.Amount), in.Method)
	if in.Cancel {
		s.recordEvent(ctx, tenantID, orderID, "cancelled", "Pesanan dibatalkan", 0, "")
		s.notifyOrderChange(ctx, tenantID, orderID, "order.cancelled", map[string]any{"flow": "direct_sale"})
	} else {
		s.notifyOrderChange(ctx, tenantID, orderID, "order.updated", map[string]any{"flow": "direct_sale"})
	}
	return nil
}

// SoftDelete menghapus order dari laporan/daftar (soft-delete). Berlaku untuk
// status apa pun (termasuk selesai). Mencatat event audit.
func (s *Service) SoftDelete(ctx context.Context, tenantID, orderID uuid.UUID, reason, deletedBy string) error {
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return errors.New("sales order not found")
	}
	if order.DeletedAt != nil {
		return nil // sudah terhapus
	}
	s.recordEvent(ctx, tenantID, orderID, "deleted", "Pesanan dihapus dari laporan", 0, reason)
	// Log ke audit umum (Log Aktivitas) - hapus order = aksi sensitif (menyangkut
	// uang & laporan). Melengkapi layar "Transaksi Dihapus" (detail nominal).
	var actor *uuid.UUID
	if id, perr := uuid.Parse(deletedBy); perr == nil {
		actor = &id
	}
	s.repo.LogAudit(ctx, tenantID, actor, "pos_order_deleted", "sales_order", &orderID, map[string]any{
		"order_number": order.OrderNumber,
		"amount":       order.PaidAmount,
		"reason":       reason,
	})
	return s.repo.SoftDelete(ctx, tenantID, orderID, reason, deletedBy)
}

// CancelForCustomer membatalkan self-order milik customer dari aplikasi.
// Guard: order milik customer ybs, self-order (dinein/takeaway), penyiapan masih
// "placed" (dapur belum mulai) & belum terbayar. Setelah preparing tak bisa lagi
// dibatalkan sendiri - customer harus bicara ke kasir.
func (s *Service) CancelForCustomer(ctx context.Context, tenantID *uuid.UUID, orderID, customerID uuid.UUID) error {
	var (
		order *Order
		err   error
	)
	if tenantID != nil && *tenantID != uuid.Nil {
		order, err = s.repo.GetByCustomer(ctx, *tenantID, customerID, orderID)
	} else {
		order, err = s.repo.GetByCustomerGlobal(ctx, customerID, orderID)
	}
	if err != nil || order == nil {
		return errors.New("sales order not found")
	}
	if order.Channel != "dinein" && order.Channel != "takeaway" {
		return errors.New("hanya pesanan self-order yang bisa dibatalkan dari aplikasi")
	}
	if order.FulfillmentStatus != FulfillmentPlaced {
		return errors.New("pesanan sudah mulai disiapkan, hubungi kasir untuk membatalkan")
	}
	if order.Status != "open" && order.Status != "pending_payment" {
		return errors.New("hanya pesanan yang belum terbayar bisa dibatalkan")
	}
	if err := s.repo.Cancel(ctx, order.TenantID, orderID); err != nil {
		return err
	}
	s.recordEvent(ctx, order.TenantID, orderID, "cancelled", "Pesanan dibatalkan customer", 0, "")
	s.notifyOrderChange(ctx, order.TenantID, orderID, "order.cancelled", map[string]any{
		"flow": order.Channel,
	})
	// Alert staff: customer membatalkan pesanannya (best-effort inbox + push).
	if s.notifier != nil {
		body := fmt.Sprintf("%s dibatalkan oleh customer.", order.OrderNumber)
		data := map[string]string{"type": "order.cancelled", "order_id": orderID.String()}
		go s.notifier.NotifyTenantStaff(context.Background(), order.TenantID.String(), "", "Pesanan dibatalkan", body, data)
	}
	return nil
}

// Status penyiapan (fulfillment) self-order menu - terpisah dari status bayar.
const (
	FulfillmentPlaced    = "placed"    // Diterima (default saat order masuk)
	FulfillmentPreparing = "preparing" // Sedang disiapkan dapur
	FulfillmentReady     = "ready"     // Siap diambil/diantar
)

var fulfillmentLabels = map[string]string{
	FulfillmentPlaced:    "Diterima",
	FulfillmentPreparing: "Disiapkan",
	FulfillmentReady:     "Siap",
}

// FulfillmentAwaitingPayment adalah state TURUNAN (tidak disimpan) untuk
// self-order tenant "bayar di depan" (pay_first) yang belum menerima
// pembayaran: order ditahan dari antrean dapur sampai pembayaran tercatat.
// Dihitung dari timing tenant + status bayar, lalu diproyeksikan ke tampilan
// staff (POS lane & detail). Sengaja TIDAK masuk fulfillmentLabels agar tak
// bisa disetel manual lewat SetFulfillmentStatus.
const FulfillmentAwaitingPayment = "awaiting_payment"

func validFulfillmentStatus(s string) bool {
	_, ok := fulfillmentLabels[s]
	return ok
}

// paymentStarted true bila order sudah menerima pembayaran (penuh/sebagian) -
// lewat jalur mana pun (kasir tunai, settle manual, gateway). Dipakai sebagai
// gerbang tunggal agar tak bergantung pada state tersimpan yang bisa nyangkut.
func paymentStarted(o *Order) bool {
	ps := strings.ToLower(strings.TrimSpace(o.PaymentStatus))
	return o.PaidAmount > 0 || ps == "settled" || ps == "paid" || ps == "partial_paid"
}

// isHeldForPayment true bila self-order harus ditahan dari dapur: channel
// dine-in/takeaway, tenant pay_first, dapur belum mulai (masih 'placed'), dan
// pembayaran belum masuk.
func isHeldForPayment(o *Order, timing string) bool {
	if o == nil {
		return false
	}
	if o.Channel != "dinein" && o.Channel != "takeaway" {
		return false
	}
	if strings.ToLower(strings.TrimSpace(timing)) != "pay_first" {
		return false
	}
	if o.FulfillmentStatus != FulfillmentPlaced {
		return false
	}
	return !paymentStarted(o)
}

// projectAwaitingForStaff memproyeksikan state turunan 'awaiting_payment' ke
// FulfillmentStatus order UNTUK TAMPILAN staff (POS detail). Tidak dipakai oleh
// mesin transisi (SetFulfillmentStatus memakai GetByID mentah). Juga mengisi
// SelfOrderPaymentTiming agar klien tahu konteksnya.
func (s *Service) projectAwaitingForStaff(ctx context.Context, o *Order) {
	if o == nil || (o.Channel != "dinein" && o.Channel != "takeaway") {
		return
	}
	timing, err := s.repo.GetSelfOrderPaymentTiming(ctx, o.TenantID)
	if err != nil {
		return
	}
	o.SelfOrderPaymentTiming = timing
	if isHeldForPayment(o, timing) {
		o.FulfillmentStatus = FulfillmentAwaitingPayment
	}
}

// GetByIDForStaff = GetByID + proyeksi 'awaiting_payment' untuk tampilan staff.
// Memakai s.GetByID (bukan repo.GetByID) agar PaymentAttempts & PaymentMethods
// ikut ter-hydrate - tanpa ini detail staff tak menampilkan bukti pembayaran
// yang customer ajukan (tak bisa diverifikasi dari layar kasir).
func (s *Service) GetByIDForStaff(ctx context.Context, tenantID, orderID uuid.UUID) (*Order, error) {
	order, err := s.GetByID(ctx, tenantID, orderID)
	if err != nil {
		return nil, err
	}
	s.projectAwaitingForStaff(ctx, order)
	return order, nil
}

// SetFulfillmentStatus mengubah progres penyiapan order self-order (dine-in/
// takeaway). Kasir/dapur yang menggeser; customer melihatnya live lewat realtime.
// Hanya untuk order menu dari customer & belum selesai/batal.
func (s *Service) SetFulfillmentStatus(ctx context.Context, tenantID, orderID uuid.UUID, next string) (*Order, error) {
	if !validFulfillmentStatus(next) {
		return nil, errors.New("status penyiapan tidak valid")
	}
	order, err := s.repo.GetByID(ctx, tenantID, orderID)
	if err != nil || order == nil {
		return nil, errors.New("sales order not found")
	}
	if order.Channel != "dinein" && order.Channel != "takeaway" {
		return nil, errors.New("status penyiapan hanya untuk pesanan self-order")
	}
	if order.Status == "cancelled" || order.Status == "completed" {
		return nil, errors.New("pesanan sudah selesai/dibatalkan")
	}
	// Guard "bayar di depan": tenant pay_first menahan penyiapan sampai
	// pembayaran tercatat. Dikunci ke status bayar (bukan flag tersimpan) agar
	// begitu pembayaran masuk lewat jalur mana pun, penyiapan langsung boleh.
	if next == FulfillmentPreparing || next == FulfillmentReady {
		timing, _ := s.repo.GetSelfOrderPaymentTiming(ctx, tenantID)
		if isHeldForPayment(order, timing) {
			return nil, errors.New("selesaikan pembayaran dulu sebelum menyiapkan pesanan (kebijakan bayar di depan)")
		}
	}
	if order.FulfillmentStatus == next {
		return order, nil // idempoten
	}
	if err := s.repo.UpdateFulfillmentStatus(ctx, tenantID, orderID, next); err != nil {
		return nil, err
	}
	s.recordEvent(ctx, tenantID, orderID, "fulfillment", "Penyiapan: "+fulfillmentLabels[next], 0, "")
	// Realtime → kartu POS lane & detail customer auto-refresh (infra sudah ada).
	s.notifyOrderChange(ctx, tenantID, orderID, "order.fulfillment", map[string]any{
		"fulfillment_status": next,
	})

	// Saat pesanan 'siap': JANGAN auto-tutup bon. 'Siap' adalah state istirahat
	// (siap diambil/diantar) agar customer sempat melihat "tunjukkan ke kasir /
	// ambil pesanan" dan staff menyerahkannya. Penutupan bon dilakukan eksplisit
	// oleh staff (Close/"Bayar & tutup") saat sudah diserahkan - atau lewat
	// SettleCash untuk order yang belum lunas. Dulu ready+lunas langsung completed
	// sehingga state "Siap" hilang seketika.
	if next == FulfillmentReady && s.custNotifier != nil && order.CustomerID != nil {
		// Sadar-status bayar: pay_later (belum lunas) → "bayar & ambil";
		// pay_first / sudah lunas → cukup "ambil".
		var body string
		switch {
		case order.Channel == "dinein":
			body = "Pesananmu siap diantar/diambil. Cek detail pesanan."
		case !orderIsSettled(order):
			body = "Pesananmu siap. Tunjukkan ke kasir untuk bayar & ambil."
		default:
			body = "Pesananmu siap. Tunjukkan pesanan ini ke kasir untuk ambil."
		}
		go s.custNotifier.NotifyCustomer(context.Background(), *order.CustomerID,
			"order_ready", "Pesanan siap", body,
			map[string]string{"order_id": orderID.String(), "type": "order"})
	}
	return s.GetByID(ctx, tenantID, orderID)
}

// orderIsSettled true bila pembayaran order sudah lunas (tidak ada sisa tagihan).
func orderIsSettled(o *Order) bool {
	if o == nil {
		return false
	}
	ps := strings.ToLower(strings.TrimSpace(o.PaymentStatus))
	return o.BalanceDue <= 0 && (ps == "settled" || ps == "paid")
}

func (s *Service) prepareOrderItem(ctx context.Context, tenantID, orderID uuid.UUID, input AddItemInput) (*OrderItem, error) {
	quantity := input.Quantity
	if quantity <= 0 {
		quantity = 1
	}

	itemName := strings.TrimSpace(input.ItemName)
	itemType := normalizeItemType(input.ItemType)
	unitPrice := input.UnitPrice
	var resourceItemID *uuid.UUID
	metadata := json.RawMessage("{}")

	if raw := strings.TrimSpace(input.ResourceItemID); raw != "" {
		parsed, err := uuid.Parse(raw)
		if err != nil {
			return nil, errors.New("resource_item_id invalid")
		}
		snapshot, err := s.repo.GetResourceItemSnapshot(ctx, tenantID, parsed)
		if err != nil {
			return nil, errors.New("resource item tidak ditemukan")
		}
		resourceItemID = snapshot.ResourceItemID
		if itemName == "" {
			itemName = snapshot.ItemName
		}
		if strings.TrimSpace(input.ItemType) == "" {
			itemType = normalizeItemType(snapshot.ItemType)
		}
		if unitPrice <= 0 {
			unitPrice = snapshot.UnitPrice
		}
		if snapshot.Metadata != nil {
			metadata = *snapshot.Metadata
		}
	}

	if itemName == "" {
		return nil, errors.New("item_name wajib diisi")
	}
	if unitPrice < 0 {
		return nil, errors.New("unit_price tidak valid")
	}

	// Tautan ke katalog fnb (untuk hook stok). Diisi pada order menu.
	var fnbItemID *uuid.UUID
	if input.Metadata != nil {
		metadata = *input.Metadata
	}
	if raw := strings.TrimSpace(input.FnbItemID); raw != "" {
		if parsed, err := uuid.Parse(raw); err == nil {
			fnbItemID = &parsed
			// Opsi menu (Wadah/Cup dst.): bila menu punya grup opsi, harga baris =
			// harga katalog + tambahan pilihan - dihitung server, bukan klien.
			if input.Metadata == nil {
				if snap, err := s.repo.GetTenantFnbItem(ctx, tenantID, parsed); err == nil {
					price, meta, err := s.resolveFnbOptions(ctx, tenantID, parsed, snap.Price, input.ChoiceIDs)
					if err != nil {
						return nil, err
					}
					if meta != nil {
						unitPrice = price
						metadata = *meta
					}
				}
			}
			// Pre-check stok (blokir bila tenant larang stok minus).
			if err := s.repo.CheckStock(ctx, tenantID, parsed, float64(quantity)); err != nil {
				return nil, err
			}
		}
	}

	now := time.Now()
	return &OrderItem{
		ID:             uuid.New(),
		SalesOrderID:   orderID,
		ResourceItemID: resourceItemID,
		FnbItemID:      fnbItemID,
		ItemName:       itemName,
		ItemType:       itemType,
		Quantity:       quantity,
		UnitPrice:      unitPrice,
		Subtotal:       unitPrice * float64(quantity),
		Metadata:       &metadata,
		CreatedAt:      now,
		UpdatedAt:      now,
	}, nil
}

func generateOrderNumber(now time.Time) string {
	return fmt.Sprintf("SO-%s-%s", now.Format("20060102"), strings.ToUpper(uuid.NewString()[:6]))
}

func buildReferenceCode(prefix string) string {
	return fmt.Sprintf("%s-%s", prefix, strings.ToUpper(uuid.NewString()[:8]))
}

func normalizePaymentMethod(value string) string {
	return strings.ToLower(strings.TrimSpace(value))
}

func normalizeItemType(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return "fnb"
	}
	return value
}

func maxFloat(value float64, minimum float64) float64 {
	if value < minimum {
		return minimum
	}
	return value
}

// recordEvent mencatat satu entri timeline. Best-effort: kegagalan mencatat
// tidak boleh menggagalkan operasi utama (bayar/tutup/dsb.).
func (s *Service) recordEvent(ctx context.Context, tenantID, orderID uuid.UUID, eventType, description string, amount int64, methodCode string) {
	actor := actorFrom(ctx)
	_ = s.repo.CreateEvent(ctx, OrderEvent{
		ActorType:    actor.Type,
		ActorUserID:  actor.UserID,
		ActorName:    s.repo.actorName(ctx, tenantID, actor.UserID, actor.CustomerID),
		ID:           uuid.New(),
		SalesOrderID: orderID,
		TenantID:     tenantID,
		EventType:    eventType,
		Description:  description,
		Amount:       amount,
		MethodCode:   methodCode,
		CreatedAt:    time.Now().UTC(),
	})
}

// notifyOrderChange menyegarkan realtime + (untuk event "created") push staff.
// [excludePushOwner] opsional: id pemilik device-token pelaku (accountID/userID)
// yang TIDAK ingin dipush balik - mis. kasir yang membuat order. Kosongkan untuk
// perilaku default (kecualikan created_by_user_id order).
func (s *Service) notifyOrderChange(ctx context.Context, tenantID, orderID uuid.UUID, eventType string, meta map[string]any, excludePushOwner ...string) {
	order, err := s.GetByID(ctx, tenantID, orderID)
	if err != nil || order == nil {
		return
	}
	s.emitOrderRealtime(eventType, order, meta, excludePushOwner...)
}

func (s *Service) emitOrderRealtime(eventType string, order *Order, meta map[string]any, excludePushOwner ...string) {
	if order == nil {
		return
	}
	if s.customerSvc != nil && order.CustomerID != nil {
		s.customerSvc.InvalidatePortalCache(context.Background(), *order.CustomerID)
	}
	if s.realtime == nil {
		return
	}

	event := platformrealtime.NewEvent(eventType)
	event.TenantID = order.TenantID.String()
	event.EntityType = "order"
	event.EntityID = order.ID.String()
	event.Summary = map[string]any{
		"status":         order.Status,
		"payment_status": order.PaymentStatus,
		"resource_name":  order.ResourceName,
		"grand_total":    order.GrandTotal,
		"paid_amount":    order.PaidAmount,
		"balance_due":    order.BalanceDue,
	}
	event.Refs = map[string]any{
		"order_id": order.ID.String(),
	}
	if order.CustomerID != nil {
		event.Refs["customer_id"] = order.CustomerID.String()
	}
	if len(meta) > 0 {
		event.Meta = meta
	}

	tenantID := order.TenantID.String()
	_ = s.realtime.Publish(platformrealtime.TenantOrdersChannel(tenantID), event)
	_ = s.realtime.Publish(platformrealtime.TenantDashboardChannel(tenantID), event)

	if order.CustomerID != nil {
		customerID := order.CustomerID.String()
		_ = s.realtime.Publish(platformrealtime.CustomerOrdersChannel(customerID), event)
		_ = s.realtime.Publish(platformrealtime.CustomerOrderChannel(customerID, order.ID.String()), event)
	}

	// Push "pesanan masuk" ke staff tenant untuk order BARU (best-effort, async).
	// Kecualikan pelaku (kasir yang membuat) agar tak menotifikasi diri sendiri.
	//
	// HANYA untuk self-order customer (order.created). Order bikinan KASIR
	// (order.menu.created) TIDAK memicu push: order itu dibuat di konter oleh
	// staf sendiri - sering lazy (saat cek promo/reward/buka bon) sebelum benar2
	// dikomit - jadi push "Pesanan baru" prematur & bising. Order kasir tetap
	// tampil di POS lane lewat realtime publish di atas.
	if s.notifier != nil && eventType == "order.created" {
		title := "Pesanan baru"
		body := order.ResourceName
		if body == "" {
			// Order menu (dine-in/takeaway) tak punya ResourceName → pakai konteks
			// meja agar staff langsung tahu tujuan pesanan.
			switch {
			case strings.TrimSpace(order.TableLabel) != "":
				body = order.TableLabel
			case order.Channel == "takeaway":
				body = "Bawa pulang"
			default:
				body = "Ada pesanan baru masuk."
			}
		}
		if order.GrandTotal > 0 {
			body = fmt.Sprintf("%s · Rp%.0f", body, order.GrandTotal)
		}
		// Utamakan id pelaku eksplisit (pemilik device-token: accountID/userID);
		// jatuh ke created_by_user_id bila tak diberikan. created_by_user_id saja
		// tak cukup untuk sesi account-first (token terdaftar atas accountID).
		exclude := ""
		if len(excludePushOwner) > 0 && strings.TrimSpace(excludePushOwner[0]) != "" {
			exclude = strings.TrimSpace(excludePushOwner[0])
		} else if order.CreatedByUserID != nil {
			exclude = order.CreatedByUserID.String()
		}
		data := map[string]string{"type": eventType, "order_id": order.ID.String()}
		go s.notifier.NotifyTenantStaff(context.Background(), tenantID, exclude, title, body, data)
	}
}

// ListPaymentMethods mengembalikan metode bayar tenant tanpa perlu membuat
// order lebih dulu - dipakai kasir mobile agar order hanya dibuat saat bayar.
func (s *Service) ListPaymentMethods(ctx context.Context, tenantID uuid.UUID) ([]OrderPaymentMethod, error) {
	methods, err := s.listTenantPaymentMethods(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	// QRIS otomatis Bookinaja Pay juga bisa di kasir: QR dinamis tampil di layar
	// kasir, lunas lewat webhook (POST /sales-orders/:id/payment-checkout).
	if bpay.ReadyFor(ctx, s.db, tenantID, bpay.ChannelKasir) {
		methods = append([]OrderPaymentMethod{{
			Code: bpay.Method, DisplayName: "QRIS otomatis", Category: "gateway",
			VerificationType: "auto", Channel: "offline", Provider: "midtrans",
			Instructions: "Tampilkan QR ke pelanggan. Lunas tercatat otomatis setelah dibayar.",
			IsActive:     true, SortOrder: -1, Metadata: JSONB(`{"kasir_auto":true}`),
		}}, methods...)
	}
	return methods, nil
}

func (s *Service) listTenantPaymentMethods(ctx context.Context, tenantID uuid.UUID) ([]OrderPaymentMethod, error) {
	items, err := s.billingRepo.ListTenantPaymentMethods(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	result := make([]OrderPaymentMethod, 0, len(items))
	for _, item := range items {
		result = append(result, OrderPaymentMethod{
			Code:             item.Code,
			DisplayName:      item.DisplayName,
			Category:         item.Category,
			VerificationType: item.VerificationType,
			Channel:          item.Channel,
			Provider:         item.Provider,
			Instructions:     item.Instructions,
			IsActive:         item.IsActive,
			SortOrder:        item.SortOrder,
			Metadata:         JSONB(item.Metadata),
		})
	}
	return result, nil
}

// injectBookinajaManagedAssetMeta menyisipkan aset QRIS Bookinaja platform-managed
// (gambar QR + nama merchant) ke metadata metode bookinaja_qris_static sebelum
// dikirim ke customer. Idempoten; tak menimpa nilai yang sudah ada.

func mustJSON(v any) JSONB {
	b, _ := json.Marshal(v)
	return JSONB(b)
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

func roundCurrencyAmount(value float64) int64 {
	return int64(math.Round(value))
}

// resolveFnbOptions → harga baris & snapshot opsi utk menu ber-grup opsi.
// Tanpa grup yg berlaku & tanpa pilihan → (base, nil, nil): baris biasa.
func (s *Service) resolveFnbOptions(ctx context.Context, tenantID, itemID uuid.UUID, base float64, choiceIDs []string) (float64, *json.RawMessage, error) {
	groups, err := fnboption.ForItem(ctx, s.repo.db, tenantID, itemID)
	if err != nil {
		return base, nil, errors.New("gagal memuat opsi menu")
	}
	if len(groups) == 0 && len(choiceIDs) == 0 {
		return base, nil, nil
	}
	selected, delta, err := fnboption.Resolve(groups, choiceIDs)
	if err != nil {
		return base, nil, err
	}
	if len(selected) == 0 {
		return base, nil, nil
	}
	raw, err := json.Marshal(map[string]any{"options": selected})
	if err != nil {
		return base, nil, err
	}
	msg := json.RawMessage(raw)
	return base + delta, &msg, nil
}

func choiceIDsFromMetadata(raw *json.RawMessage) []string {
	if raw == nil {
		return nil
	}
	var m struct {
		Options []fnboption.Selected `json:"options"`
	}
	if json.Unmarshal(*raw, &m) != nil || len(m.Options) == 0 {
		return nil
	}
	out := make([]string, 0, len(m.Options))
	for _, o := range m.Options {
		out = append(out, o.ChoiceID)
	}
	return out
}

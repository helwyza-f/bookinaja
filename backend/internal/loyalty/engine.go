package loyalty

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"
)

// Engine = logika murni per-kind (tanpa DB). Mudah diuji. Satu switch per operasi.

// EarnEvent = peristiwa yang mungkin menghasilkan accrual.
type EarnEvent struct {
	Source string // "booking" | "sale"
	Amount int64  // nilai transaksi (rupiah), dipakai kind amount/points
}

// ---------------------------------------------------------------------------
// Config stamp
// ---------------------------------------------------------------------------

// StampConfig = skema config untuk kind=stamp.
type StampConfig struct {
	Target      int    `json:"target"`
	Trigger     string `json:"trigger"`       // "booking" | "sale" | "amount"
	MinAmount   int64  `json:"min_amount"`    // dipakai bila trigger=amount
	// BookingMinAmount: trigger=booking → 1 stempel per booking HANYA bila total
	// booking ≥ nilai ini (0 = semua booking). Bukan kelipatan.
	BookingMinAmount int64 `json:"booking_min_amount"`
	// MembersOnly: hanya pelanggan bertanda member (tenant_members aktif) yang
	// dapat stempel. Pendaftaran = admin menandai member di detail pelanggan.
	MembersOnly bool `json:"members_only"`
	RewardLabel string `json:"reward_label"`  // mis. "Gratis 1 jam"
	RewardValue int64  `json:"reward_value"`  // nilai rupiah hadiah → diskon saat tebus (0 = belum diset)
}

const (
	StampTriggerBooking = "booking"
	StampTriggerSale    = "sale"
	StampTriggerAmount  = "amount"
)

// ParseStampConfig membaca config stamp dengan default aman.
func ParseStampConfig(raw []byte) StampConfig {
	cfg := StampConfig{Target: 10, Trigger: StampTriggerBooking}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &cfg)
	}
	if cfg.Target <= 0 {
		cfg.Target = 10
	}
	switch cfg.Trigger {
	case StampTriggerBooking, StampTriggerSale, StampTriggerAmount:
	default:
		cfg.Trigger = StampTriggerBooking
	}
	if cfg.Trigger == StampTriggerAmount && cfg.MinAmount <= 0 {
		cfg.MinAmount = 50000
	}
	if cfg.RewardValue < 0 {
		cfg.RewardValue = 0
	}
	if cfg.BookingMinAmount < 0 {
		cfg.BookingMinAmount = 0
	}
	return cfg
}

// PointsConfig = skema config untuk kind=points. Earn: tiap kelipatan
// `earn_per_amount` rupiah memberi `earn_points` poin. Redeem (Fase 1b) di checkout.
type PointsConfig struct {
	EarnPerAmount   int64 `json:"earn_per_amount"`   // mis. 10000 (tiap Rp10.000)
	EarnPoints      int   `json:"earn_points"`       // mis. 1 poin
	RpPerPoint      int64 `json:"rp_per_point"`      // nilai tukar 1 poin (Rp) — dipakai Fase 1b
	MinRedeemPoints int64 `json:"min_redeem_points"` // minimal poin per penukaran (0 = bebas)
}

// ParsePointsConfig membaca config poin dengan default aman.
func ParsePointsConfig(raw []byte) PointsConfig {
	cfg := PointsConfig{EarnPerAmount: 10000, EarnPoints: 1, RpPerPoint: 100}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &cfg)
	}
	if cfg.EarnPerAmount <= 0 {
		cfg.EarnPerAmount = 10000
	}
	if cfg.EarnPoints <= 0 {
		cfg.EarnPoints = 1
	}
	if cfg.RpPerPoint < 0 {
		cfg.RpPerPoint = 0
	}
	if cfg.MinRedeemPoints < 0 {
		cfg.MinRedeemPoints = 0
	}
	return cfg
}

// ValidateConfig memastikan config valid untuk kind tsb (dipanggil saat upsert).
func ValidateConfig(kind string, raw []byte) error {
	switch kind {
	case KindStamp:
		cfg := ParseStampConfig(raw)
		if cfg.Target < 2 || cfg.Target > 100 {
			return fmt.Errorf("target stempel harus 2–100")
		}
		if strings.TrimSpace(cfg.RewardLabel) == "" {
			return fmt.Errorf("label hadiah wajib diisi")
		}
		return nil
	case KindPoints:
		cfg := ParsePointsConfig(raw)
		if cfg.EarnPerAmount < 1000 {
			return fmt.Errorf("nilai belanja per poin minimal Rp1.000")
		}
		if cfg.EarnPoints < 1 {
			return fmt.Errorf("poin per kelipatan minimal 1")
		}
		if cfg.RpPerPoint < 1 {
			return fmt.Errorf("nilai tukar minimal Rp1 per poin")
		}
		return nil
	default:
		// Kind belum diimplementasikan: ditolak di service (IsImplemented).
		return nil
	}
}

// ---------------------------------------------------------------------------
// Earn (accrual)
// ---------------------------------------------------------------------------

// Accrue menghitung delta accrual untuk sebuah event. ok=false bila event tak
// memenuhi syarat (tak ada accrual). Murni; tak menyentuh DB.
func Accrue(prog *Program, ev EarnEvent) (delta float64, unit string, ok bool) {
	switch prog.Kind {
	case KindStamp:
		cfg := ParseStampConfig(prog.Config)
		switch cfg.Trigger {
		case StampTriggerBooking:
			if ev.Source != "booking" {
				return 0, "", false
			}
			if cfg.BookingMinAmount > 0 && ev.Amount < cfg.BookingMinAmount {
				return 0, "", false
			}
			return 1, UnitStamp, true
		case StampTriggerSale:
			if ev.Source != "sale" {
				return 0, "", false
			}
			return 1, UnitStamp, true
		case StampTriggerAmount:
			if cfg.MinAmount <= 0 || ev.Amount < cfg.MinAmount {
				return 0, "", false
			}
			n := math.Floor(float64(ev.Amount) / float64(cfg.MinAmount))
			if n < 1 {
				return 0, "", false
			}
			return n, UnitStamp, true
		}
	case KindPoints:
		// Poin dari nilai transaksi (booking/sale lunas), apa pun sumbernya.
		cfg := ParsePointsConfig(prog.Config)
		if cfg.EarnPerAmount <= 0 || ev.Amount < cfg.EarnPerAmount {
			return 0, "", false
		}
		pts := math.Floor(float64(ev.Amount)/float64(cfg.EarnPerAmount)) * float64(cfg.EarnPoints)
		if pts < 1 {
			return 0, "", false
		}
		return pts, UnitPoint, true
	}
	return 0, "", false
}

// ---------------------------------------------------------------------------
// Redeem
// ---------------------------------------------------------------------------

// Redeemable melaporkan apakah kartu sudah bisa menebus hadiah sekarang.
func Redeemable(prog *Program, card *Card) bool {
	switch prog.Kind {
	case KindStamp:
		cfg := ParseStampConfig(prog.Config)
		return card.Counter >= float64(cfg.Target)
	}
	return false
}

// RedeemDelta mengembalikan perubahan counter saat menebus hadiah (negatif).
// ok=false bila belum layak tebus.
func RedeemDelta(prog *Program, card *Card) (delta float64, unit string, ok bool) {
	switch prog.Kind {
	case KindStamp:
		cfg := ParseStampConfig(prog.Config)
		if card.Counter < float64(cfg.Target) {
			return 0, "", false
		}
		return -float64(cfg.Target), UnitStamp, true
	}
	return 0, "", false
}

// PointsRedeem menghitung poin yang dipakai & diskon rupiah untuk permintaan
// tukar poin di checkout (Fase 1b). Murni; tak menyentuh DB. Aturan:
//   - tak melebihi saldo poin (balance)
//   - tak melebihi yang diminta (requestedPoints)
//   - diskon tak melebihi subtotal efektif (effectiveSubtotal) → poin dibatasi
//     ke floor(subtotal / rp_per_point) agar tak ada poin terbuang sia-sia
//
// ok=false bila tidak ada poin yang bisa ditukar (config/saldo/subtotal nol).
func PointsRedeem(cfg PointsConfig, balance float64, requestedPoints, effectiveSubtotal int64) (pointsUsed, rpDiscount int64, ok bool) {
	if cfg.RpPerPoint < 1 || effectiveSubtotal <= 0 {
		return 0, 0, false
	}
	bal := int64(math.Floor(balance))
	want := requestedPoints
	if want <= 0 || bal <= 0 {
		return 0, 0, false
	}
	if want > bal {
		want = bal
	}
	// Batasi agar diskon tak melewati tagihan (poin yang tak terpakai tak dipotong).
	maxByBill := effectiveSubtotal / cfg.RpPerPoint
	if want > maxByBill {
		want = maxByBill
	}
	if want <= 0 {
		return 0, 0, false
	}
	// Minimal poin per penukaran (tenant-configurable). Bila setelah clamp
	// (saldo/tagihan) jumlahnya di bawah minimum, tolak — tak bisa separuh minimum.
	if cfg.MinRedeemPoints > 0 && want < cfg.MinRedeemPoints {
		return 0, 0, false
	}
	return want, want * cfg.RpPerPoint, true
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

// BuildView menyusun DTO seragam dari program + kartu + nama tenant/customer.
func BuildView(prog *Program, card *Card, tenantName, cardholder string) CardView {
	v := CardView{
		Kind:       prog.Kind,
		TenantID:   prog.TenantID,
		TenantName: tenantName,
		BrandColor: prog.BrandColor,
		QRToken:    card.CardToken,
		Cardholder: cardholder,
		TierLabel:  card.TierLabel,
		Status:     card.Status,
		ValidUntil: card.ValidUntil,
	}
	switch prog.Kind {
	case KindStamp:
		cfg := ParseStampConfig(prog.Config)
		v.Primary = ValueLabel{Value: trimFloat(card.Counter), Label: "STEMPEL"}
		v.Secondary = fmt.Sprintf("/ %d", cfg.Target)
		v.Progress = &Progress{Current: card.Counter, Target: float64(cfg.Target)}
		v.RewardLabel = cfg.RewardLabel
		v.RewardValue = cfg.RewardValue
		v.RewardReady = card.Counter >= float64(cfg.Target)
	case KindPoints:
		v.Primary = ValueLabel{Value: trimFloat(card.Counter), Label: "POIN"}
		cfg := ParsePointsConfig(prog.Config)
		v.PointsBalance = card.Counter
		v.RpPerPoint = cfg.RpPerPoint
		v.EarnPerAmount = cfg.EarnPerAmount
		v.EarnPoints = cfg.EarnPoints
		v.MinRedeemPoints = cfg.MinRedeemPoints
	default:
		v.Primary = ValueLabel{Value: trimFloat(card.Counter), Label: strings.ToUpper(prog.Kind)}
	}
	return v
}

// trimFloat merender angka tanpa desimal berlebih (7 bukan 7.0).
func trimFloat(f float64) string {
	if f == math.Trunc(f) {
		return fmt.Sprintf("%d", int64(f))
	}
	return fmt.Sprintf("%g", f)
}

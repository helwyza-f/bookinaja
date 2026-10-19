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
	Trigger     string `json:"trigger"`      // "booking" | "sale" | "amount"
	MinAmount   int64  `json:"min_amount"`   // dipakai bila trigger=amount
	RewardLabel string `json:"reward_label"` // mis. "Gratis 1 jam"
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
		v.RewardReady = card.Counter >= float64(cfg.Target)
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

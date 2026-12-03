package loyalty

import "testing"

func stampProg(cfg string) *Program {
	return &Program{Kind: KindStamp, Config: JSONRaw(cfg)}
}

func TestAccrueStampBooking(t *testing.T) {
	p := stampProg(`{"target":10,"trigger":"booking","reward_label":"Gratis 1 jam"}`)
	if d, u, ok := Accrue(p, EarnEvent{Source: "booking"}); !ok || d != 1 || u != UnitStamp {
		t.Fatalf("booking accrue = %v %v %v", d, u, ok)
	}
	if _, _, ok := Accrue(p, EarnEvent{Source: "sale"}); ok {
		t.Fatalf("sale should not accrue when trigger=booking")
	}
}

func TestAccrueStampAmount(t *testing.T) {
	p := stampProg(`{"target":10,"trigger":"amount","min_amount":50000,"reward_label":"x"}`)
	d, _, ok := Accrue(p, EarnEvent{Source: "sale", Amount: 170000})
	if !ok || d != 3 {
		t.Fatalf("amount accrue = %v %v (want 3)", d, ok)
	}
	if _, _, ok := Accrue(p, EarnEvent{Source: "sale", Amount: 40000}); ok {
		t.Fatalf("below min_amount should not accrue")
	}
}

func TestRedeemDeltaStamp(t *testing.T) {
	p := stampProg(`{"target":10,"trigger":"booking","reward_label":"x"}`)
	if _, _, ok := RedeemDelta(p, &Card{Counter: 9}); ok {
		t.Fatalf("counter below target should not be redeemable")
	}
	d, _, ok := RedeemDelta(p, &Card{Counter: 10})
	if !ok || d != -10 {
		t.Fatalf("redeem delta = %v %v (want -10)", d, ok)
	}
}

func pointsProg(cfg string) *Program {
	return &Program{Kind: KindPoints, Config: JSONRaw(cfg)}
}

func TestAccruePoints(t *testing.T) {
	p := pointsProg(`{"earn_per_amount":10000,"earn_points":1}`)
	d, u, ok := Accrue(p, EarnEvent{Source: "sale", Amount: 55000})
	if !ok || d != 5 || u != UnitPoint {
		t.Fatalf("points accrue = %v %v %v (want 5 point)", d, u, ok)
	}
	// Booking juga memberi poin dari grand_total.
	d2, _, ok2 := Accrue(p, EarnEvent{Source: "booking", Amount: 30000})
	if !ok2 || d2 != 3 {
		t.Fatalf("booking points = %v %v (want 3)", d2, ok2)
	}
	if _, _, ok3 := Accrue(p, EarnEvent{Source: "sale", Amount: 9000}); ok3 {
		t.Fatalf("below per_amount should not accrue")
	}
}

func TestPointsRedeem(t *testing.T) {
	cfg := PointsConfig{EarnPerAmount: 10000, EarnPoints: 1, RpPerPoint: 100}
	// Normal: 50 poin diminta, saldo cukup, subtotal cukup → 50 poin = Rp5.000.
	if used, disc, ok := PointsRedeem(cfg, 120, 50, 1_000_000); !ok || used != 50 || disc != 5000 {
		t.Fatalf("normal = %v %v %v (want 50, 5000, true)", used, disc, ok)
	}
	// Dibatasi saldo: minta 200 tapi hanya punya 120 → pakai 120.
	if used, disc, ok := PointsRedeem(cfg, 120, 200, 1_000_000); !ok || used != 120 || disc != 12000 {
		t.Fatalf("clamp balance = %v %v %v (want 120, 12000)", used, disc, ok)
	}
	// Dibatasi tagihan: subtotal Rp3.000 @ Rp100/poin → maks 30 poin.
	if used, disc, ok := PointsRedeem(cfg, 120, 100, 3000); !ok || used != 30 || disc != 3000 {
		t.Fatalf("clamp bill = %v %v %v (want 30, 3000)", used, disc, ok)
	}
	// Saldo nol → tak bisa.
	if _, _, ok := PointsRedeem(cfg, 0, 10, 1_000_000); ok {
		t.Fatalf("zero balance should not redeem")
	}
	// rp_per_point 0 → tak bisa.
	if _, _, ok := PointsRedeem(PointsConfig{RpPerPoint: 0}, 100, 10, 1_000_000); ok {
		t.Fatalf("zero rp_per_point should not redeem")
	}
}

func TestValidateConfigPoints(t *testing.T) {
	if err := ValidateConfig(KindPoints, JSONRaw(`{"earn_per_amount":10000,"earn_points":1}`)); err != nil {
		t.Fatalf("valid points config rejected: %v", err)
	}
	if err := ValidateConfig(KindPoints, JSONRaw(`{"earn_per_amount":500,"earn_points":1}`)); err == nil {
		t.Fatalf("per_amount below 1000 should fail")
	}
}

func TestValidateConfigStamp(t *testing.T) {
	if err := ValidateConfig(KindStamp, JSONRaw(`{"target":10,"reward_label":"Gratis"}`)); err != nil {
		t.Fatalf("valid config rejected: %v", err)
	}
	if err := ValidateConfig(KindStamp, JSONRaw(`{"target":10}`)); err == nil {
		t.Fatalf("missing reward_label should fail")
	}
	if err := ValidateConfig(KindStamp, JSONRaw(`{"target":1,"reward_label":"x"}`)); err == nil {
		t.Fatalf("target below 2 should fail")
	}
}

func TestBuildViewStamp(t *testing.T) {
	p := stampProg(`{"target":10,"trigger":"booking","reward_label":"Gratis 1 jam"}`)
	v := BuildView(p, &Card{Counter: 7, CardToken: "lc_x"}, "GOR Odessa", "Andi")
	if v.Primary.Value != "7" || v.Secondary != "/ 10" || v.RewardReady {
		t.Fatalf("view = %+v", v)
	}
	v2 := BuildView(p, &Card{Counter: 10}, "GOR", "B")
	if !v2.RewardReady || v2.RewardLabel != "Gratis 1 jam" {
		t.Fatalf("view2 = %+v", v2)
	}
}

func TestStampBookingMinAmount(t *testing.T) {
	p := stampProg(`{"target":10,"trigger":"booking","booking_min_amount":500000,"reward_label":"x"}`)
	if _, _, ok := Accrue(p, EarnEvent{Source: "booking", Amount: 400000}); ok {
		t.Fatalf("below booking_min_amount should not accrue")
	}
	if d, _, ok := Accrue(p, EarnEvent{Source: "booking", Amount: 1200000}); !ok || d != 1 {
		t.Fatalf("1.2jt booking should give exactly 1 stamp, got %v %v", d, ok)
	}
}

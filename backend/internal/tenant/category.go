package tenant

import (
	"regexp"
	"strings"
)

// Taksonomi kategori bisnis - sumber tunggal untuk onboarding, discovery, &
// seeding. Lihat docs/kategori-bisnis-taxonomy.md.
//
// Segmen Discover (Booking/Makan) diturunkan dari app_mode + fnb_published,
// BUKAN dari kategori; kategori hanya mengelompokkan tenant DI DALAM segmennya.
// Karena itu kategori custom tak pernah nyasar ke segmen salah.

// Model bisnis sebuah kategori.
const (
	CategoryModelBooking = "booking"
	CategoryModelFnb     = "fnb"
)

// BizCategory adalah satu kategori kanonik. Key stabil (dipakai mapping ikon &
// seeding); Label boleh disesuaikan bahasa.
type BizCategory struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Model string `json:"model"`
	Icon  string `json:"icon"`
}

// CanonicalCategories - 4 booking (existing) + 6 F&B (baru). Urutan = urutan
// tampil di picker.
var CanonicalCategories = []BizCategory{
	// Model Booking.
	{Key: "gaming_hub", Label: "Gaming & Rental", Model: CategoryModelBooking, Icon: "🎮"},
	{Key: "sport_center", Label: "Olahraga & Lapangan", Model: CategoryModelBooking, Icon: "🏸"},
	{Key: "creative_space", Label: "Studio Kreatif", Model: CategoryModelBooking, Icon: "🎨"},
	{Key: "social_space", Label: "Ruang Sosial", Model: CategoryModelBooking, Icon: "🛋️"},
	// Model Makan (F&B).
	{Key: "cafe", Label: "Cafe & Coffee Shop", Model: CategoryModelFnb, Icon: "☕"},
	{Key: "restaurant", Label: "Restoran", Model: CategoryModelFnb, Icon: "🍽️"},
	{Key: "rumah_makan", Label: "Rumah Makan / Warung", Model: CategoryModelFnb, Icon: "🍛"},
	{Key: "fast_food", Label: "Cepat Saji", Model: CategoryModelFnb, Icon: "🍔"},
	{Key: "bakery", Label: "Bakery & Dessert", Model: CategoryModelFnb, Icon: "🧁"},
	{Key: "kedai_minuman", Label: "Kedai Minuman / Boba", Model: CategoryModelFnb, Icon: "🧋"},
	{Key: "catering", Label: "Katering", Model: CategoryModelFnb, Icon: "🍱"},
	{Key: "warung_kopi", Label: "Warung Kopi / Angkringan", Model: CategoryModelFnb, Icon: "🍵"},
	{Key: "food_truck", Label: "Food Truck", Model: CategoryModelFnb, Icon: "🚚"},
}

// seatingBookingCategories = kategori booking ber-"tempat duduk" (customer di
// satu titik: station/studio/lapangan/ruang) → masuk akal self-order "Mandiri".
// Mirror SEATING_BOOKING di web category-taxonomy.ts & mobile catalog_labels.dart.
var seatingBookingCategories = map[string]bool{
	"gaming_hub":     true,
	"creative_space": true,
	"sport_center":   true,
	"social_space":   true,
}

// isMakanCategory melaporkan apakah key kategori termasuk F&B kanonik.
func isMakanCategory(key string) bool {
	c, ok := canonicalByKey[strings.ToLower(strings.TrimSpace(key))]
	return ok && c.Model == CategoryModelFnb
}

// OffersSelfOrderCategory = default self-order berdasar kategori: F&B ATAU
// kategori ber-tempat-duduk. Kategori kosong dianggap F&B (default cafe-friendly).
func OffersSelfOrderCategory(category string) bool {
	k := strings.ToLower(strings.TrimSpace(category))
	if k == "" {
		return true
	}
	return isMakanCategory(k) || seatingBookingCategories[k]
}

// EffectiveSelfOrder = kapabilitas self-order efektif: override eksplisit tenant
// bila ada (SelfOrderEnabled), else default kategori (OffersSelfOrderCategory).
func EffectiveSelfOrder(category string, enabled *bool) bool {
	if enabled != nil {
		return *enabled
	}
	return OffersSelfOrderCategory(category)
}

// canonicalByKey mempercepat lookup.
var canonicalByKey = func() map[string]BizCategory {
	m := make(map[string]BizCategory, len(CanonicalCategories))
	for _, c := range CanonicalCategories {
		m[c.Key] = c
	}
	return m
}()

// ModelForAppMode memetakan app_mode → model kategori yang relevan untuk segmen
// tenant. booking_pos mengembalikan booking (kategori model utama; sisi F&B
// jatuh ke "Lainnya" - lihat spec §5, Pendekatan A).
func ModelForAppMode(appMode string) string {
	if NormalizeAppMode(appMode) == AppModePosOnly {
		return CategoryModelFnb
	}
	return CategoryModelBooking
}

// CategoriesForMode mengembalikan kategori kanonik yang ditawarkan di onboarding
// untuk sebuah app_mode. pos_only → F&B; booking_only → booking; booking_pos →
// keduanya (tenant hibrida boleh memilih dari mana saja).
func CategoriesForMode(appMode string) []BizCategory {
	mode := NormalizeAppMode(appMode)
	out := make([]BizCategory, 0, len(CanonicalCategories))
	for _, c := range CanonicalCategories {
		switch mode {
		case AppModePosOnly:
			if c.Model == CategoryModelFnb {
				out = append(out, c)
			}
		case AppModeBookingOnly:
			if c.Model == CategoryModelBooking {
				out = append(out, c)
			}
		default: // booking_pos → keduanya
			out = append(out, c)
		}
	}
	return out
}

// LookupCategory mengembalikan kategori kanonik untuk sebuah key (ok=false bila
// custom / tak dikenal).
func LookupCategory(key string) (BizCategory, bool) {
	c, ok := canonicalByKey[strings.TrimSpace(key)]
	return c, ok
}

var customCategoryRe = regexp.MustCompile(`[^a-z0-9]+`)

// NormalizeCustomCategory menormalkan input kategori bebas menjadi key stabil:
// trim → lowercase → non-alnum jadi "_" → rapikan "__"/tepi → potong 50 char.
// "Nasi Padang" → "nasi_padang". Mengembalikan "" bila input kosong/hanya
// simbol. Key kanonik yang cocok dikembalikan apa adanya.
func NormalizeCustomCategory(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	if s == "" {
		return ""
	}
	if _, ok := canonicalByKey[s]; ok {
		return s
	}
	s = customCategoryRe.ReplaceAllString(s, "_")
	s = strings.Trim(s, "_")
	if len(s) > 50 {
		s = strings.Trim(s[:50], "_")
	}
	return s
}

// CategoryLabel mengembalikan label tampilan untuk sebuah key: label kanonik
// bila ada, selain itu prettify dari key custom ("nasi_padang" → "Nasi Padang").
func CategoryLabel(key string) string {
	if c, ok := LookupCategory(key); ok {
		return c.Label
	}
	return prettifyLabel(key)
}

// CategoryIcon mengembalikan ikon kanonik, atau fallback generik untuk custom.
func CategoryIcon(key string) string {
	if c, ok := LookupCategory(key); ok {
		return c.Icon
	}
	return "🏷️"
}

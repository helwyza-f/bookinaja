package access

import (
	"encoding/json"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type BillingPlan string

const (
	PlanFree    BillingPlan = "free"
	PlanTrial   BillingPlan = "trial"
	PlanStarter BillingPlan = "starter"
	PlanPro     BillingPlan = "pro"
	PlanScale   BillingPlan = "scale"
)

// GracePhase adalah tingkat eskalasi berbasis WAKTU saat langganan non-aktif.
// Filosofinya: jangan potong transaksi begitu langganan lewat — naikkan friksi
// bertahap, dan lock operasional hanya sebagai opsi terakhir yang bisa
// diantisipasi (bukan cap mendadak). Lihat CurrentGracePhase.
type GracePhase int

const (
	// GracePhaseActive: langganan aktif (atau trial berjalan) — tanpa batasan.
	GracePhaseActive GracePhase = 0
	// GracePhaseSoft: grace lunak (hari 0..friction-1). Katalog beku (tak boleh
	// buat item baru) TAPI fitur plan tetap penuh — transaksi, kasir, export,
	// WA, analitik semua jalan. Cuma banner + tombol "＋ Buat" dikunci.
	GracePhaseSoft GracePhase = 1
	// GracePhaseFriction: friksi naik (hari friction..lock-1). Tenant turun ke
	// tier Free → kehilangan "kenyamanan" (export laporan, kirim nota WA,
	// analitik) tapi transaksi & kasir MASIH jalan. Klien memunculkan
	// interstitial paywall yang bisa ditutup.
	GracePhaseFriction GracePhase = 2
	// GracePhaseLocked: lock operasional (hari lock+). Baru di sini transaksi/
	// booking/order baru diblokir — biner, dengan peringatan berhari-hari
	// sebelumnya. Opsi terakhir.
	GracePhaseLocked GracePhase = 3
)

// Tuas lifecycle langganan (durasi trial + ambang eskalasi grace). Default dari
// env agar tak perlu deploy untuk penyetelan awal; platform admin bisa menimpa
// runtime via SetLifecycleConfig (disimpan di DB). friction < lock; trial ≥ 1.
//   TRIAL_DAYS (default 60), GRACE_FRICTION_DAY (default 8), GRACE_LOCK_DAY (default 15).
var (
	lifecycleMu      sync.RWMutex
	trialDays        = 60
	graceFrictionDay = 8
	graceLockDay     = 15
)

func init() {
	if d := envInt("TRIAL_DAYS", trialDays); d >= 1 {
		trialDays = d
	}
	f := envInt("GRACE_FRICTION_DAY", graceFrictionDay)
	l := envInt("GRACE_LOCK_DAY", graceLockDay)
	if f >= 1 && l > f {
		graceFrictionDay = f
		graceLockDay = l
	}
}

// SetLifecycleConfig menimpa tuas lifecycle runtime (dipanggil platform admin
// setelah baca DB). Nilai tak valid diabaikan (dipertahankan). Thread-safe.
func SetLifecycleConfig(trial, frictionDay, lockDay int) {
	lifecycleMu.Lock()
	defer lifecycleMu.Unlock()
	if trial >= 1 {
		trialDays = trial
	}
	if frictionDay >= 1 && lockDay > frictionDay {
		graceFrictionDay = frictionDay
		graceLockDay = lockDay
	}
}

// TrialDays / TrialDuration: lama trial yang berlaku (hari / durasi).
func TrialDays() int {
	lifecycleMu.RLock()
	defer lifecycleMu.RUnlock()
	return trialDays
}

func TrialDuration() time.Duration {
	return time.Duration(TrialDays()) * 24 * time.Hour
}

// graceBounds membaca ambang grace secara thread-safe.
func graceBounds() (frictionDay, lockDay int) {
	lifecycleMu.RLock()
	defer lifecycleMu.RUnlock()
	return graceFrictionDay, graceLockDay
}

func envInt(key string, fallback int) int {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return fallback
}

// GraceThresholds mengembalikan ambang hari (friction, lock) yang berlaku —
// dipakai klien untuk menampilkan hitung mundur & pesan yang tepat.
func GraceThresholds() (frictionDay, lockDay int) {
	return graceBounds()
}

// DaysSinceLapse: berapa hari (penuh) sejak langganan lewat masa berlaku.
// periodEnd nil (non-aktif tanpa tanggal) → anggap baru lapse (0). Negatif
// (periodEnd di masa depan tapi status non-aktif) → clamp ke 0.
func DaysSinceLapse(periodEnd *time.Time) int {
	if periodEnd == nil {
		return 0
	}
	d := int(time.Now().UTC().Sub(periodEnd.UTC()).Hours() / 24)
	if d < 0 {
		return 0
	}
	return d
}

// CurrentGracePhase menurunkan fase eskalasi dari status + tanggal akhir
// langganan. Tak perlu kolom baru: umur grace = now - periodEnd.
func CurrentGracePhase(status string, periodEnd *time.Time) GracePhase {
	if IsSubscriptionActive(status, periodEnd) {
		return GracePhaseActive
	}
	frictionDay, lockDay := graceBounds()
	switch days := DaysSinceLapse(periodEnd); {
	case days < frictionDay:
		return GracePhaseSoft
	case days < lockDay:
		return GracePhaseFriction
	default:
		return GracePhaseLocked
	}
}

// CanCreateNew: boleh membuat item baru (unit/resource/promo/item) — hanya saat
// langganan benar-benar aktif. Grace fase apa pun → katalog beku.
func CanCreateNew(status string, periodEnd *time.Time) bool {
	return CurrentGracePhase(status, periodEnd) == GracePhaseActive
}

// TransactionsAllowed: boleh membuat transaksi/booking/order baru. Diblokir
// hanya di fase lock (opsi terakhir).
func TransactionsAllowed(status string, periodEnd *time.Time) bool {
	return CurrentGracePhase(status, periodEnd) < GracePhaseLocked
}

// EffectivePlan mengembalikan tier efektif setelah mempertimbangkan fase grace.
// Fase aktif & soft → plan asli (grace lunak tetap fitur penuh). Fase friksi &
// lock → Free: "kenyamanan" (export/WA/analitik) dicabut, sisakan transaksi
// dasar + verifikasi pembayaran manual.
func EffectivePlan(plan, status string, periodEnd *time.Time) BillingPlan {
	switch CurrentGracePhase(status, periodEnd) {
	case GracePhaseActive, GracePhaseSoft:
		return NormalizePlan(plan)
	default:
		return PlanFree
	}
}

// UnitLimit adalah batas jumlah resource/unit per tier. -1 = tanpa batas.
// Free dibatasi 2 unit; Starter 10; Trial/Pro/Scale tanpa batas.
func UnitLimit(plan BillingPlan) int {
	switch plan {
	case PlanFree:
		return 2
	case PlanStarter:
		return 10
	default:
		return -1
	}
}

type SubscriptionStatus string

const (
	StatusTrial     SubscriptionStatus = "trial"
	StatusActive    SubscriptionStatus = "active"
	StatusInactive  SubscriptionStatus = "inactive"
	StatusExpired   SubscriptionStatus = "expired"
	StatusSuspended SubscriptionStatus = "suspended"
	StatusUnknown   SubscriptionStatus = "unknown"
)

type Feature string

const (
	FeatureAdvancedReceiptBranding   Feature = "advanced_receipt_branding"
	FeatureStaffAccounts             Feature = "staff_accounts"
	FeatureRolePermissions           Feature = "role_permissions"
	FeaturePosWorkflow               Feature = "pos_workflow"
	FeaturePaymentMethodManagement   Feature = "payment_method_management"
	FeatureManualPaymentVerification Feature = "manual_payment_verification"
	FeatureCustomerImport            Feature = "customer_import"
	FeatureWhatsAppBroadcast         Feature = "whatsapp_blast"
	FeaturePricingRulesFlexible      Feature = "pricing_rules_flexible"
	FeatureCrmBasic                  Feature = "crm_basic"
	FeatureAdvancedAnalytics         Feature = "advanced_analytics"
	FeatureMembershipEnabled         Feature = "membership_enabled"
	FeatureMembershipAutoJoin        Feature = "membership_auto_join_enabled"
	FeatureMembershipRewardRedeem    Feature = "membership_reward_redeem_enabled"
	FeatureMembershipAnalytics       Feature = "membership_analytics_enabled"
	FeatureRetentionAnalytics        Feature = "retention_analytics"
	FeatureGrowthAnalytics           Feature = "growth_analytics"
	FeatureMultiOutletEnabled        Feature = "multi_outlet_enabled"
	FeatureAdvancedAutomation        Feature = "advanced_automation_controls"
	FeatureFranchiseVisibility       Feature = "franchise_visibility"
	FeatureSmartDevice               Feature = "smart_device"
	FeatureInventory                 Feature = "inventory" // stok & stock opname (Pro+)
)

var (
	planFeaturesMu sync.RWMutex
	planFeatures   = defaultPlanFeatures()
)

// setOf membangun set fitur dari daftar (dipakai agar tier bisa "mewarisi"
// tier bawahnya tanpa mengetik ulang & tanpa risiko drift).
func setOf(features ...Feature) map[Feature]struct{} {
	out := make(map[Feature]struct{}, len(features))
	for _, f := range features {
		out[f] = struct{}{}
	}
	return out
}

// merge menggabungkan beberapa set fitur menjadi satu (tier atas = tier bawah +
// tambahan).
func merge(sets ...map[Feature]struct{}) map[Feature]struct{} {
	out := map[Feature]struct{}{}
	for _, s := range sets {
		for f := range s {
			out[f] = struct{}{}
		}
	}
	return out
}

func defaultPlanFeatures() map[BillingPlan]map[Feature]struct{} {
	// Model monetisasi: LANGGANAN. Tidak ada "Free" sebagai produk yang dijual —
	// Free hanya STATE akun non-aktif (trial habis / belum bayar) yang tetap
	// boleh menerima DP manual & merampungkan booking berjalan, tapi kehilangan
	// otomasi. Tangga fitur dibuat monoton: Free ⊂ Starter ⊂ Pro ⊂ Scale, dan
	// Trial = mirror Pro (mencicipi penuh sebelum bayar).
	free := setOf(
		// Non-aktif tetap bisa terima uang (transfer/QRIS + verifikasi admin)
		// agar aliran DP & booking berjalan tak pernah mati.
		FeatureManualPaymentVerification,
	)
	starter := merge(free, setOf(
		FeaturePosWorkflow,
		FeatureCrmBasic,
		// Gateway pembayaran otomatis (BYO — pakai gateway tenant sendiri) turun
		// ke Starter: inti nilai "customer booking + bayar online" harus
		// terjangkau. Beban biaya gateway ada di tenant, bukan platform.
		FeaturePaymentMethodManagement,
	))
	pro := merge(starter, setOf(
		FeatureStaffAccounts,
		FeatureRolePermissions,
		FeatureAdvancedReceiptBranding, // branding nota = pembeda Pro
		FeatureAdvancedAnalytics,
		FeatureInventory,
		FeaturePricingRulesFlexible, // aturan harga fleksibel (bundel dgn analytics)
		// Loyalty/membership (kartu stempel + reward) = nilai jual utama Pro untuk
		// F&B pos_only (override loyalty spec D1: di-gate Pro, bukan Scale).
		FeatureMembershipEnabled,
		FeatureMembershipAutoJoin,
		FeatureMembershipRewardRedeem,
		FeatureMembershipAnalytics,
	))
	// DEPRECATED (di-hold, tak dijual): FeatureWhatsAppBroadcast, FeatureSmartDevice,
	// FeatureCustomerImport — dikeluarkan dari semua tier. Benefit belum tersedia
	// utuh di mobile; jangan di-gate+jual. Konstanta dipertahankan agar route yg
	// masih mereferensikannya tetap kompilasi (efektif selalu 403 = terkunci).
	scale := merge(pro, setOf(
		FeatureRetentionAnalytics,
		FeatureGrowthAnalytics,
		FeatureMultiOutletEnabled,
		FeatureAdvancedAutomation,
		FeatureFranchiseVisibility,
	))
	return map[BillingPlan]map[Feature]struct{}{
		PlanFree:    free,
		PlanTrial:   pro, // trial mencicipi Pro penuh selama 30 hari
		PlanStarter: starter,
		PlanPro:     pro,
		PlanScale:   scale,
	}
}

func NormalizePlan(value string) BillingPlan {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case string(PlanFree):
		return PlanFree
	case string(PlanTrial):
		return PlanTrial
	case string(PlanPro):
		return PlanPro
	case string(PlanScale):
		return PlanScale
	default:
		return PlanStarter
	}
}

func NormalizeStatus(value string) SubscriptionStatus {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case string(StatusTrial):
		return StatusTrial
	case string(StatusActive):
		return StatusActive
	case string(StatusInactive):
		return StatusInactive
	case string(StatusExpired):
		return StatusExpired
	case string(StatusSuspended):
		return StatusSuspended
	default:
		return StatusUnknown
	}
}

func HasFeature(plan, status string, feature Feature, periodEnd *time.Time) bool {
	// Grace-aware: fase soft tetap fitur penuh, fase friksi/lock jatuh ke Free.
	effective := EffectivePlan(plan, status, periodEnd)

	planFeaturesMu.RLock()
	defer planFeaturesMu.RUnlock()

	features := planFeatures[effective]
	_, ok := features[feature]
	return ok
}

func IsSubscriptionActive(status string, periodEnd *time.Time) bool {
	normalized := NormalizeStatus(status)
	if normalized != StatusActive && normalized != StatusTrial {
		return false
	}
	if periodEnd != nil && periodEnd.Before(time.Now().UTC()) {
		return false
	}
	return true
}

func GetPlanFeatureMatrix() map[string][]string {
	planFeaturesMu.RLock()
	defer planFeaturesMu.RUnlock()
	return cloneFeatureMatrix(planFeatures)
}

func ResolvePlanFeatures(plan string) []string {
	normalizedPlan := NormalizePlan(plan)

	planFeaturesMu.RLock()
	defer planFeaturesMu.RUnlock()

	raw := planFeatures[normalizedPlan]
	out := make([]string, 0, len(raw))
	for feature := range raw {
		out = append(out, string(feature))
	}
	sort.Strings(out)
	return out
}

func ResolvePlanFeaturesWithMatrix(plan string, matrix map[string][]string) []string {
	if len(matrix) == 0 {
		return ResolvePlanFeatures(plan)
	}

	raw := matrix[strings.ToLower(strings.TrimSpace(string(NormalizePlan(plan))))]
	if len(raw) == 0 {
		return []string{}
	}

	out := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, feature := range raw {
		trimmed := strings.TrimSpace(feature)
		if trimmed == "" {
			continue
		}
		if _, exists := seen[trimmed]; exists {
			continue
		}
		seen[trimmed] = struct{}{}
		out = append(out, trimmed)
	}
	sort.Strings(out)
	return out
}

// ResolveEffectivePlanFeaturesWithMatrix mengembalikan daftar fitur EFEKTIF
// sesuai fase grace: fase aktif/soft → fitur plan asli; fase friksi/lock →
// fitur Free. Dipakai di bootstrap & snapshot JWT agar gating klien dan
// gating server sepakat (convenience benar-benar hilang di fase friksi).
func ResolveEffectivePlanFeaturesWithMatrix(plan, status string, periodEnd *time.Time, matrix map[string][]string) []string {
	effective := EffectivePlan(plan, status, periodEnd)
	return ResolvePlanFeaturesWithMatrix(string(effective), matrix)
}

func NormalizePlanFeatureMatrix(input map[string][]string) map[string][]string {
	if len(input) == 0 {
		return GetPlanFeatureMatrix()
	}

	out := map[string][]string{
		string(PlanFree):    {},
		string(PlanTrial):   {},
		string(PlanStarter): {},
		string(PlanPro):     {},
		string(PlanScale):   {},
	}

	for rawPlan, features := range input {
		plan := string(NormalizePlan(rawPlan))
		out[plan] = ResolvePlanFeaturesWithMatrix(plan, map[string][]string{plan: features})
	}

	return out
}

func MarshalNormalizedPlanFeatureMatrix(input map[string][]string) ([]byte, error) {
	return json.Marshal(map[string]any{
		"plans": NormalizePlanFeatureMatrix(input),
	})
}

func SetPlanFeatureMatrix(input map[string][]string) {
	normalized := map[BillingPlan]map[Feature]struct{}{
		PlanFree:    {},
		PlanTrial:   {},
		PlanStarter: {},
		PlanPro:     {},
		PlanScale:   {},
	}

	for rawPlan, items := range input {
		plan := NormalizePlan(rawPlan)
		if _, exists := normalized[plan]; !exists {
			normalized[plan] = map[Feature]struct{}{}
		}
		for _, rawFeature := range items {
			feature := strings.TrimSpace(rawFeature)
			if feature == "" {
				continue
			}
			normalized[plan][Feature(feature)] = struct{}{}
		}
	}

	planFeaturesMu.Lock()
	planFeatures = normalized
	planFeaturesMu.Unlock()
}

func cloneFeatureMatrix(src map[BillingPlan]map[Feature]struct{}) map[string][]string {
	out := map[string][]string{}
	for _, plan := range []BillingPlan{PlanFree, PlanTrial, PlanStarter, PlanPro, PlanScale} {
		raw := src[plan]
		list := make([]string, 0, len(raw))
		for feature := range raw {
			list = append(list, string(feature))
		}
		sort.Strings(list)
		out[string(plan)] = list
	}
	return out
}

export type BillingPlanKey = "free" | "trial" | "starter" | "pro" | "scale";

export type BillingPlanDefinition = {
  key: BillingPlanKey;
  name: string;
  label: string;
  headline: string;
  note: string;
  monthly: number;
  annualTotal: number;
  monthlyBefore: number;
  annualBefore: number;
  publicFeatures: string[];
  adminFeatures: string[];
  recommended?: boolean;
  comingSoon?: boolean;
};

// Harga default = fallback bila fetch /public/plan-catalog gagal. Sumber
// kebenaran harga = admin (platform_feature_settings 'plan_pricing'), di-overlay
// via applyPlanPricing(). Fitur per plan dirapikan agar selaras dgn matriks
// plan_features (admin) - base capability + fitur gated per tier.
export const BILLING_PLANS: BillingPlanDefinition[] = [
  {
    // Bukan paket yang dijual - ini STATE akun setelah trial habis / belum
    // berlangganan. Tidak ditampilkan sebagai kartu di pricing/landing.
    key: "free",
    name: "Nonaktif",
    label: "Setelah masa berlangganan",
    headline: "Data & booking berjalan tetap aman walau belum berlangganan.",
    note: "Fitur otomatis nonaktif sampai memilih paket. Bukan paket berbayar.",
    monthly: 0,
    annualTotal: 0,
    monthlyBefore: 0,
    annualBefore: 0,
    publicFeatures: [
      "Data tetap tersimpan aman",
      "Booking berjalan bisa dirampungkan",
      "Terima pembayaran manual",
      "Fitur otomatis nonaktif",
    ],
    adminFeatures: ["Terima pembayaran manual", "Data aman"],
  },
  {
    key: "trial",
    name: "Free Trial",
    label: "Untuk coba dulu",
    headline: "Coba semua fitur Pro 30 hari sebelum berlangganan.",
    note: "Tanpa kartu kredit. Lanjut hanya kalau alurnya cocok untuk bisnismu.",
    monthly: 0,
    annualTotal: 0,
    monthlyBefore: 0,
    annualBefore: 0,
    publicFeatures: [
      "Semua fitur Pro selama 30 hari",
      "Tanpa kartu kredit",
      "Semua mode (booking/kasir/keduanya)",
      "Data aman walau belum berlangganan",
    ],
    adminFeatures: [
      "Semua fitur Pro (30 hari)",
      "Validasi operasional penuh",
    ],
  },
  {
    key: "starter",
    name: "Starter",
    label: "Untuk owner yang jalan sendiri",
    headline: "Booking & kasir rapi untuk owner yang mengurus bisnisnya sendiri.",
    note: "Cocok untuk owner yang ingin mulai rapi tanpa tim besar.",
    monthly: 99999,
    annualTotal: 999999,
    monthlyBefore: 0,
    annualBefore: 0,
    // Fitur yang memang terbuka di Starter (rutenya tidak di-gate Pro) +
    // plan_features DB (starter) + access.UnitLimit (10). Tanpa akun staf.
    publicFeatures: [
      "Link booking online, pelanggan pilih jam sendiri",
      "Terima DP & pembayaran, termasuk QRIS otomatis",
      "Kasir untuk booking, produk & menu",
      "Pesan dari meja lewat QR",
      "Pengingat jadwal ke pelanggan",
      "Kode promo & sinkron Google Calendar",
      "Data pelanggan, laporan penjualan & pengeluaran",
      "Hingga 10 unit, 1 akun owner",
    ],
    adminFeatures: [
      "Link booking online, pelanggan pilih jam sendiri",
      "Terima DP & pembayaran, termasuk QRIS otomatis",
      "Kasir untuk booking, produk & menu",
      "Pesan dari meja lewat QR",
      "Pengingat jadwal ke pelanggan",
      "Kode promo & sinkron Google Calendar",
      "Data pelanggan, laporan penjualan & pengeluaran",
      "Hingga 10 unit, 1 akun owner",
    ],
  },
  {
    key: "pro",
    name: "Pro",
    label: "Untuk bisnis dengan tim",
    headline: "Tambah tim, stok, loyalti, dan harga fleksibel.",
    note: "Cocok untuk bisnis yang sudah punya tim operasional.",
    monthly: 299999,
    annualTotal: 2999999,
    monthlyBefore: 0,
    annualBefore: 0,
    publicFeatures: [
      "Semua fitur Starter, plus:",
      "Akun staf + atur hak akses",
      "Stok & resep (bahan otomatis terpotong)",
      "Loyalti: kartu stempel, member, reward",
      "Harga jam sibuk / happy hour & promo beli 1 gratis 1",
      "Analitik lanjutan & branding nota",
      "Unit tanpa batas",
    ],
    adminFeatures: [
      "Semua fitur Starter, plus:",
      "Akun staf + atur hak akses",
      "Stok & resep (bahan otomatis terpotong)",
      "Loyalti: kartu stempel, member, reward",
      "Harga jam sibuk / happy hour & promo beli 1 gratis 1",
      "Analitik lanjutan & branding nota",
      "Unit tanpa batas",
    ],
    recommended: true,
  },
  {
    // Key "scale" dipertahankan (kompat tipe/matriks), tapi kartunya kini
    // Lifetime Deal: fitur setara Pro, sekali bayar, dijual manual via konsultasi.
    key: "scale",
    name: "Lifetime Deal",
    label: "Sekali bayar, selamanya",
    headline: "Semua fitur Pro tanpa biaya bulanan.",
    note: "Kuota terbatas, hubungi tim kami untuk penawaran.",
    monthly: 0,
    annualTotal: 0,
    monthlyBefore: 0,
    annualBefore: 0,
    publicFeatures: [
      "Semua fitur Pro",
      "Sekali bayar, tanpa perpanjangan",
      "Update fitur Pro ikut terbuka",
      "Pendampingan setup",
    ],
    adminFeatures: [
      "Semua fitur Pro",
      "Tanpa tanggal berakhir",
    ],
    comingSoon: true,
  },
] as const;

export function formatIDR(value: number) {
  return new Intl.NumberFormat("id-ID").format(value);
}

export function annualMonthlyEquivalent(annualTotal: number) {
  return Math.round(annualTotal / 12);
}

export function annualSavingsPercent(monthlyPrice: number, annualTotal: number) {
  const regularAnnual = monthlyPrice * 12;
  if (!regularAnnual) return 0;
  return Math.round(((regularAnnual - annualTotal) / regularAnnual) * 100);
}

export function getBillingPlan(
  key: string,
  plans: readonly BillingPlanDefinition[] = BILLING_PLANS,
) {
  return plans.find((plan) => plan.key === key);
}

/** Harga override dari backend: { starter: { monthly, annual }, ... }. */
export type PlanPricingOverrides = Record<
  string,
  { monthly?: number; annual?: number }
>;

/**
 * Terapkan harga dari backend (GET /billing/plans, override-aware) ke katalog
 * lokal, agar harga TAMPIL = harga DITAGIH. Nama/fitur tetap lokal; harga
 * diambil dari server bila > 0, selain itu pakai default.
 */
export function applyPlanPricing(
  overrides: PlanPricingOverrides | null | undefined,
): BillingPlanDefinition[] {
  if (!overrides) return [...BILLING_PLANS];
  return BILLING_PLANS.map((plan) => {
    const o = overrides[plan.key];
    if (!o) return plan;
    const monthly =
      typeof o.monthly === "number" && o.monthly > 0 ? o.monthly : plan.monthly;
    const annualTotal =
      typeof o.annual === "number" && o.annual > 0 ? o.annual : plan.annualTotal;
    if (monthly === plan.monthly && annualTotal === plan.annualTotal) return plan;
    return { ...plan, monthly, annualTotal };
  });
}

/**
 * Fetch harga plan dari endpoint publik (override-aware = harga checkout).
 * Dipanggil dari server component (SSR/ISR). Kosong bila gagal → fallback ke
 * BILLING_PLANS default.
 */
/** Tag cache harga paket; dibuang lewat POST /api/revalidate/pricing. */
export const PLAN_PRICING_TAG = "plan-pricing";

export async function fetchPlanPricing(): Promise<PlanPricingOverrides> {
  const base =
    process.env.NEXT_PUBLIC_API_URL ||
    "http://api.bookinaja.local:8080/api/v1";
  try {
    const res = await fetch(`${base}/public/plan-catalog`, {
      next: { revalidate: 300, tags: [PLAN_PRICING_TAG] },
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return {};
    return parsePlanPricing(await res.json());
  } catch {
    return {};
  }
}

/** Ambil & normalisasi harga paket dari backend. Kosong bila gagal. */
export function parsePlanPricing(data: unknown): PlanPricingOverrides {
  const out: PlanPricingOverrides = {};
  const plans =
    data && typeof data === "object" && "plans" in data
      ? (data as { plans?: unknown }).plans
      : null;
  if (plans && typeof plans === "object") {
    for (const [key, value] of Object.entries(plans as Record<string, unknown>)) {
      if (value && typeof value === "object") {
        const v = value as { monthly?: unknown; annual?: unknown };
        const monthly = Number(v.monthly) || 0;
        const annual = Number(v.annual) || 0;
        if (monthly > 0 || annual > 0) out[key] = { monthly, annual };
      }
    }
  }
  return out;
}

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

export const BILLING_PLANS: BillingPlanDefinition[] = [
  {
    key: "free",
    name: "Free",
    label: "Gratis selamanya",
    headline: "Jalankan booking inti tanpa biaya. Upgrade saat bisnis tumbuh.",
    note: "Cocok untuk owner solo. Batas 2 unit, tanpa staff.",
    monthly: 0,
    annualTotal: 0,
    monthlyBefore: 0,
    annualBefore: 0,
    publicFeatures: [
      "Booking inti (booking, DP, sesi, pelunasan)",
      "Landing tenant + customer portal",
      "Dashboard dasar",
      "Sampai 2 unit",
    ],
    adminFeatures: [
      "Booking inti",
      "Dashboard dasar",
      "Landing tenant",
      "Customer portal",
    ],
  },
  {
    key: "trial",
    name: "Free Trial",
    label: "Untuk coba dulu",
    headline: "Coba Bookinaja 30 hari sebelum berlangganan.",
    note: "Tanpa kartu kredit. Lanjut hanya kalau alurnya cocok untuk bisnismu.",
    monthly: 0,
    annualTotal: 0,
    monthlyBefore: 0,
    annualBefore: 0,
    publicFeatures: [
      "Trial 30 hari",
      "Landing tenant aktif",
      "Dashboard dasar",
      "Flow booking bisa dicoba",
    ],
    adminFeatures: [
      "Landing tenant",
      "Dashboard dasar",
      "Booking flow dasar",
      "Validasi operasional awal",
    ],
  },
  {
    key: "starter",
    name: "Starter",
    label: "Untuk owner solo",
    headline: "Booking, jadwal, dan pembayaran online jadi lebih rapi.",
    note: "Cocok untuk owner yang ingin mulai rapi tanpa tim besar.",
    monthly: 99000,
    annualTotal: 900000,
    monthlyBefore: 199000,
    annualBefore: 1800000,
    publicFeatures: [
      "Dashboard admin",
      "Kalender booking",
      "Kelola unit/resource",
      "Website booking",
      "Pembayaran online (gateway sendiri)",
      "Kasir/POS & laporan pendapatan",
    ],
    adminFeatures: [
      "Booking inti",
      "Dashboard dasar",
      "Landing tenant",
      "Customer portal",
    ],
  },
  {
    key: "pro",
    name: "Pro",
    label: "Paling masuk akal",
    headline: "Kontrol staff, broadcast, analitik, dan smart device.",
    note: "Cocok untuk bisnis yang sudah punya tim operasional.",
    monthly: 199000,
    annualTotal: 2100000,
    monthlyBefore: 399000,
    annualBefore: 4200000,
    publicFeatures: [
      "Semua fitur Starter",
      "Akun staff",
      "Role dan akses staff",
      "Broadcast WhatsApp",
      "Analitik lanjutan",
      "Smart device",
    ],
    adminFeatures: [
      "Semua Starter",
      "Akun staff",
      "Receipt Pro",
      "Analytics lebih lengkap",
      "Broadcast & Menu report",
    ],
    recommended: true,
  },
  {
    key: "scale",
    name: "Scale",
    label: "Untuk growth berikutnya",
    headline: "Membership, loyalty, repeat order, dan growth analytics.",
    note: "Untuk bisnis yang ingin customer balik lebih sering.",
    monthly: 499000,
    annualTotal: 4990000,
    monthlyBefore: 649000,
    annualBefore: 7788000,
    publicFeatures: [
      "Semua fitur Pro",
      "Membership auto-join",
      "Reward wallet",
      "Repeat purchase reward",
      "Redemption checkout",
      "Retention analytics",
    ],
    adminFeatures: [
      "Semua Pro",
      "Membership",
      "Retention tools",
      "CRM segmentation",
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

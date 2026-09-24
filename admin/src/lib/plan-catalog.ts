// Katalog fitur kanonik (selaras backend internal/platform/access/plan.go).
// Dipakai editor Matriks Paket: key → label manusiawi + keterangan + kategori.
// Bila menambah Feature baru di backend, tambahkan barisnya di sini juga.

export type PlanTier = "free" | "starter" | "pro" | "scale";

// Urutan tangga (monoton): fitur yang dibuka di tier T aktif di T dan semua di
// atasnya. Trial = mirror Pro (di-set otomatis, tidak diedit terpisah).
export const TIER_ORDER: PlanTier[] = ["free", "starter", "pro", "scale"];

export const TIER_LABEL: Record<PlanTier, string> = {
  free: "Free",
  starter: "Starter",
  pro: "Pro",
  scale: "Scale",
};

export type FeatureDef = {
  key: string;
  label: string;
  description: string;
};

export type FeatureCategory = {
  category: string;
  features: FeatureDef[];
};

export const FEATURE_CATALOG: FeatureCategory[] = [
  {
    category: "Operasional",
    features: [
      { key: "pos_workflow", label: "Kasir / POS", description: "Alur kasir lengkap untuk transaksi harian." },
      { key: "inventory", label: "Stok / Inventory", description: "Kelola stok & stock opname." },
      { key: "pricing_rules_flexible", label: "Aturan harga fleksibel", description: "Harga dinamis, diskon, aturan per kondisi." },
      { key: "advanced_receipt_branding", label: "Branding nota/struk", description: "Template & branding struk, kontrol printer." },
      { key: "smart_device", label: "Smart device", description: "Integrasi perangkat pintar (printer/scanner/IoT)." },
      { key: "advanced_automation_controls", label: "Automasi lanjutan", description: "Kontrol automasi operasional lanjutan." },
    ],
  },
  {
    category: "Pembayaran",
    features: [
      { key: "manual_payment_verification", label: "Verifikasi pembayaran manual", description: "Terima transfer/QRIS + verifikasi admin." },
      { key: "payment_method_management", label: "Kelola metode pembayaran", description: "Atur metode bayar (gateway sendiri)." },
    ],
  },
  {
    category: "Tim & Akses",
    features: [
      { key: "staff_accounts", label: "Akun staff", description: "Tambah akun staff operasional." },
      { key: "role_permissions", label: "Role & hak akses", description: "Role custom & kontrol izin." },
    ],
  },
  {
    category: "Pelanggan & CRM",
    features: [
      { key: "crm_basic", label: "CRM dasar", description: "Data & profil pelanggan dasar." },
      { key: "customer_import", label: "Impor pelanggan", description: "Impor massal data pelanggan." },
      { key: "whatsapp_blast", label: "Broadcast WhatsApp", description: "Kirim pesan/reminder massal via WA." },
    ],
  },
  {
    category: "Analitik",
    features: [
      { key: "advanced_analytics", label: "Analitik lanjutan", description: "Laporan & analitik operasional lanjutan." },
      { key: "retention_analytics", label: "Analitik retensi", description: "Analisis retensi pelanggan." },
      { key: "growth_analytics", label: "Analitik growth", description: "Metrik pertumbuhan bisnis." },
    ],
  },
  {
    category: "Membership & Loyalty",
    features: [
      { key: "membership_enabled", label: "Membership", description: "Program membership pelanggan." },
      { key: "membership_auto_join_enabled", label: "Auto-join membership", description: "Pelanggan otomatis jadi member." },
      { key: "membership_reward_redeem_enabled", label: "Redeem reward", description: "Tukar poin/reward saat checkout." },
      { key: "membership_analytics_enabled", label: "Analitik membership", description: "Analisis program membership." },
    ],
  },
  {
    category: "Multi-outlet & Franchise",
    features: [
      { key: "multi_outlet_enabled", label: "Multi-outlet", description: "Kelola banyak outlet." },
      { key: "franchise_visibility", label: "Visibilitas franchise", description: "Kontrol visibilitas group/franchise." },
    ],
  },
];

export const ALL_FEATURE_KEYS: string[] = FEATURE_CATALOG.flatMap((c) =>
  c.features.map((f) => f.key),
);

// "off" = tidak aktif di plan manapun. Selain itu = tier terendah tempat fitur
// mulai aktif.
export type UnlockTier = PlanTier | "off";

/**
 * Turunkan tier unlock tiap fitur dari matriks {plan: [keys]}: tier terendah
 * (free<starter<pro<scale) yang memuat fitur. Trial diabaikan (= mirror Pro).
 */
export function deriveUnlockTiers(
  plans: Record<string, string[]>,
): Record<string, UnlockTier> {
  const out: Record<string, UnlockTier> = {};
  for (const key of ALL_FEATURE_KEYS) {
    let found: UnlockTier = "off";
    for (const tier of TIER_ORDER) {
      if ((plans[tier] || []).includes(key)) {
        found = tier;
        break;
      }
    }
    out[key] = found;
  }
  return out;
}

/**
 * Bangun payload matriks {plan: [keys]} dari pilihan unlock. Monoton: fitur di
 * tier T masuk ke T dan semua tier di atasnya. Trial = salinan Pro.
 */
export function buildMatrixFromUnlock(
  unlock: Record<string, UnlockTier>,
): Record<string, string[]> {
  const matrix: Record<string, string[]> = {
    free: [],
    starter: [],
    pro: [],
    scale: [],
  };
  for (const [key, tier] of Object.entries(unlock)) {
    if (tier === "off") continue;
    const startIdx = TIER_ORDER.indexOf(tier);
    if (startIdx < 0) continue;
    for (let i = startIdx; i < TIER_ORDER.length; i++) {
      matrix[TIER_ORDER[i]].push(key);
    }
  }
  matrix.trial = [...matrix.pro]; // Trial = mirror Pro
  return matrix;
}

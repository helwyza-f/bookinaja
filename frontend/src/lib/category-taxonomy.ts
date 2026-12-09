import {
  Coffee,
  Croissant,
  CupSoda,
  Dumbbell,
  Gamepad2,
  LayoutGrid,
  Palette,
  Sandwich,
  Sofa,
  Store,
  Truck,
  Utensils,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";

// Taksonomi kategori bisnis kanonik - SATU sumber kebenaran untuk web,
// disinkronkan dengan mobile (discover_screen.dart: _catShortLabel/_catIcon)
// agar baris kategori Jelajah konsisten di landing, customer web, dan app.

// Nilai filter "semua" (bukan slug). Dipakai sebagai sentinel di chip row.
export const CATEGORY_ALL = "Semua";

// Label pendek untuk chip/pintasan (mirror _catShortLabel mobile).
const SHORT_LABELS: Record<string, string> = {
  gaming_hub: "Gaming",
  sport_center: "Olahraga",
  creative_space: "Studio",
  social_space: "Sosial",
  cafe: "Cafe",
  restaurant: "Resto",
  rumah_makan: "Warung",
  fast_food: "Cepat Saji",
  bakery: "Bakery",
  kedai_minuman: "Minuman",
  catering: "Katering",
  warung_kopi: "Warkop",
  food_truck: "Food Truck",
};

// Ikon per kategori (mirror _catIcon mobile, dipetakan ke lucide).
const ICONS: Record<string, LucideIcon> = {
  gaming_hub: Gamepad2,
  sport_center: Dumbbell,
  creative_space: Palette,
  social_space: Sofa,
  cafe: Coffee,
  restaurant: UtensilsCrossed,
  rumah_makan: Utensils,
  fast_food: Sandwich,
  bakery: Croissant,
  kedai_minuman: CupSoda,
  catering: Utensils,
  warung_kopi: Coffee,
  food_truck: Truck,
};

// Kategori F&B kanonik (mirror _catIsMakan mobile).
const MAKAN = new Set([
  "cafe",
  "restaurant",
  "rumah_makan",
  "fast_food",
  "bakery",
  "kedai_minuman",
  "catering",
  "warung_kopi",
  "food_truck",
]);

function titleCase(value: string): string {
  return value
    .split("_")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

/** Label pendek ramah untuk chip kategori (fallback title-case bila slug tak dikenal). */
export function categoryShortLabel(value: string): string {
  if (value === CATEGORY_ALL) return "Semua";
  return SHORT_LABELS[value] ?? titleCase(value);
}

/** Ikon lucide untuk kategori (fallback Store; LayoutGrid untuk "semua"). */
export function categoryIcon(value: string): LucideIcon {
  if (value === CATEGORY_ALL) return LayoutGrid;
  return ICONS[value] ?? Store;
}

/** True bila kategori termasuk F&B (dipakai untuk aksen warna "Makan"). */
export function isMakanCategory(value: string): boolean {
  return MAKAN.has(value);
}

/** True bila kategori bisnis F&B - atau KOSONG (transient; default F&B agar
 *  istilah katalog cafe-friendly). */
export function isFnbCategory(businessCategory?: string): boolean {
  return !businessCategory || isMakanCategory(businessCategory.trim().toLowerCase());
}

// Kategori booking ber-"tempat duduk" (customer di suatu titik: station/studio/
// lapangan/ruang) - relevan untuk self-order mandiri walau non-F&B. Sinkron
// dengan mobile (catalog_labels.dart _seatingBooking).
const SEATING_BOOKING = new Set([
  "gaming_hub",
  "creative_space",
  "sport_center",
  "social_space",
]);

/** Bisnis ini masuk akal menawarkan self-order? F&B (ada meja) atau kategori
 *  booking ber-tempat-duduk. No-seating (cuci motor, bengkel, retail, bebas/tak
 *  dikenal) → false (self-order disembunyikan). */
export function offersSelfOrder(businessCategory?: string): boolean {
  return (
    isFnbCategory(businessCategory) ||
    SEATING_BOOKING.has((businessCategory || "").trim().toLowerCase())
  );
}

/** Nama fitur self-order: F&B "Pesan di Meja"; non-F&B ber-tempat-duduk
 *  "Pesan Mandiri" (netral). */
export function selfOrderBoardLabel(businessCategory?: string): string {
  return isFnbCategory(businessCategory) ? "Pesan di Meja" : "Pesan Mandiri";
}

/** Kata unit titik self-order: F&B "meja"; non-F&B "titik". */
export function selfOrderSpot(businessCategory?: string): string {
  return isFnbCategory(businessCategory) ? "meja" : "titik";
}
/** Versi kapital dari selfOrderSpot ("Meja"/"Titik"). */
export function selfOrderSpotCap(businessCategory?: string): string {
  const s = selfOrderSpot(businessCategory);
  return s[0].toUpperCase() + s.slice(1);
}
/** Nama channel "di tempat": F&B "Makan di tempat"; non-F&B "Di tempat". */
export function dineInChannelLabel(businessCategory?: string): string {
  return isFnbCategory(businessCategory) ? "Makan di tempat" : "Di tempat";
}

// Istilah modul katalog yang adaptif ke jenis bisnis. F&B → "Menu" + kategori
// Makanan/Minuman/Snack; selain itu → "Produk/Katalog" dengan kategori bebas.
// SATU sumber kebenaran untuk katalog admin (Menu/F&B) & kasir, disinkronkan
// dengan mobile (utils/catalog_labels.dart). Kategori kosong/tak dikenal
// dianggap F&B supaya tenant lama (mayoritas F&B) tak berubah tak terduga.
export type CatalogLabels = {
  isFnb: boolean;
  /** Kata benda huruf kecil: "menu" | "produk". */
  noun: string;
  /** Kata benda kapital: "Menu" | "Produk". */
  Noun: string;
  /** Judul halaman katalog: "Menu" | "Katalog". */
  title: string;
  /** Badge/sumber di kasir: "buku Menu" | "Katalog". */
  book: string;
  /** Placeholder pencarian: "Cari menu…" | "Cari produk…". */
  searchHint: string;
  /** Judul empty-state: "Belum ada menu" | "Belum ada produk". */
  emptyTitle: string;
  /** Teks tombol tambah: "Tambah menu" | "Tambah produk". */
  addLabel: string;
  /** Default kategori form - F&B saja; non-F&B kosong (kategori bebas). */
  defaultCategories: string[];
};

export function catalogLabels(businessCategory?: string): CatalogLabels {
  const fnb = !businessCategory || isMakanCategory(businessCategory);
  if (fnb) {
    return {
      isFnb: true,
      noun: "menu",
      Noun: "Menu",
      title: "Menu",
      book: "buku Menu",
      searchHint: "Cari menu…",
      emptyTitle: "Belum ada menu",
      addLabel: "Tambah menu",
      defaultCategories: ["Makanan", "Minuman", "Snack"],
    };
  }
  return {
    isFnb: false,
    noun: "produk",
    Noun: "Produk",
    title: "Katalog",
    book: "Katalog",
    searchHint: "Cari produk…",
    emptyTitle: "Belum ada produk",
    addLabel: "Tambah produk",
    defaultCategories: [],
  };
}

/** Pilihan bidang usaha di Setelan → Informasi Usaha (mirror _categories
 *  business_info_screen.dart). Urutan & label sama dengan mobile. */
export const BUSINESS_CATEGORY_OPTIONS: { value: string; label: string }[] = [
  { value: "cafe", label: "Cafe & Coffee" },
  { value: "restaurant", label: "Restoran" },
  { value: "rumah_makan", label: "Rumah Makan / Warung" },
  { value: "fast_food", label: "Cepat Saji" },
  { value: "bakery", label: "Bakery & Dessert" },
  { value: "kedai_minuman", label: "Kedai Minuman / Boba" },
  { value: "catering", label: "Katering" },
  { value: "warung_kopi", label: "Warung Kopi / Angkringan" },
  { value: "food_truck", label: "Food Truck" },
  { value: "sport_center", label: "Olahraga & Lapangan" },
  { value: "gaming_hub", label: "Gaming & Rental" },
  { value: "creative_space", label: "Studio Kreatif" },
  { value: "social_space", label: "Ruang Sosial" },
];

/** Label ramah bidang usaha (slug kanonik → label; kustom → apa adanya). */
export function businessCategoryLabel(value?: string): string {
  const v = (value || "").trim();
  return BUSINESS_CATEGORY_OPTIONS.find((o) => o.value === v)?.label ?? v;
}

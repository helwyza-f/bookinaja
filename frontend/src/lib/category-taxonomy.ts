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
  Utensils,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";

// Taksonomi kategori bisnis kanonik — SATU sumber kebenaran untuk web,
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
};

// Kategori F&B kanonik (mirror _catIsMakan mobile).
const MAKAN = new Set([
  "cafe",
  "restaurant",
  "rumah_makan",
  "fast_food",
  "bakery",
  "kedai_minuman",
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

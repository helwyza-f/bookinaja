"use client";

import { cn } from "@/lib/utils";
import { categoryIcon, categoryShortLabel } from "@/lib/category-taxonomy";

// Baris kategori Jelajah - ikon bubble + label pendek, konsisten dengan mobile.
// Dipakai di customer web (/discovery, /user/me). `categories` termasuk sentinel
// "Semua" di posisi pertama; nilai selain itu adalah slug kategori bisnis.
export function DiscoveryCategoryTiles({
  categories,
  activeCategory,
  onChange,
  className,
}: {
  categories: string[];
  activeCategory: string;
  onChange: (category: string) => void;
  className?: string;
}) {
  if (categories.length <= 1) return null;
  return (
    <div
      className={cn(
        "flex gap-3 overflow-x-auto pb-1 scrollbar-none",
        className,
      )}
    >
      {categories.map((category) => {
        const Icon = categoryIcon(category);
        const active = activeCategory === category;
        // Pill inline (ikon + label penuh, auto-width) - tak truncate berapa pun
        // panjang label, konsisten dengan mobile.
        return (
          <button
            key={category}
            type="button"
            onClick={() => onChange(category)}
            aria-pressed={active}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition-all",
              active
                ? "bg-blue-600 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,0.6)]"
                : "border border-slate-200 bg-white text-slate-700 hover:border-blue-300 dark:border-white/10 dark:bg-[#10141f] dark:text-slate-200",
            )}
          >
            <Icon className={cn("h-4 w-4", active ? "text-white" : "text-blue-600 dark:text-blue-300")} />
            {categoryShortLabel(category)}
          </button>
        );
      })}
    </div>
  );
}

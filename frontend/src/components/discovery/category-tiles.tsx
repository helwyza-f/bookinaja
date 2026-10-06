"use client";

import { cn } from "@/lib/utils";
import { categoryIcon, categoryShortLabel } from "@/lib/category-taxonomy";

// Baris kategori Jelajah — ikon bubble + label pendek, konsisten dengan mobile.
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
        return (
          <button
            key={category}
            type="button"
            onClick={() => onChange(category)}
            className="group/tile flex shrink-0 flex-col items-center gap-2"
            aria-pressed={active}
          >
            <span
              className={cn(
                "flex h-14 w-14 items-center justify-center rounded-2xl transition-all",
                active
                  ? "bg-blue-600 text-white shadow-[0_10px_22px_-8px_rgba(37,99,235,0.6)]"
                  : "border border-slate-200 bg-white text-blue-600 group-hover/tile:border-blue-300 group-hover/tile:shadow-sm dark:border-white/10 dark:bg-[#10141f]",
              )}
            >
              <Icon className="h-6 w-6" />
            </span>
            <span
              className={cn(
                "max-w-[4.5rem] truncate text-xs font-semibold",
                active ? "text-blue-700 dark:text-blue-300" : "text-slate-600 dark:text-slate-300",
              )}
            >
              {categoryShortLabel(category)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

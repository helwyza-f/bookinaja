"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/** Tombol kategori paket; bisa digeser di layar sempit. */
export function PackageGroupTabs({
  groups,
  active,
  onChange,
  primaryColor,
  textClass,
}: {
  groups: string[];
  active: string;
  onChange: (group: string) => void;
  primaryColor: string;
  textClass?: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);

  // Kategori terpilih selalu terlihat, tanpa menggeser halaman.
  useEffect(() => {
    const row = rowRef.current;
    const tab = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !tab) return;
    row.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.clientWidth) / 2, behavior: "smooth" });
  }, [active]);

  return (
    <div
      ref={rowRef}
      role="group"
      aria-label="Kategori paket"
      className="relative flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] md:flex-wrap [&::-webkit-scrollbar]:hidden"
    >
      {groups.map((group) => {
        const on = group === active;
        return (
          <button
            key={group}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(group)}
            className={cn(
              "h-11 shrink-0 whitespace-nowrap rounded-xl border-2 px-4 text-xs font-semibold uppercase transition-colors",
              !on && "border-slate-200 dark:border-white/10",
              textClass,
            )}
            style={on ? { borderColor: primaryColor, backgroundColor: `color-mix(in srgb, ${primaryColor} 12%, transparent)` } : undefined}
          >
            {group}
          </button>
        );
      })}
    </div>
  );
}

"use client";

// Sub-tab dalam "Aktivitas" (nav pill menyatukan Aktif & Riwayat, seperti
// mobile). Menjaga Riwayat tetap terjangkau setelah entri nav terpisah dihapus.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/user/me/active", label: "Aktif" },
  { href: "/user/me/history", label: "Riwayat" },
];

export function ActivityTabs() {
  const pathname = usePathname();
  return (
    <div className="mb-4 flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.06]">
      {TABS.map((t) => {
        const active = pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            prefetch={false}
            className={cn(
              "flex-1 rounded-lg py-1.5 text-center text-[13px] font-semibold transition-all",
              active
                ? "bg-white text-slate-900 shadow-sm dark:bg-white/10 dark:text-white"
                : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}

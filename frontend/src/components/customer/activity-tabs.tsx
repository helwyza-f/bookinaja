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
    <div className="mb-3 flex gap-1 rounded-full border border-[#E2E6EE] bg-white p-1 dark:border-white/10 dark:bg-[#0b0f19]">
      {TABS.map((t) => {
        const active = pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            prefetch={false}
            className={cn(
              "flex-1 rounded-full py-2 text-center text-[13px] font-bold transition-all",
              active
                ? "bg-[#2F6BFF] text-white shadow-sm"
                : "text-[#8A93A8] hover:text-[#2F6BFF] dark:text-slate-400",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}

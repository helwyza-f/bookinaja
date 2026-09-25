"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Moon, ReceiptText, Sun, User } from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";

// Navigasi sisi customer web = pill mengambang 3-tab, MIRROR app mobile
// (Jelajah · Aktivitas · Profil). "Aktivitas" menyatukan transaksi Aktif &
// Riwayat (sub-tab di dalam halaman). Konsisten & mudah dikenali lintas
// platform. Lihat customer_home_shell.dart + customer_floating_nav.dart.

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  match: (p: string) => boolean;
};

const NAV: NavItem[] = [
  { href: "/user/me", label: "Jelajah", icon: Compass, match: (p) => p === "/user/me" },
  {
    href: "/user/me/active",
    label: "Aktivitas",
    icon: ReceiptText,
    // Detail booking & order adalah turunan Aktivitas — jaga tab tetap aktif di
    // sana agar nav tak "kosong" (semua ikon kecil tanpa yang aktif).
    match: (p) =>
      p.startsWith("/user/me/active") ||
      p.startsWith("/user/me/history") ||
      p.startsWith("/user/me/bookings") ||
      p.startsWith("/user/me/orders"),
  },
  {
    href: "/user/me/settings",
    label: "Profil",
    icon: User,
    match: (p) => p.startsWith("/user/me/settings"),
  },
];

export function CustomerPortalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const meta = resolveHeaderMeta(pathname);
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <div className="min-h-screen bg-[#EEF1F6] text-[#0D1526] transition-colors dark:bg-[#060911] dark:text-white">
      {/* Header ringkas */}
      <div className="sticky top-0 z-40 border-b border-[#E2E6EE] bg-white/90 backdrop-blur-xl dark:border-white/10 dark:bg-[#060911]/90">
        <div className="mx-auto flex h-14 max-w-2xl items-center justify-between gap-3 px-4">
          <div className="min-w-0">
            <div className="text-[10px] font-black uppercase tracking-[0.22em] text-[#2F6BFF]">
              {meta.eyebrow}
            </div>
            <div className="truncate text-sm font-bold tracking-tight text-[#0D1526] dark:text-white">
              {meta.title}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTheme(isDark ? "light" : "dark")}
            aria-label="Ubah tema"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E2E6EE] bg-white text-[#475069] transition hover:text-[#0D1526] dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <main className="mx-auto w-full max-w-2xl px-3 pb-28 pt-3 md:px-4">{children}</main>

      {/* Pill mengambang bawah-tengah (mobile-style) */}
      <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-4">
        <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-[#E2E6EE] bg-white/95 p-1.5 shadow-[0_16px_40px_rgba(15,23,42,0.16)] backdrop-blur-xl dark:border-white/10 dark:bg-[#0b0f19]/95">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                className={cn(
                  "flex items-center gap-2 rounded-full px-4 py-2.5 text-[12px] font-bold transition-all",
                  active
                    ? "bg-[#2F6BFF] text-white shadow-sm"
                    : "text-[#8A93A8] hover:text-[#2F6BFF] dark:text-slate-400",
                )}
              >
                <Icon className="h-[18px] w-[18px]" />
                <span className={cn(active ? "inline" : "hidden sm:inline")}>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function resolveHeaderMeta(pathname: string) {
  if (pathname.startsWith("/user/me/orders/") && pathname.includes("/payment")) {
    return { eyebrow: "Customer", title: "Pembayaran Order" };
  }
  if (pathname.startsWith("/user/me/orders/")) return { eyebrow: "Customer", title: "Detail Order" };
  if (pathname.startsWith("/user/me/bookings/") && pathname.includes("/payment")) {
    return { eyebrow: "Customer", title: "Pembayaran" };
  }
  if (pathname.startsWith("/user/me/bookings/") && pathname.includes("/live")) {
    return { eyebrow: "Customer", title: "Live" };
  }
  if (pathname.startsWith("/user/me/bookings/")) return { eyebrow: "Customer", title: "Detail Booking" };
  if (pathname.startsWith("/user/me/active")) return { eyebrow: "Customer", title: "Aktivitas" };
  if (pathname.startsWith("/user/me/history")) return { eyebrow: "Customer", title: "Aktivitas" };
  if (pathname.startsWith("/user/me/settings")) return { eyebrow: "Customer", title: "Profil" };
  return { eyebrow: "Customer", title: "Jelajah" };
}

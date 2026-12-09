"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, MapPinned, Moon, ReceiptText, Sun, User } from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";
import { NotificationBell } from "@/components/customer/notification-bell";

// Navigasi sisi customer web = tab-bar 4-tab, MIRROR app mobile
// (Beranda · Aktivitas · Tempat · Profil). Notifikasi lewat lonceng di header
// (bukan tab). Kartu Loyalti hidup di dalam Profil. "Aktivitas" menyatukan
// transaksi Aktif & Riwayat. Lihat customer_home_shell.dart.

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  match: (p: string) => boolean;
};

const NAV: NavItem[] = [
  { href: "/user/me", label: "Beranda", icon: Home, match: (p) => p === "/user/me" },
  {
    href: "/user/me/active",
    label: "Aktivitas",
    icon: ReceiptText,
    // Detail booking & order adalah turunan Aktivitas - jaga tab tetap aktif di
    // sana agar nav tak "kosong" (semua ikon kecil tanpa yang aktif).
    match: (p) =>
      p.startsWith("/user/me/active") ||
      p.startsWith("/user/me/history") ||
      p.startsWith("/user/me/bookings") ||
      p.startsWith("/user/me/orders"),
  },
  {
    href: "/user/me/places",
    label: "Tempat",
    icon: MapPinned,
    match: (p) =>
      p.startsWith("/user/me/places") || p.startsWith("/user/me/favorites") || p.startsWith("/user/me/explore"),
  },
  {
    href: "/user/me/profile",
    label: "Profil",
    icon: User,
    // Kartu Loyalti, Kelola Akun & Notifikasi adalah turunan Profil.
    match: (p) =>
      p.startsWith("/user/me/profile") ||
      p.startsWith("/user/me/settings") ||
      p.startsWith("/user/me/loyalty") ||
      p.startsWith("/user/me/notifications"),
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
          <div className="flex items-center gap-2">
            <NotificationBell />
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
      </div>

      <main className="mx-auto w-full max-w-2xl px-3 pb-24 pt-3 md:px-4">{children}</main>

      {/* Bar docked bawah (mirror tab-bar mobile): semua tab ikon + label. */}
      <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-[#E2E6EE] bg-white/95 backdrop-blur-xl dark:border-white/10 dark:bg-[#060911]/95">
        <div className="mx-auto flex max-w-2xl items-stretch justify-around px-2 pb-[env(safe-area-inset-bottom)] pt-1.5">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-1 flex-col items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-bold transition-colors",
                  active
                    ? "text-[#2F6BFF]"
                    : "text-[#8A93A8] hover:text-[#2F6BFF] dark:text-slate-400",
                )}
              >
                <Icon className="h-[22px] w-[22px]" />
                <span>{item.label}</span>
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
  if (pathname.startsWith("/user/me/loyalty")) return { eyebrow: "Customer", title: "Kartu Loyalti" };
  if (pathname.startsWith("/user/me/places")) return { eyebrow: "Customer", title: "Tempat" };
  if (pathname.startsWith("/user/me/favorites")) return { eyebrow: "Customer", title: "Favorit" };
  if (pathname.startsWith("/user/me/notifications")) return { eyebrow: "Customer", title: "Notifikasi" };
  if (pathname.startsWith("/user/me/explore")) return { eyebrow: "Customer", title: "Peta" };
  if (pathname.startsWith("/user/me/settings")) return { eyebrow: "Customer", title: "Kelola Akun" };
  if (pathname.startsWith("/user/me/profile")) return { eyebrow: "Customer", title: "Profil" };
  return { eyebrow: "Customer", title: "Beranda" };
}

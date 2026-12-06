// Pengaturan lanjutan - mirror advanced_settings_screen.dart mobile: kumpulan
// setelan jarang-dibuka (mode aplikasi, akun owner, log aktivitas) diciutkan
// dari hub "Lainnya". "Umpan balik & suara" (haptic/suara efek) khusus mobile
// - tak ada padanannya di web.
"use client";

import Link from "next/link";
import {
  ArrowRight,
  History,
  LayoutGrid,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { getAdminRouteGate } from "@/lib/admin-access";

type Tile = {
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
};

const TILES: Tile[] = [
  {
    href: "/admin/settings/menu",
    label: "Mode Aplikasi",
    hint: "Booking, kasir, atau keduanya",
    icon: LayoutGrid,
  },
  {
    href: "/admin/settings/akun",
    label: "Akun owner",
    hint: "Password, email, linked accounts",
    icon: UserCog,
  },
  {
    href: "/admin/settings/log-aktivitas",
    label: "Log aktivitas",
    hint: "Siapa mengubah apa & kapan",
    icon: History,
  },
];

export default function AdvancedSettingsPage() {
  const { user } = useAdminSession();
  const tiles = TILES.filter((t) => getAdminRouteGate(t.href, user).visible);

  return (
    <div className="mx-auto max-w-2xl">
      <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-[#0f0f17]">
        {tiles.map((tile) => (
          <Link
            key={tile.href}
            href={tile.href}
            className="group flex items-center gap-3 px-4 py-3.5 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
              <tile.icon className="h-[18px] w-[18px]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-950 dark:text-white">
                {tile.label}
              </div>
              <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                {tile.hint}
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500 dark:text-slate-600 dark:group-hover:text-slate-400" />
          </Link>
        ))}
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import {
  ArrowRight,
  BriefcaseBusiness,
  Layers3,
  LifeBuoy,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { settingsNavItems } from "@/components/dashboard/admin-nav-config";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { getAdminRouteGate } from "@/lib/admin-access";

type SettingsBucket = {
  title: string;
  description: string;
  items: Array<{
    label: string;
    href: string;
    hint?: string;
    icon: LucideIcon;
    locked?: boolean;
    requiredPlanLabel?: string;
  }>;
};

export default function SettingsIndexPage() {
  const { user, appMode } = useAdminSession();

  const visibleItems = settingsNavItems
    .filter((item) => !item.modes || item.modes.includes(appMode))
    .map((item) => {
      const gate = getAdminRouteGate(item.href, user);
      if (!gate.visible) return null;
      return {
        label: item.label,
        href: item.href,
        hint: item.hint,
        icon: item.icon,
        locked: gate.lockedByPlan,
        requiredPlanLabel: gate.requiredPlanLabel,
        group: item.group || "system",
      };
    })
    .filter(Boolean) as Array<{
      label: string;
      href: string;
      hint?: string;
      icon: LucideIcon;
      locked?: boolean;
      requiredPlanLabel?: string;
      group: string;
    }>;

  // Item hub yang tak ada di settingsNavItems (mereka hidup di utility/sidebar),
  // tapi mobile `more_hub` menampilkannya di daftar setelan — dimunculkan di sini
  // untuk parity: Profil bisnis (Tampilan & Halaman) + Bantuan (standalone).
  type HubItem = (typeof visibleItems)[number];
  const extraTile = (
    label: string,
    href: string,
    hint: string,
    icon: LucideIcon,
    group: string,
  ): HubItem | null => {
    const gate = getAdminRouteGate(href, user);
    if (!gate.visible) return null;
    return {
      label,
      href,
      hint,
      icon,
      locked: gate.lockedByPlan,
      requiredPlanLabel: gate.requiredPlanLabel,
      group,
    };
  };

  const profilBisnisTile = extraTile(
    "Profil bisnis",
    "/admin/brand",
    "Identitas, jam, branding, tema, landing",
    BriefcaseBusiness,
    "appearance",
  );
  const bantuanTile = extraTile(
    "Bantuan & Dukungan",
    "/admin/help",
    "FAQ, kontak & panduan",
    LifeBuoy,
    "help",
  );

  // Grup niat (mirror more_hub mobile) — lihat docs/webapp-revamp-plan.md Fase 3.
  const buckets: SettingsBucket[] = [
    {
      title: "Kelola",
      description: "Data pelanggan dan hubungan bisnis kamu.",
      items: visibleItems.filter((item) => item.group === "manage"),
    },
    {
      title: "Jualan & Layanan",
      description: "Promo, voucher, dan kebijakan layanan ke pelanggan.",
      items: visibleItems.filter((item) => item.group === "sell"),
    },
    {
      title: "Keuangan",
      description: "Pembayaran, metode & gateway, kebijakan, dan nota.",
      items: visibleItems.filter((item) => item.group === "finance"),
    },
    {
      title: "Tampilan & Halaman",
      description: "Profil bisnis, feed, dan konten yang dilihat pelanggan.",
      items: [
        ...(profilBisnisTile ? [profilBisnisTile] : []),
        ...visibleItems.filter((item) => item.group === "appearance"),
      ],
    },
    {
      title: "Sistem & Akun",
      description: "Akun, billing, staf & akses, mode aplikasi, dan alat sistem lain.",
      items: visibleItems.filter((item) => item.group === "system"),
    },
    {
      title: "Bantuan & Dukungan",
      description: "FAQ, kontak, dan panduan pemakaian.",
      items: bantuanTile ? [bantuanTile] : [],
    },
  ].filter((bucket) => bucket.items.length > 0);

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-16">
      <section>
        <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
          <Layers3 className="h-3.5 w-3.5" />
          Settings
        </div>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
          Atur bisnis kamu dari sini
        </h1>
        <p className="mt-1.5 text-sm leading-6 text-slate-500 dark:text-slate-400">
          Semua pengaturan penting dikumpulkan di satu halaman supaya lebih gampang dicari.
        </p>
      </section>

      {buckets.map((bucket) => (
        <section key={bucket.title} className="space-y-2.5">
          <h2 className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">
            {bucket.title}
          </h2>
          <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-[#0f0f17]">
            {bucket.items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="group flex items-center gap-3 px-4 py-3.5 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
                  <item.icon className="h-[18px] w-[18px]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-sm font-semibold text-slate-950 dark:text-white">{item.label}</div>
                    {item.locked ? (
                      <Badge className="rounded-full border-0 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                        {item.requiredPlanLabel || "Upgrade"}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                    {item.hint || "Buka pengaturan ini"}
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500 dark:text-slate-600 dark:group-hover:text-slate-400" />
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

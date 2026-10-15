// Hub tunggal "Lainnya" (webapp-ia-redesign F2) — mirror more_hub.dart mobile.
// SATU halaman berisi semua modul di luar nav harian, dikelompokkan per niat
// (KELOLA / OPERASIONAL & JUALAN / KEUANGAN / TAMPILAN & HALAMAN / SISTEM &
// AKUN / BANTUAN). Menggantikan 3 permukaan lama (collapsible "Lainnya" di
// sidebar + index Settings ber-sidebar + area Growth). Tile gated mode +
// permission + plan (badge Upgrade).
"use client";

import Link from "next/link";
import {
  ArrowRight,
  BriefcaseBusiness,
  Gift,
  LifeBuoy,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  type AdminNavItem,
  growthNavItems,
  navItemAllowedForCategory,
  navLabel,
  operationalNavItems,
  settingsNavItems,
} from "@/components/dashboard/admin-nav-config";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { getAdminRouteGate } from "@/lib/admin-access";

type HubItem = {
  label: string;
  href: string;
  hint?: string;
  icon: LucideIcon;
  locked?: boolean;
  requiredPlanLabel?: string;
  group: NonNullable<AdminNavItem["group"]> | "help";
};

type HubBucket = { key: HubItem["group"]; title: string };

// Urutan grup niat (mirror more_hub mobile).
const HUB_BUCKETS: HubBucket[] = [
  { key: "manage", title: "Kelola" },
  { key: "sell", title: "Operasional & Jualan" },
  { key: "finance", title: "Keuangan" },
  { key: "appearance", title: "Tampilan & Halaman" },
  { key: "system", title: "Sistem & Akun" },
  { key: "help", title: "Bantuan & Dukungan" },
];

export default function AdminMoreHubPage() {
  const { user, appMode, growthVisible, tenantCategory, offersSelfOrder } = useAdminSession();

  // Sumber tile hub = item sekunder operasional (katalog/master data, analitik,
  // biaya) + seluruh settingsNavItems + growth (bila aktif) + tile ekstra yang
  // hidup di utility sidebar (profil bisnis, page builder, refer, bantuan).
  const sources: AdminNavItem[] = [
    ...operationalNavItems.filter((item) => item.secondary),
    ...settingsNavItems,
    ...(growthVisible ? growthNavItems : []),
    {
      label: "Profil bisnis",
      href: "/admin/brand",
      icon: BriefcaseBusiness,
      hint: "Identitas, jam, branding, tema, landing",
      group: "appearance",
    },
    {
      label: "Page Builder",
      href: "/admin/page-builder",
      icon: Wand2,
      hint: "Susun halaman bisnis",
      group: "appearance",
    },
    {
      label: "Refer & Earn",
      href: "/admin/referral",
      icon: Gift,
      hint: "Ajak teman, dapat bonus",
      group: "manage",
    },
  ];

  const items: HubItem[] = sources
    .filter((item) => !item.modes || item.modes.includes(appMode))
    .filter((item) => navItemAllowedForCategory(item, offersSelfOrder))
    .map((item): HubItem | null => {
      const gate = getAdminRouteGate(item.href, user);
      if (!gate.visible) return null;
      return {
        label: navLabel(item, tenantCategory),
        href: item.href,
        hint: item.hint,
        icon: item.icon,
        locked: gate.lockedByPlan,
        requiredPlanLabel: gate.requiredPlanLabel,
        group: item.group ?? "system",
      };
    })
    .filter((item): item is HubItem => item !== null);

  // Bantuan tile (standalone, di luar settingsNavItems).
  const bantuanGate = getAdminRouteGate("/admin/help", user);
  if (bantuanGate.visible) {
    items.push({
      label: "Bantuan & Dukungan",
      href: "/admin/help",
      hint: "FAQ, kontak & panduan",
      icon: LifeBuoy,
      locked: bantuanGate.lockedByPlan,
      requiredPlanLabel: bantuanGate.requiredPlanLabel,
      group: "help",
    });
  }

  const buckets = HUB_BUCKETS.map((bucket) => ({
    ...bucket,
    items: items.filter((item) => item.group === bucket.key),
  })).filter((bucket) => bucket.items.length > 0);

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-3 pb-16 pt-1 md:px-4">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
          Lainnya
        </h1>
        <p className="mt-1.5 text-sm leading-6 text-slate-500 dark:text-slate-400">
          Semua modul di luar kerja harian — dikelompokkan supaya gampang dicari.
        </p>
      </section>

      {buckets.map((bucket) => (
        <section key={bucket.key} className="space-y-2.5">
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
                    <div className="text-sm font-semibold text-slate-950 dark:text-white">
                      {item.label}
                    </div>
                    {item.locked ? (
                      <Badge className="rounded-full border-0 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                        {item.requiredPlanLabel || "Upgrade"}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                    {item.hint || "Buka modul ini"}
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

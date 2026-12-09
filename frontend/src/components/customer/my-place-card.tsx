"use client";

// Kartu "Tempat langgananmu" - memakai kartu Jelajah (banner + logo) supaya
// menonjol, plus strip program loyalti bila customer punya kartu di bisnis itu.

import Link from "next/link";
import { Sparkles } from "lucide-react";
import { DiscoveryTenantCard } from "@/components/discovery/discovery-tenant-card";
import type { DiscoveryTenant } from "@/lib/discovery";
import { getTenantUrl } from "@/lib/tenant";

export type MyPlace = {
  tenant_id: string;
  slug: string;
  name: string;
  logo_url?: string | null;
  banner_url?: string | null;
  business_category?: string | null;
  city?: string | null;
  visits: number;
};

export type PlaceLoyalty = {
  kind: string;
  tenant_id: string;
  tenant_name: string;
  primary: { value: string; label: string };
  progress?: { current: number; target: number };
  reward_ready: boolean;
  rp_per_point?: number;
};

function toTenant(p: MyPlace): DiscoveryTenant {
  return {
    id: p.tenant_id,
    tenant_id: p.tenant_id,
    name: p.name,
    slug: p.slug,
    logo_url: p.logo_url ?? undefined,
    banner_url: p.banner_url ?? undefined,
    business_category: p.business_category ?? undefined,
    city: p.city ?? undefined,
  };
}

export function loyaltyLine(c: PlaceLoyalty) {
  const isPoints = c.kind === "points";
  const balance = Number(c.primary?.value) || 0;
  const target = Math.max(1, Math.round(c.progress?.target ?? 1));
  const current = Math.min(target, Math.round(c.progress?.current ?? 0));
  const value = isPoints ? `${balance.toLocaleString("id-ID")} poin` : `${current}/${target} stempel`;
  const valueRp = isPoints ? balance * (c.rp_per_point ?? 0) : 0;
  const sub = c.reward_ready
    ? "Hadiah siap ditukar 🎁"
    : isPoints
      ? valueRp > 0
        ? `≈ Rp${valueRp.toLocaleString("id-ID")} buat diskon`
        : "Kumpulkan poin tiap transaksi"
      : current >= target
        ? "Siap ditukar! 🎉"
        : `${target - current} lagi dapat hadiah`;
  return { value, sub, pct: isPoints ? null : Math.round((current / target) * 100) };
}

export function MyPlaceCard({ place, loyalty, priority }: { place: MyPlace; loyalty?: PlaceLoyalty; priority?: boolean }) {
  const l = loyalty ? loyaltyLine(loyalty) : null;
  return (
    <div className="space-y-2">
      <DiscoveryTenantCard tenant={toTenant(place)} href={getTenantUrl(place.slug)} priority={priority} showFavorite />
      {l && loyalty ? (
        <Link
          href={`/user/me/loyalty/${loyalty.tenant_id}`}
          className="flex items-center gap-3 rounded-xl border border-amber-200/70 bg-amber-50/70 px-3 py-2.5 dark:border-amber-500/20 dark:bg-amber-500/10"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Program loyalti</span>
              <span className="ml-auto text-xs font-bold text-slate-900 dark:text-white">{l.value}</span>
            </div>
            {l.pct !== null ? (
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-amber-100 dark:bg-white/10">
                <div className="h-full rounded-full bg-amber-500" style={{ width: `${l.pct}%` }} />
              </div>
            ) : null}
            <div className="mt-0.5 truncate text-[11px] font-semibold text-amber-700 dark:text-amber-300">{l.sub}</div>
          </div>
        </Link>
      ) : null}
    </div>
  );
}

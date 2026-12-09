"use client";

// Kartu "Tempat langgananmu" - memakai kartu Jelajah (banner + logo) supaya
// menonjol, plus strip program loyalti bila customer punya kartu di bisnis itu.

import Link from "next/link";
import { Sparkles } from "lucide-react";
import { getTenantUrl } from "@/lib/tenant";

export type MyPlace = {
  tenant_id: string;
  slug: string;
  name: string;
  logo_url?: string | null;
  banner_url?: string | null;
  business_category?: string | null;
  city?: string | null;
  tagline?: string | null;
  brand_color?: string | null;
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

function hexOk(c?: string | null) {
  return c && /^#[0-9a-f]{6}$/i.test(c) ? c : "#2563eb";
}

/** Kartu bergaya landing bisnis: banner penuh + warna brand + logo, loyalti
 *  menyatu di dalam kartu, CTA "Booking lagi". */
export function MyPlaceCard({ place, loyalty }: { place: MyPlace; loyalty?: PlaceLoyalty; priority?: boolean }) {
  const brand = hexOk(place.brand_color);
  const l = loyalty ? loyaltyLine(loyalty) : null;
  const href = getTenantUrl(place.slug);
  return (
    <div
      className="relative overflow-hidden rounded-3xl text-white shadow-lg"
      style={{ backgroundColor: brand }}
    >
      {place.banner_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={place.banner_url} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : null}
      <div
        className="absolute inset-0"
        style={{ background: `linear-gradient(180deg, ${brand}33 0%, ${brand}cc 55%, ${brand} 100%)` }}
      />
      <a href={href} className="relative block px-5 pb-4 pt-5">
        <div className="flex items-center gap-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white text-lg font-black shadow-md" style={{ color: brand }}>
            {place.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={place.logo_url} alt="" className="h-full w-full object-contain p-1" />
            ) : (
              place.name.slice(0, 1).toUpperCase()
            )}
          </div>
          <span className="ml-auto rounded-full bg-black/25 px-2.5 py-1 text-[11px] font-semibold backdrop-blur">
            {place.visits > 1 ? `${place.visits}x ke sini` : "Pernah ke sini"}
          </span>
        </div>
        <div className="mt-16">
          {place.tagline ? (
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-white/80">{place.tagline}</p>
          ) : null}
          <h3 className="mt-1 text-2xl font-black leading-tight tracking-tight drop-shadow">{place.name}</h3>
          {place.city ? <p className="mt-0.5 text-sm text-white/80">{place.city}</p> : null}
        </div>
      </a>
      <div className="relative space-y-3 px-5 pb-5">
        {l && loyalty ? (
          <Link
            href={`/user/me/loyalty/${loyalty.tenant_id}`}
            className="block rounded-2xl bg-white/15 p-3 backdrop-blur-md ring-1 ring-white/20"
          >
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Sparkles className="h-3.5 w-3.5" />
              Kartu loyalti
              <span className="ml-auto font-black">{l.value}</span>
            </div>
            {l.pct !== null ? (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/25">
                <div className="h-full rounded-full bg-white" style={{ width: `${l.pct}%` }} />
              </div>
            ) : null}
            <div className="mt-1.5 text-xs font-semibold text-white/90">{l.sub}</div>
          </Link>
        ) : null}
        <a
          href={href}
          className="flex h-11 items-center justify-center rounded-2xl bg-white text-sm font-bold shadow"
          style={{ color: brand }}
        >
          Booking lagi
        </a>
      </div>
    </div>
  );
}

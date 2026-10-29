"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Flame, Heart, LayoutGrid, MapPin } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useFavorites } from "@/lib/favorites";
import { categoryShortLabel } from "@/lib/category-taxonomy";
import {
  type DiscoveryTenant,
  discoveryTypeLabel,
  getDiscoveryItemImage,
  getDiscoveryItemTags,
  getDiscoveryFallbackCover,
  isNextOptimizableImage,
  tenantLocationLabel,
} from "@/lib/discovery";

// Kartu tenant Jelajah — paritas dengan _TenantCard mobile:
// hero foto 192px (badge jenis kiri-atas di scrim gelap, promo kiri-bawah) +
// body (nama → kategori · buka/tutup → lokasi → "mulai Rp…" → chip kapabilitas).

const rupiah = (value: number) => new Intl.NumberFormat("id-ID").format(value);

// "23:00" → "23.00" (format jam gaya Indonesia). null bila tak lengkap.
function formatClock(value?: string): string | null {
  const m = /^(\d{1,2}):(\d{2})/.exec((value ?? "").trim());
  if (!m) return null;
  return `${m[1].padStart(2, "0")}.${m[2]}`;
}

function parseMinutes(value?: string): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

// Buka sekarang? null bila jam tak lengkap. Dukung jam lewat tengah malam.
function isOpenNow(open?: string, close?: string): boolean | null {
  const start = parseMinutes(open);
  const end = parseMinutes(close);
  if (start === null || end === null) return null;
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  if (start === end) return true; // buka 24 jam
  if (end > start) return cur >= start && cur < end;
  return cur >= start || cur < end; // lewat tengah malam
}

function CapabilityChip({ label, tone }: { label: string; tone: "blue" | "amber" }) {
  return (
    <span
      className={cn(
        "rounded-lg px-2.5 py-1 text-[11px] font-semibold",
        tone === "blue"
          ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
          : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
      )}
    >
      {label}
    </span>
  );
}

export function DiscoveryTenantCard({
  tenant,
  href,
  onVisible,
  onClick,
  priority = false,
  showFavorite = false,
}: {
  tenant: DiscoveryTenant;
  href: string;
  onVisible?: () => void;
  onClick?: () => void;
  priority?: boolean;
  showFavorite?: boolean;
}) {
  const trackedRef = useRef(false);
  useEffect(() => {
    if (trackedRef.current) return;
    trackedRef.current = true;
    onVisible?.();
  }, [onVisible]);

  const { isFavorite, toggle } = useFavorites();
  const [busyFav, setBusyFav] = useState(false);
  const favTenantId = tenant.tenant_id || tenant.id;
  const faved = isFavorite(favTenantId);

  const onToggleFav = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busyFav) return;
    setBusyFav(true);
    try {
      const now = await toggle(favTenantId);
      toast.info(now ? "Ditambahkan ke favorit" : "Dihapus dari favorit");
    } catch {
      toast.error("Gagal memperbarui favorit");
    } finally {
      setBusyFav(false);
    }
  };

  const cover = getDiscoveryItemImage(tenant);
  const badge = discoveryTypeLabel(tenant);
  const location = tenantLocationLabel(tenant);
  const open = isOpenNow(tenant.open_time, tenant.close_time);
  const category = tenant.business_category || tenant.business_type || "";
  const price = tenant.starting_price && tenant.starting_price > 0 ? tenant.starting_price : 0;

  // #3 Tag pembeda: pakai discovery_tags/feed_tags tenant (maks 3) bila ada —
  // menggantikan chip kapabilitas generik yang bikin semua kartu terlihat sama.
  const diffTags = getDiscoveryItemTags(tenant).filter((t) => t && t.trim()).slice(0, 3);
  // #1 Social proof jujur (bukan rating palsu — sistem ulasan belum ada):
  // jumlah unit yang bisa di-booking → sinyal skala/ketersediaan.
  const unitCount = tenant.offers_booking && tenant.resource_count && tenant.resource_count > 0
    ? tenant.resource_count
    : 0;

  const subParts: { text: string; className?: string }[] = [];
  if (category) subParts.push({ text: categoryShortLabel(category) });
  if (open !== null) {
    // #2 Status buka menonjol + jam tutup/buka → "buka sekarang" jadi actionable.
    const close = formatClock(tenant.close_time);
    const openAt = formatClock(tenant.open_time);
    subParts.push({
      text: open ? "Buka" : "Tutup",
      className: open ? "font-semibold text-emerald-600" : "font-semibold text-slate-400",
    });
    if (open && close) subParts.push({ text: `tutup ${close}` });
    else if (!open && openAt) subParts.push({ text: `buka ${openAt}` });
  }

  return (
    <a
      href={href}
      onClick={onClick}
      className="group block overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-950 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_18px_40px_-20px_rgba(15,31,74,0.35)] dark:border-white/10 dark:bg-[#10141f] dark:text-white"
    >
      {/* Hero foto */}
      <div className="relative h-48 w-full overflow-hidden">
        {cover ? (
          isNextOptimizableImage(cover) ? (
            <Image
              src={cover}
              alt={tenant.name}
              fill
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 360px"
              priority={priority}
              loading={priority ? undefined : "lazy"}
              className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={cover}
              alt={tenant.name}
              loading={priority ? "eager" : "lazy"}
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          )
        ) : (
          <div
            className="absolute inset-0 flex items-center justify-center bg-cover bg-center"
            style={{ backgroundImage: getDiscoveryFallbackCover(tenant) }}
          >
            <span className="text-3xl font-black text-white/80">
              {tenant.name.trim()?.[0]?.toUpperCase() || "?"}
            </span>
          </div>
        )}
        {/* Badge jenis (scrim gelap, teks putih — bukan uppercase, ikut mobile) */}
        <span className="absolute left-2.5 top-2.5 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-sm">
          {badge}
        </span>
        {/* Tombol favorit (hati) — opsional, pojok kanan-atas hero */}
        {showFavorite && (
          <span
            role="button"
            tabIndex={0}
            aria-label={faved ? "Hapus dari favorit" : "Tambah ke favorit"}
            onClick={onToggleFav}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") onToggleFav(e as unknown as React.MouseEvent);
            }}
            className="absolute right-2.5 top-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/60"
          >
            <Heart className={cn("h-[18px] w-[18px]", faved && "fill-rose-500 text-rose-500")} />
          </span>
        )}
        {/* Promo pill */}
        {tenant.promo_label ? (
          <span className="absolute bottom-2.5 left-2.5 inline-flex max-w-[calc(100%-1.25rem)] items-center gap-1 truncate rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
            <Flame className="h-3 w-3 shrink-0" />
            <span className="truncate">{tenant.promo_label}</span>
          </span>
        ) : null}
      </div>

      {/* Body */}
      <div className="px-3.5 pb-4 pt-3">
        <h3 className="truncate text-base font-bold tracking-tight">{tenant.name}</h3>
        {subParts.length > 0 ? (
          <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
            {subParts.map((part, index) => (
              <span key={index}>
                {index > 0 ? <span className="px-1.5 text-slate-300">·</span> : null}
                <span className={part.className}>{part.text}</span>
              </span>
            ))}
          </p>
        ) : null}
        {location ? (
          <p className="mt-1 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate">{location}</span>
          </p>
        ) : null}
        <div className="mt-2 flex items-center justify-between gap-2">
          {price > 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              mulai <span className="font-bold text-slate-900 dark:text-white">Rp{rupiah(price)}</span>
            </p>
          ) : <span />}
          {/* #1 Social proof jujur: jumlah unit yang bisa di-booking. */}
          {unitCount > 0 ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              <LayoutGrid className="h-3.5 w-3.5 text-slate-400" />
              {unitCount} unit
            </span>
          ) : null}
        </div>
        {diffTags.length > 0 ? (
          // #3 Tag pembeda tenant (keunggulan nyata) — fallback ke kapabilitas.
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {diffTags.map((tag) => (
              <CapabilityChip key={tag} label={tag} tone="blue" />
            ))}
          </div>
        ) : (tenant.offers_booking || tenant.offers_dinein || tenant.offers_catalog) ? (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {tenant.offers_booking ? <CapabilityChip label="Booking" tone="blue" /> : null}
            {tenant.offers_dinein ? (
              <CapabilityChip label="Pesan di meja" tone="amber" />
            ) : tenant.offers_catalog ? (
              <CapabilityChip label="Pesan online" tone="amber" />
            ) : null}
          </div>
        ) : null}
      </div>
    </a>
  );
}

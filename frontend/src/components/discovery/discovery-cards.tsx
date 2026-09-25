"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import {
  ArrowRight,
  CalendarClock,
  Camera,
  MapPin,
  Megaphone,
  PlayCircle,
  Store,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  type DiscoveryTenant,
  formatDiscoveryDuration,
  formatStartingPrice,
  getDiscoveryByline,
  getDiscoveryCardKind,
  getDiscoveryCategoryLabel,
  getDiscoveryFallbackCover,
  getDiscoveryItemBadges,
  getDiscoveryItemImage,
  getDiscoveryItemLabel,
  getDiscoveryItemSummary,
  getDiscoveryItemTitle,
  getDiscoverySurfaceLabel,
  discoveryTypeLabel,
  isNextOptimizableImage,
} from "@/lib/discovery";

export function DiscoverySectionHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="space-y-2">
      <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-blue-600">
        {eyebrow}
      </div>
      <h2 className="text-2xl font-semibold tracking-[-0.035em] text-slate-950 md:text-3xl">
        {title}
      </h2>
      <p className="max-w-2xl text-sm leading-7 text-slate-500">
        {description}
      </p>
    </div>
  );
}

export function DiscoveryCategoryChips({
  categories,
  activeCategory,
  onChange,
  tone = "light",
}: {
  categories: string[];
  activeCategory: string;
  onChange: (category: string) => void;
  tone?: "light" | "dark";
}) {
  return (
    <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
      {categories.map((category) => (
        <button
          key={category}
          onClick={() => onChange(category)}
          className={cn(
            "whitespace-nowrap rounded-full px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.12em] transition-all",
            activeCategory === category
              ? "bg-blue-600 text-white shadow-[0_14px_28px_rgba(37,99,235,0.22)]"
              : tone === "dark"
                ? "bg-white/8 text-slate-200 hover:bg-white/12"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200",
          )}
        >
          {category}
        </button>
      ))}
    </div>
  );
}

export function DiscoverySpotlightCard({
  tenant,
  href,
  ctaLabel,
  stats,
  accent = "blue",
  onVisible,
  onClick,
}: {
  tenant: DiscoveryTenant;
  href: string;
  ctaLabel: string;
  stats: string[];
  accent?: "blue" | "emerald";
  onVisible?: () => void;
  onClick?: () => void;
}) {
  const trackedRef = useRef(false);
  const coverImage = getDiscoveryItemImage(tenant);

  useEffect(() => {
    if (trackedRef.current) return;
    trackedRef.current = true;
    onVisible?.();
  }, [onVisible]);

  const isBusiness = tenant.item_kind !== "post";
  const accentClass =
    accent === "emerald"
      ? "from-emerald-500/28 via-emerald-300/10 to-transparent"
      : "from-blue-500/22 via-blue-300/8 to-transparent";

  return (
    <Card className="overflow-hidden rounded-[1.5rem] border-0 bg-slate-950 text-white shadow-[0_18px_48px_rgba(15,23,42,0.14)]">
      <CardContent className="relative p-0">
        <div
          className="absolute inset-0 bg-cover bg-center opacity-45"
          style={{
            backgroundImage: coverImage
              ? `url(${coverImage})`
              : getDiscoveryFallbackCover(tenant),
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-tr from-black/80 via-black/55 to-white/5" />
        <div className={cn("absolute inset-0 bg-gradient-to-r", accentClass)} />
        <div className="relative z-10 flex min-h-[320px] flex-col justify-between p-5 md:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <DiscoveryTypeChip tenant={tenant} />
              <Badge className="rounded-full bg-white/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-white">
                {formatDiscoveryDisplayLabel(getDiscoverySurfaceLabel(tenant))}
              </Badge>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/10 px-3 py-2 text-right">
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/70">
                {isBusiness ? "Mulai" : "Format"}
              </div>
              <div className="mt-1 text-sm font-semibold text-white">
                {isBusiness
                  ? formatStartingPrice(tenant.starting_price)
                  : formatDiscoveryDuration(tenant.post_duration_seconds) || "Konten"}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/72">
              {formatDiscoveryDisplayLabel(getDiscoveryByline(tenant))}
            </div>
            <div className="space-y-3">
              <h3 className="max-w-3xl text-2xl font-semibold leading-[1.08] tracking-[-0.04em] md:text-3xl">
                {getDiscoveryItemTitle(tenant)}
              </h3>
              <p className="max-w-2xl text-sm leading-7 text-white/85 md:text-base">
                {getDiscoveryItemSummary(tenant)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {getDiscoveryItemBadges(tenant).slice(0, 3).map((item) => (
                <span
                  key={item}
                  className="rounded-full bg-white/12 px-3 py-1 text-[11px] font-semibold text-white/92"
                >
                  {item}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="grid gap-2 text-sm text-white/72 md:grid-cols-3">
              {stats.slice(0, 3).map((item) => (
                <span key={item}>{item}</span>
              ))}
            </div>
            <Button asChild className="h-11 rounded-2xl bg-white text-slate-950 hover:bg-white/90">
              <a href={href} onClick={onClick}>
                {ctaLabel}
                <ArrowRight className="ml-2 h-4 w-4" />
              </a>
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function DiscoveryShowcaseCard({
  tenant,
  href,
  ctaLabel,
  meta,
  stat,
  tone = "blue",
  onVisible,
  onClick,
}: {
  tenant: DiscoveryTenant;
  href: string;
  ctaLabel: string;
  meta: string;
  stat: string;
  tone?: "blue" | "emerald" | "amber";
  onVisible?: () => void;
  onClick?: () => void;
}) {
  const trackedRef = useRef(false);
  const isBusinessCard = tenant.item_kind !== "post";
  const coverImage = getDiscoveryItemImage(tenant);

  useEffect(() => {
    if (trackedRef.current) return;
    trackedRef.current = true;
    onVisible?.();
  }, [onVisible]);

  const toneClasses =
    tone === "emerald"
      ? {
          border: "border-emerald-100",
          label: "bg-emerald-50 text-emerald-700",
          meta: "bg-emerald-50/80",
        }
      : tone === "amber"
        ? {
            border: "border-amber-200",
            label: "bg-amber-50 text-amber-700",
            meta: "bg-amber-50/80",
          }
        : {
            border: "border-blue-100",
            label: "bg-blue-50 text-blue-700",
            meta: "bg-slate-50",
          };

  return (
    <Card
      className={cn(
        "group overflow-hidden rounded-[1.35rem] border !bg-white !py-0 !text-slate-950 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md dark:!bg-white dark:!text-slate-950",
        toneClasses.border,
      )}
    >
      <CardContent className="p-0">
        <div className={cn("relative overflow-hidden", isBusinessCard ? "h-36" : "h-32")}>
          <div
            className="h-full w-full bg-cover bg-center transition-transform duration-500 group-hover:scale-105"
            style={{
              backgroundImage: coverImage
                ? `url(${coverImage})`
                : getDiscoveryFallbackCover(tenant),
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/50 via-slate-950/10 to-transparent" />
          {!coverImage ? (
            <div className="absolute bottom-3 left-3 max-w-[75%] rounded-2xl bg-white/14 px-3 py-2 text-sm font-semibold leading-tight text-white backdrop-blur">
              {formatDiscoveryDisplayLabel(getDiscoveryCategoryLabel(tenant))}
            </div>
          ) : null}
          <div className="absolute left-3 top-3 flex flex-wrap gap-2">
            <DiscoveryTypeChip tenant={tenant} />
            <Badge className={cn("rounded-full", toneClasses.label)}>
              {formatDiscoveryDisplayLabel(getDiscoveryItemLabel(tenant))}
            </Badge>
          </div>
        </div>

        <div
          className={cn(
            "!bg-white p-4 dark:!bg-white",
            isBusinessCard ? "space-y-3" : "space-y-4",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                {formatDiscoveryDisplayLabel(getDiscoveryByline(tenant))}
              </div>
              {isBusinessCard ? (
                <>
                  <h3 className="mt-1.5 line-clamp-1 text-base font-semibold tracking-tight text-slate-950">
                    {tenant.name || getDiscoveryItemTitle(tenant)}
                  </h3>
                  <p className="mt-1 line-clamp-1 text-sm text-slate-500">
                    {getDiscoveryItemTitle(tenant)}
                  </p>
                  {tenant.city || tenant.province ? (
                    <p className="mt-1.5 flex items-center gap-1 text-xs font-medium text-slate-500">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">
                        {[tenant.city, tenant.province].filter(Boolean).join(", ")}
                      </span>
                    </p>
                  ) : null}
                </>
              ) : (
                <h3 className="mt-1.5 line-clamp-2 text-base font-semibold tracking-tight text-slate-950">
                  {getDiscoveryItemTitle(tenant)}
                </h3>
              )}
            </div>
            <span className="shrink-0 text-right text-[11px] font-semibold text-slate-500">
              {formatStartingPrice(tenant.starting_price)}
            </span>
          </div>

          {!isBusinessCard ? (
            <p className="line-clamp-3 text-sm leading-6 text-slate-600">
              {getDiscoveryItemSummary(tenant)}
            </p>
          ) : null}

          <div className={cn(
            "rounded-2xl px-3 py-2.5 text-[11px] font-semibold text-slate-600",
            toneClasses.meta,
            isBusinessCard ? "flex items-center justify-between gap-3" : "grid gap-2",
          )}>
            {isBusinessCard ? (
              <>
                <span className="truncate">
                  {formatDiscoveryDisplayLabel(getDiscoveryItemLabel(tenant))}
                </span>
                <span className="shrink-0 uppercase tracking-[0.12em] text-slate-500">
                  {stat}
                </span>
              </>
            ) : (
              <>
                <span className="flex items-center gap-1.5">
                  <CalendarClock className="h-3.5 w-3.5 text-blue-600" />
                  {meta}
                </span>
                <div className="flex items-center justify-between gap-3 uppercase tracking-[0.12em] text-slate-500">
                  <span>{stat}</span>
                  <span>{formatDiscoveryDisplayLabel(getDiscoverySurfaceLabel(tenant))}</span>
                </div>
              </>
            )}
          </div>

          {!isBusinessCard ? (
            <div className="flex flex-wrap gap-2">
              {getDiscoveryItemBadges(tenant).slice(0, 2).map((item) => (
                <span
                  key={item}
                  className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-600"
                >
                  {item}
                </span>
              ))}
            </div>
          ) : null}

          <Button
            asChild
            className="h-10 w-full rounded-2xl bg-slate-950 text-sm font-semibold text-white hover:bg-slate-900"
          >
            <a href={href} onClick={onClick}>
              {ctaLabel}
              <ArrowRight className="ml-2 h-4 w-4" />
            </a>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function DiscoveryCompactCard({
  tenant,
  href,
  ctaLabel,
  summary,
  footer,
  onVisible,
  onClick,
  priority = false,
}: {
  tenant: DiscoveryTenant;
  href: string;
  ctaLabel: string;
  summary: string;
  footer: string;
  onVisible?: () => void;
  onClick?: () => void;
  /** true untuk kartu di atas lipatan (LCP) — memuat foto lebih awal. */
  priority?: boolean;
}) {
  const trackedRef = useRef(false);
  const coverImage = getDiscoveryItemImage(tenant);

  useEffect(() => {
    if (trackedRef.current) return;
    trackedRef.current = true;
    onVisible?.();
  }, [onVisible]);

  const price = formatStartingPrice(tenant.starting_price);
  // Nama tenant = judul utama (di-highlight). Post tetap pakai judul post.
  const isPost = tenant.item_kind === "post";
  const displayTitle = isPost
    ? getDiscoveryItemTitle(tenant)
    : tenant.name || getDiscoveryItemTitle(tenant);
  // Tagline/headline sebagai baris sekunder halus (bila beda dari nama).
  const tagline = isPost ? "" : getDiscoveryItemTitle(tenant);
  const showTagline = Boolean(tagline) && tagline !== displayTitle;
  return (
    <Card className="group overflow-hidden rounded-[1.5rem] border border-slate-200 !bg-white !py-0 !text-slate-950 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_18px_40px_-20px_rgba(15,31,74,0.35)] dark:!bg-white dark:!text-slate-950">
      <CardContent className="p-0">
        <a href={href} onClick={onClick} className="block">
          {/* Foto hero + overlay badge & footer */}
          <div className="relative h-44 overflow-hidden">
            {coverImage ? (
              isNextOptimizableImage(coverImage) ? (
                <Image
                  src={coverImage}
                  alt={displayTitle}
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 360px"
                  priority={priority}
                  loading={priority ? undefined : "lazy"}
                  className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverImage}
                  alt={displayTitle}
                  loading={priority ? "eager" : "lazy"}
                  decoding="async"
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              )
            ) : (
              <div
                className="absolute inset-0 bg-cover bg-center"
                style={{ backgroundImage: getDiscoveryFallbackCover(tenant) }}
              />
            )}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/45 to-transparent" />
            <span className="absolute left-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-white backdrop-blur-sm">
              {isPost
                ? formatDiscoveryDisplayLabel(getDiscoverySurfaceLabel(tenant))
                : discoveryTypeLabel(tenant)}
            </span>
            {footer ? (
              <span className="absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] truncate rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                {footer}
              </span>
            ) : null}
          </div>

          {/* Info */}
          <div className="space-y-1.5 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                {formatDiscoveryDisplayLabel(getDiscoveryByline(tenant))}
              </span>
              {price ? (
                <span className="shrink-0 text-sm font-bold text-slate-900">{price}</span>
              ) : null}
            </div>
            <h3 className="line-clamp-1 text-base font-bold tracking-tight text-slate-950">
              {displayTitle}
            </h3>
            {showTagline ? (
              <p className="line-clamp-1 text-[13px] font-medium text-slate-500">{tagline}</p>
            ) : null}
            {!isPost && (tenant.city || tenant.province) ? (
              <p className="flex items-center gap-1 text-xs font-medium text-slate-500">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate">
                  {[tenant.city, tenant.province].filter(Boolean).join(", ")}
                </span>
              </p>
            ) : null}
            <p className="line-clamp-2 text-sm leading-6 text-slate-500">{summary}</p>
            <div className="flex items-center gap-1 pt-1.5 text-sm font-semibold text-blue-600">
              {ctaLabel}
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </div>
          </div>
        </a>
      </CardContent>
    </Card>
  );
}

function DiscoveryTypeChip({ tenant }: { tenant: DiscoveryTenant }) {
  const cardKind = getDiscoveryCardKind(tenant);

  if (tenant.item_kind !== "post") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-700">
        <Store className="h-3.5 w-3.5" />
        Bisnis
      </span>
    );
  }

  if (cardKind === "video") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-950/75 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-white">
        <PlayCircle className="h-3.5 w-3.5" />
        {formatDiscoveryDuration(tenant.post_duration_seconds) || "Video"}
      </span>
    );
  }

  if (cardKind === "promo") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-950">
        <Megaphone className="h-3.5 w-3.5" />
        Promo
      </span>
    );
  }

  if (cardKind === "photo") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/85 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-900">
        <Camera className="h-3.5 w-3.5" />
        Foto
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-blue-700">
      <TrendingUp className="h-3.5 w-3.5" />
      Sorotan
    </span>
  );
}

function formatDiscoveryDisplayLabel(value: string) {
  return value
    .split("_")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

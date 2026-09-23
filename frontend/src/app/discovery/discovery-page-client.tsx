"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Search } from "lucide-react";
import api from "@/lib/api";
import { BOOKINAJA_LOGO_NORMAL_SRC } from "@/lib/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { DiscoveryCompactCard } from "@/components/discovery/discovery-cards";
import {
  type DiscoveryFeedResponse,
  type DiscoveryTenant,
  getDiscoveryCategoryLabel,
  getDiscoveryEventMetadata,
  getDiscoveryItemHref,
  scoreDiscoveryTenant,
  getDiscoveryItemSummary,
  getDiscoveryItemTitle,
} from "@/lib/discovery";
import {
  discoveryImpressionKey,
  trackDiscoveryEvent,
} from "@/lib/discovery-analytics";
import { getTenantUrl } from "@/lib/tenant";

const FILTER_ALL = "Semua";
let discoveryFeedCache: DiscoveryFeedResponse | null | undefined;
let discoveryFeedPromise: Promise<DiscoveryFeedResponse | null> | null = null;

async function loadDiscoveryFeed() {
  if (discoveryFeedCache !== undefined) return discoveryFeedCache;
  if (!discoveryFeedPromise) {
    discoveryFeedPromise = api
      .get("/public/discover/feed")
      .then<DiscoveryFeedResponse | null>((res) => {
        discoveryFeedCache = res.data || null;
        return discoveryFeedCache ?? null;
      })
      .finally(() => {
        discoveryFeedPromise = null;
      });
  }
  return discoveryFeedPromise;
}

type DiscoveryPageClientProps = {
  initialFeed?: DiscoveryFeedResponse | null;
};

export default function DiscoveryPageClient({
  initialFeed = null,
}: DiscoveryPageClientProps) {
  const [feed, setFeed] = useState<DiscoveryFeedResponse | null>(initialFeed);
  const [loading, setLoading] = useState(!initialFeed);
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState(FILTER_ALL);
  const seenImpressionsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (initialFeed !== null) {
      discoveryFeedCache = initialFeed;
      setFeed(initialFeed);
      setLoading(false);
      return;
    }

    let active = true;
    const load = async () => {
      try {
        const nextFeed = await loadDiscoveryFeed();
        if (active) setFeed(nextFeed);
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [initialFeed]);

  const allItems = useMemo(() => {
    if (!feed) return [];
    const map = new Map<string, DiscoveryTenant>();
    [...feed.featured, ...feed.sections.flatMap((section) => section.items)].forEach(
      (item) => map.set(item.id, item),
    );
    return Array.from(map.values());
  }, [feed]);

  const categories = useMemo(() => {
    const items = feed?.quick_categories || [];
    return [FILTER_ALL, ...items];
  }, [feed?.quick_categories]);

  const visibleItems = useMemo(() => {
    return allItems
      .filter((tenant) => {
        const matchesCategory =
          activeCategory === FILTER_ALL ||
          getDiscoveryCategoryLabel(tenant).toLowerCase() ===
            activeCategory.toLowerCase();
        return matchesCategory && scoreDiscoveryTenant(tenant, query) > -100;
      })
      .sort((a, b) => scoreDiscoveryTenant(b, query) - scoreDiscoveryTenant(a, query))
      .slice(0, 12);
  }, [activeCategory, allItems, query]);

  const markImpression = useCallback(
    (tenant: DiscoveryTenant, positionIndex: number) => {
      const key = discoveryImpressionKey(["discover", "public-feed", "grid", tenant.id]);
      if (seenImpressionsRef.current.has(key)) return;
      seenImpressionsRef.current.add(key);
      trackDiscoveryEvent({
        tenant_id: tenant.tenant_id || tenant.id,
        tenant_slug: tenant.slug,
        event_type: "impression",
        surface: "discover",
        section_id: "public-feed",
        card_variant: "grid",
        position_index: positionIndex,
        promo_label: tenant.feed_label || tenant.promo_label,
        metadata: getDiscoveryEventMetadata(tenant),
      });
    },
    [],
  );

  return (
    <div
      className={cn(
        "relative min-h-screen bg-slate-50 pb-16 pt-6 text-slate-950 md:pt-8",
      )}
    >
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 md:px-6">
        {/* Top bar homepage */}
        <header className="flex items-center justify-between gap-3">
          <Link href="/" className="group flex items-center gap-2.5 shrink-0" aria-label="Bookinaja">
            <span className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl bg-[#05070f] p-1.5 shadow-[0_10px_24px_rgba(15,31,74,0.22)] ring-1 ring-white/10 transition-transform group-hover:rotate-3">
              <Image
                src={BOOKINAJA_LOGO_NORMAL_SRC}
                alt="Bookinaja"
                fill
                sizes="40px"
                priority
                className="scale-[0.78] object-contain"
              />
            </span>
            <span className="text-xl font-[850] italic uppercase tracking-tighter text-slate-950">
              <span className="text-blue-600">book</span>inaja
            </span>
          </Link>
          <nav className="flex items-center gap-1.5 sm:gap-2">
            <Link
              href="/bisnis"
              className="hidden rounded-full px-3.5 py-2 text-sm font-semibold text-slate-600 transition-colors hover:text-slate-950 sm:inline-flex"
            >
              Untuk bisnis
            </Link>
            <Button
              asChild
              className="h-10 rounded-full bg-blue-600 px-5 text-sm font-semibold text-white shadow-[0_10px_22px_-8px_rgba(37,99,235,0.6)] hover:bg-blue-700"
            >
              <Link href="/user/login">Masuk</Link>
            </Button>
          </nav>
        </header>

        {/* HERO — band gradient kaya + search menonjol */}
        <section
          id="daftar-bisnis"
          className="relative overflow-hidden rounded-[1.75rem] bg-[radial-gradient(120%_120%_at_15%_0%,#3B82F6_0%,#2563EB_45%,#1E40AF_100%)] px-6 py-10 text-center shadow-[0_28px_70px_-28px_rgba(30,64,175,0.7)] md:px-10 md:py-14"
        >
          {/* Glow halus di sudut untuk kedalaman (di belakang konten) */}
          <span className="pointer-events-none absolute -right-16 -top-20 -z-10 h-64 w-64 rounded-full bg-white/10 blur-3xl" />
          <span className="pointer-events-none absolute -bottom-24 -left-10 -z-10 h-64 w-64 rounded-full bg-cyan-300/10 blur-3xl" />
          <span className="inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/90">
            Jelajah Bookinaja
          </span>
          <h1 className="mx-auto mt-4 max-w-2xl text-3xl font-semibold leading-[1.1] tracking-[-0.03em] text-white md:text-5xl">
            Temukan tempat, booking &amp; pesan online.
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-blue-50 md:text-base">
            Jelajah cafe, tempat, dan jasa di sekitarmu — lihat, booking, atau
            pesan langsung tanpa perlu login dulu.
          </p>

          <div className="relative mx-auto mt-7 max-w-2xl">
            <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari tempat atau kategori…"
              className="h-14 rounded-full border-0 bg-white pl-14 pr-5 text-base text-slate-900 placeholder:text-slate-400 shadow-xl shadow-blue-950/20 focus-visible:ring-2 focus-visible:ring-white dark:border-0 dark:bg-white dark:text-slate-900 dark:placeholder:text-slate-400"
            />
          </div>

          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {categories.map((category) => (
              <button
                key={category}
                onClick={() => setActiveCategory(category)}
                className={cn(
                  "whitespace-nowrap rounded-full px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.1em] transition-all",
                  activeCategory === category
                    ? "bg-white text-blue-700 shadow-sm"
                    : "bg-white/15 text-white hover:bg-white/25",
                )}
              >
                {formatCategoryLabel(category)}
              </button>
            ))}
          </div>
        </section>

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <Skeleton className="h-64 rounded-[1.35rem] bg-white" />
            <Skeleton className="h-64 rounded-[1.35rem] bg-white" />
            <Skeleton className="h-64 rounded-[1.35rem] bg-white" />
          </div>
        ) : (
          <section className="space-y-4 pt-1">
            <div className="flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-600">
                  Populer
                </p>
                <h2 className="mt-1 text-2xl font-semibold tracking-[-0.035em] text-slate-950 md:text-3xl">
                  Tempat di sekitarmu.
                </h2>
              </div>
              <p className="text-sm font-medium text-slate-500">
                {visibleItems.length} hasil
              </p>
            </div>

            {visibleItems.length > 0 ? (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {visibleItems.map((tenant, index) => (
                  <DiscoveryCompactCard
                    key={tenant.id}
                    tenant={tenant}
                    href={getDiscoverHref(tenant)}
                    ctaLabel={tenant.item_kind === "post" ? "Buka postingan" : "Buka tenant"}
                    summary={getDiscoveryItemSummary(tenant)}
                    footer={
                      tenant.item_kind === "post"
                        ? `${getDiscoveryItemTitle(tenant)} • ${tenant.post_detail_views_7d || 0} dilihat`
                        : `${tenant.resource_count || 0} layanan tersedia`
                    }
                    onVisible={() => markImpression(tenant, index)}
                    onClick={() =>
                      trackDiscoveryEvent({
                        tenant_id: tenant.tenant_id || tenant.id,
                        tenant_slug: tenant.slug,
                        event_type: "click",
                        surface: "discover",
                        section_id: "public-feed",
                        card_variant: "grid",
                        position_index: index,
                        promo_label: tenant.feed_label || tenant.promo_label,
                        metadata: getDiscoveryEventMetadata(tenant),
                      })
                    }
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-[1.35rem] border border-dashed border-slate-200 bg-white p-7 text-center">
                <h3 className="text-lg font-semibold text-slate-950">
                  Tidak ada hasil.
                </h3>
                <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-500">
                  Coba kata yang lebih umum atau ganti kategori.
                </p>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function getDiscoverHref(tenant: DiscoveryTenant) {
  return getDiscoveryItemHref(tenant) || getTenantUrl(tenant.slug);
}

function formatCategoryLabel(category: string) {
  if (category === FILTER_ALL) return category;
  return category
    .split("_")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

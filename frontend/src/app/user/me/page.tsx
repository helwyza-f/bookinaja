"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import api from "@/lib/api";
import { clearTenantSession, isTenantAuthError } from "@/lib/tenant-session";
import { getTenantUrl } from "@/lib/tenant";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/customer/customer-kit";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { DiscoveryShowcaseCard } from "@/components/discovery/discovery-cards";
import { DiscoveryCategoryTiles } from "@/components/discovery/category-tiles";
import {
  type DiscoveryFeedResponse,
  type DiscoveryTenant,
  getDiscoveryEventMetadata,
  getDiscoveryItemHref,
  getDiscoveryItemCta,
  getDiscoveryItemReason,
  isDiscoveryPromoPost,
  scoreDiscoveryTenant,
} from "@/lib/discovery";
import {
  discoveryImpressionKey,
  trackDiscoveryEvent,
} from "@/lib/discovery-analytics";
import {
  type CustomerPortalItem,
  formatPortalDate,
  getBookingStatusMeta,
  getOrderStatusMeta,
} from "@/lib/customer-portal";
import {
  getCustomerPortalCached,
  peekCustomerPortalCache,
  primeCustomerPortalCache,
} from "@/lib/customer-portal-cache";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { customerBookingsChannel, customerOrdersChannel } from "@/lib/realtime/channels";
import { BOOKING_EVENT_PREFIXES, matchesRealtimePrefix } from "@/lib/realtime/event-types";

type CustomerDashboard = {
  customer_id?: string;
  customer?: {
    id?: string;
    name?: string;
    tier?: string;
    phone?: string;
    email?: string;
    avatar_url?: string | null;
  };
  points?: number;
  point_activity?: PointEvent[];
  active_bookings?: CustomerPortalItem[];
  active_orders?: CustomerPortalItem[];
  past_history?: CustomerPortalItem[];
  past_orders?: CustomerPortalItem[];
};

type PointEvent = {
  id: string;
  tenant_name?: string;
  points: number;
  created_at: string;
};

const FILTER_ALL = "Semua";
const DISCOVER_CACHE_KEY = "customer-discover-feed";
const REALTIME_REFRESH_THROTTLE_MS = 1200;

export default function UserDashboardPage() {
  const router = useRouter();
  const cachedSummary = peekCustomerPortalCache<CustomerDashboard>("customer-summary");
  const cachedDiscoverFeed = peekCustomerPortalCache<DiscoveryFeedResponse>(DISCOVER_CACHE_KEY);
  const [data, setData] = useState<CustomerDashboard | null>(cachedSummary);
  const [discoverFeed, setDiscoverFeed] = useState<DiscoveryFeedResponse | null>(cachedDiscoverFeed);
  const [loading, setLoading] = useState(!cachedSummary);
  const [summaryUnavailable, setSummaryUnavailable] = useState(false);
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState(FILTER_ALL);
  const seenImpressionsRef = useRef<Set<string>>(new Set());
  const lastBackgroundRefreshRef = useRef(0);

  const loadDiscoverFeed = useCallback(async (mode: "initial" | "background" = "initial") => {
    try {
      const feed =
        mode === "background"
          ? (await api.get("/user/me/discover/feed")).data
          : await getCustomerPortalCached(DISCOVER_CACHE_KEY, async () => {
              const res = await api.get("/user/me/discover/feed");
              return res.data;
            });
      setDiscoverFeed(feed || null);
      if (feed) primeCustomerPortalCache(DISCOVER_CACHE_KEY, feed);
    } catch {
      if (mode === "initial") setDiscoverFeed(null);
    }
  }, []);

  const load = useCallback(async (mode: "initial" | "background" = "initial") => {
      try {
        const profileRes =
          mode === "background"
            ? (await api.get("/user/me/summary")).data
            : await getCustomerPortalCached("customer-summary", async () => {
                const res = await api.get("/user/me/summary");
                return res.data;
              });
        setData(profileRes);
        setSummaryUnavailable(false);
        primeCustomerPortalCache("customer-summary", profileRes);
      } catch (error) {
        if (isTenantAuthError(error)) {
          clearTenantSession({ keepTenantSlug: true });
          router.replace("/user/login");
          return;
        }
        console.error("customer portal summary load failed", error);
        if (mode === "initial" && !cachedSummary) {
          setSummaryUnavailable(true);
        }
      } finally {
        if (mode === "initial") setLoading(false);
      }
  }, [cachedSummary, router]);

  useEffect(() => {
    void load("initial");
    if (!cachedDiscoverFeed) {
      void loadDiscoverFeed("initial");
    }
  }, [cachedDiscoverFeed, load, loadDiscoverFeed]);

  useRealtime({
    enabled: Boolean(data?.customer_id || data?.customer?.id),
    channels:
      data?.customer_id || data?.customer?.id
        ? [
            customerBookingsChannel(String(data?.customer_id || data?.customer?.id || "")),
            customerOrdersChannel(String(data?.customer_id || data?.customer?.id || "")),
          ]
        : [],
    onEvent: (event) => {
      if (!matchesRealtimePrefix(event.type, BOOKING_EVENT_PREFIXES)) return;
      const now = Date.now();
      if (now - lastBackgroundRefreshRef.current < REALTIME_REFRESH_THROTTLE_MS) return;
      lastBackgroundRefreshRef.current = now;
      void load("background");
    },
    onReconnect: () => {
      void load("background");
    },
  });

  const customer = data?.customer;
  const customerInitials = useMemo(() => {
    return String(customer?.name || "CU")
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("");
  }, [customer?.name]);
  const activeBookings = useMemo(() => data?.active_bookings || [], [data?.active_bookings]);
  const activeOrders = useMemo(() => data?.active_orders || [], [data?.active_orders]);
  const categories = useMemo(
    () => [FILTER_ALL, ...(discoverFeed?.quick_categories || [])],
    [discoverFeed?.quick_categories],
  );

  const discoverCandidates = useMemo(() => {
    const map = new Map<string, DiscoveryTenant>();
    [
      ...(discoverFeed?.featured || []),
      ...((discoverFeed?.sections || []).flatMap((section) => section.items)),
    ].forEach((item) => map.set(item.id, item));
    return Array.from(map.values());
  }, [discoverFeed]);

  const personalizedDiscoveries = useMemo(() => {
    return discoverCandidates
      .filter((tenant) => {
        const matchesCategory =
          activeCategory === FILTER_ALL ||
          `${tenant.business_category || tenant.business_type || ""}`.toLowerCase() ===
            activeCategory.toLowerCase();
        return matchesCategory && scoreDiscoveryTenant(tenant, query) > -100;
      })
      .sort((left, right) => scoreDiscoveryTenant(right, query) - scoreDiscoveryTenant(left, query));
  }, [activeCategory, discoverCandidates, query]);

  const featuredTenant = personalizedDiscoveries[0] || null;
  const discoveryGrid = personalizedDiscoveries.slice(0, 6);

  const markImpression = useCallback(
    (
      tenant: DiscoveryTenant,
      sectionId: string,
      cardVariant: string,
      positionIndex: number,
    ) => {
      const key = discoveryImpressionKey([sectionId, cardVariant, tenant.id]);
      if (seenImpressionsRef.current.has(key)) return;
      seenImpressionsRef.current.add(key);
      trackDiscoveryEvent({
        tenant_id: tenant.tenant_id || tenant.id,
        tenant_slug: tenant.slug,
        event_type: "impression",
        surface: "customer-hub",
        section_id: sectionId,
        card_variant: cardVariant,
        position_index: positionIndex,
        promo_label: tenant.promo_label,
        metadata: getDiscoveryEventMetadata(tenant),
      });
    },
    [],
  );

  if (loading) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="space-y-4">
      {summaryUnavailable ? (
        <section className="rounded-3xl border border-amber-200 bg-amber-50/90 p-4 text-sm text-amber-900 shadow-sm dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
          Ringkasan akun belum berhasil dimuat, tapi discovery tetap kami tampilkan dulu. Coba refresh lagi sebentar setelah backend summary normal.
        </section>
      ) : null}

      {/* Header Jelajah (mirror mobile discover): salam + avatar. Points/Tier &
          quick-links tak lagi di sini — hidup di tab Profil, sama seperti mobile. */}
      <section className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-300">
            Jelajah
          </p>
          <h1 className="mt-0.5 truncate text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
            Halo, {customer?.name?.split(" ")[0] || "Customer"}
          </h1>
        </div>
        <Link
          href="/user/me/settings"
          aria-label="Profil"
          className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-white"
        >
          {customer?.avatar_url ? (
            <span
              className="h-full w-full rounded-2xl bg-cover bg-center"
              style={{ backgroundImage: `url(${customer.avatar_url})` }}
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center rounded-2xl bg-[radial-gradient(circle_at_top_left,_rgba(59,130,246,0.22),_transparent_45%),linear-gradient(135deg,rgba(15,23,42,0.96),rgba(37,99,235,0.88))] text-sm font-semibold text-white">
              {customerInitials || "CU"}
            </span>
          )}
        </Link>
      </section>

      {/* Pencarian + kategori (mirror hero + baris kategori mobile) */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={discoverFeed?.hero?.search_hint || "Cari tempat, kategori, atau aktivitas"}
          className="h-12 rounded-2xl border-slate-200 bg-white pl-11 text-sm dark:border-white/10 dark:bg-[#10141f]"
        />
      </div>

      <DiscoveryCategoryTiles
        categories={categories}
        activeCategory={activeCategory}
        onChange={setActiveCategory}
      />

      {/* Banner aktivitas: sesi booking aktif (mirror banner aktivitas mobile) */}
      <section className="space-y-3">
        <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-400 dark:text-slate-500">
                Booking Timed
              </p>
              <h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-950 dark:text-white">
                Sesi booking yang masih aktif
              </h2>
            </div>
          {activeBookings.length ? (
            <Button asChild variant="ghost" className="h-10 rounded-2xl px-3">
              <Link href="/user/me/active">Lihat semua</Link>
            </Button>
          ) : null}
        </div>

        {activeBookings.length ? (
          <div className="flex gap-3 overflow-x-auto pb-1 scrollbar-none">
            {activeBookings.slice(0, 5).map((booking) => (
              <Link
                key={booking.id}
                href={`/user/me/bookings/${booking.id}`}
                className="min-w-[240px] flex-none rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#10141f]"
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge className="rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200">
                    {getBookingStatusMeta(booking.status).label}
                  </Badge>
                  <span className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">
                    {booking.tenant_name || "Tenant"}
                  </span>
                </div>
                <div className="mt-3 line-clamp-2 text-base font-semibold tracking-tight text-slate-950 dark:text-white">
                  {booking.resource || "Booking"}
                </div>
                <div className="mt-2 flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="flex items-center gap-1">
                    <CalendarDays className="h-3.5 w-3.5" />
                    {booking.date
                      ? formatPortalDate(booking.date)
                      : "-"}
                  </span>
                  <span>Rp {Number(booking.grand_total || 0).toLocaleString("id-ID")}</span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <EmptyState title="Belum ada booking aktif — mulai jelajah di bawah." />
        )}
      </section>

      {activeOrders.length ? (
        <section className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-emerald-600 dark:text-emerald-300">
                Order Langsung
              </p>
              <h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-950 dark:text-white">
                Produk yang masih perlu dilanjutkan
              </h2>
            </div>
          </div>

          <div className="grid gap-3">
            {activeOrders.slice(0, 3).map((order) => (
              <Link
                key={order.id}
                href={`/user/me/orders/${order.id}`}
                className="rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300 dark:border-white/10 dark:bg-[#0b0f19] dark:hover:border-white/20"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge className={getOrderStatusMeta(order.status, order.payment_status, order.balance_due).className}>
                        {getOrderStatusMeta(order.status, order.payment_status, order.balance_due).label}
                      </Badge>
                      <span className="truncate text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                        {order.tenant_name || "Tenant"}
                      </span>
                    </div>
                    <div className="mt-2 text-base font-semibold text-slate-950 dark:text-white">
                      {order.resource || "Order"}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {getOrderStatusMeta(order.status, order.payment_status, order.balance_due).hint || "Lanjutkan pembayaran atau cek status order ini."}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-black text-slate-950 dark:text-white">
                      Rp{Number(order.grand_total || 0).toLocaleString("id-ID")}
                    </div>
                    <div className="mt-2 inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-600 text-white">
                      <ArrowRight className="h-4 w-4" />
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-3">
        <div>
          <h3 className="text-base font-semibold tracking-tight text-slate-950 dark:text-white">
            Populer di sekitarmu
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Tenant dan konten yang paling relevan untuk dibuka sekarang.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {[...(featuredTenant ? [featuredTenant] : []), ...discoveryGrid.filter((item) => item.id !== featuredTenant?.id)].slice(0, 6).map((tenant, index) => (
          <DiscoveryShowcaseCard
            key={tenant.id}
            tenant={tenant}
            href={getDiscoverHref(tenant)}
            ctaLabel={getDiscoveryItemCta(tenant)}
            tone={
              tenant.item_kind !== "post"
                ? "emerald"
                : isDiscoveryPromoPost(tenant)
                  ? "amber"
                  : "blue"
            }
            meta={
              getDiscoveryItemReason(tenant) ||
              (tenant.item_kind === "post"
                ? "Konten ini cukup jelas untuk bantu kamu memutuskan apakah tenant ini layak dibuka lebih lanjut."
                : "Bisnis ini sudah punya konteks yang cukup untuk dibandingkan tanpa buka banyak halaman.")
            }
            stat={
              tenant.item_kind === "post"
                ? `${tenant.post_detail_views_7d || 0} buka detail`
                : `${tenant.resource_count || 0} resource aktif`
            }
            onVisible={() => markImpression(tenant, "home-grid", "compact", index)}
            onClick={() =>
              trackDiscoveryEvent({
                tenant_id: tenant.tenant_id || tenant.id,
                tenant_slug: tenant.slug,
                event_type: "click",
                surface: "customer-hub",
                section_id: "home-grid",
                card_variant: "compact",
                position_index: index,
                promo_label: tenant.feed_label || tenant.promo_label,
                metadata: getDiscoveryEventMetadata(tenant),
              })
            }
          />
        ))}
        </div>
      </section>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-32 rounded-[1.75rem]" />
      <Skeleton className="h-32 rounded-[1.75rem]" />
      <Skeleton className="h-64 rounded-[1.75rem]" />
      <Skeleton className="h-60 rounded-[1.75rem]" />
    </div>
  );
}

function getDiscoverHref(tenant: DiscoveryTenant) {
  return getDiscoveryItemHref(tenant) || getTenantUrl(tenant.slug);
}



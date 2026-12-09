"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import api from "@/lib/api";
import { clearTenantSession, isTenantAuthError } from "@/lib/tenant-session";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MyPlaceCard, type MyPlace } from "@/components/customer/my-place-card";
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

const REALTIME_REFRESH_THROTTLE_MS = 1200;

type LoyaltyStripCard = {
  kind: string;
  tenant_id: string;
  tenant_name: string;
  primary: { value: string; label: string };
  progress?: { current: number; target: number };
  reward_ready: boolean;
  rp_per_point?: number;
};

export default function UserDashboardPage() {
  const router = useRouter();
  const cachedSummary = peekCustomerPortalCache<CustomerDashboard>("customer-summary");
  const [data, setData] = useState<CustomerDashboard | null>(cachedSummary);
  const [loading, setLoading] = useState(!cachedSummary);
  const [summaryUnavailable, setSummaryUnavailable] = useState(false);
  const [loyaltyCards, setLoyaltyCards] = useState<LoyaltyStripCard[]>([]);
  // Bisnis yang pernah dibooking/dipesan (termasuk yg tak tampil di Jelajah).
  const [places, setPlaces] = useState<MyPlace[]>([]);
  const lastBackgroundRefreshRef = useRef(0);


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
  }, [load]);

  // Strip Kartu Loyalti (mirror seksi loyalti feed mobile).
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await api.get("/user/me/loyalty/cards");
        if (alive) setLoyaltyCards(res.data?.items || []);
      } catch {
        if (alive) setLoyaltyCards([]);
      }
    })();
    api
      .get("/user/me/places")
      .then((res) => alive && setPlaces(res.data?.items || []))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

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
  const otherLoyalty = useMemo(
    () => loyaltyCards.filter((c) => !places.some((p) => p.tenant_id === c.tenant_id)),
    [loyaltyCards, places],
  );
  const activeBookings = useMemo(() => data?.active_bookings || [], [data?.active_bookings]);
  const activeOrders = useMemo(() => data?.active_orders || [], [data?.active_orders]);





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
          quick-links tak lagi di sini, hidup di tab Profil, sama seperti mobile. */}
      <section className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-300">
            Beranda
          </p>
          <h1 className="mt-0.5 truncate text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
            Halo, {customer?.name?.split(" ")[0] || "Customer"}
          </h1>
        </div>
        <Link
          href="/user/me/profile"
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

      {/* Tempat langgananmu: kartu besar (banner + logo) + loyalti per bisnis. */}
      {places.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-white">Tempat langgananmu</h2>
            <Link href="/user/me/places" className="text-sm font-semibold text-blue-600 dark:text-blue-300">
              Lihat semua
            </Link>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {places.slice(0, 4).map((p, i) => (
              <MyPlaceCard
                key={p.tenant_id}
                place={p}
                loyalty={loyaltyCards.find((c) => c.tenant_id === p.tenant_id)}
                priority={i < 2}
              />
            ))}
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 text-center dark:border-white/10 dark:bg-[#0b0f19]">
          <p className="text-base font-semibold text-slate-950 dark:text-white">Belum ada tempat langganan</p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Bisnis yang kamu booking atau pesan akan muncul di sini, lengkap dengan kartu loyaltinya.
          </p>
          <Link
            href="/user/me/places?tab=explore"
            className="mt-4 inline-flex h-10 items-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white dark:bg-white dark:text-slate-900"
          >
            Cari tempat
          </Link>
        </section>
      )}

      {/* Strip Kartu Loyalti */}
      {otherLoyalty.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <h3 className="flex items-center gap-1.5 text-base font-semibold tracking-tight text-slate-950 dark:text-white">
              <Sparkles className="h-4 w-4 text-amber-500" />
              Kartu Loyalti
            </h3>
            <Link href="/user/me/loyalty" className="text-sm font-semibold text-blue-600 dark:text-blue-300">
              Lihat semua
            </Link>
          </div>
          {(() => {
            // Pola compact (mirror mobile): satu kartu ringkas teratas + "+N kartu
            // lain". Gradient penuh disimpan utk halaman detail kartu.
            const c = otherLoyalty[0];
            const more = otherLoyalty.length - 1;
            const isPoints = c.kind === "points";
            const balance = Number(c.primary?.value) || 0;
            const valueRp = isPoints ? balance * (c.rp_per_point ?? 0) : 0;
            const target = Math.max(1, Math.round(c.progress?.target ?? 1));
            const current = Math.min(target, Math.round(c.progress?.current ?? 0));
            const sub = c.reward_ready
              ? "Hadiah siap ditukar 🎁"
              : isPoints
                ? valueRp > 0
                  ? `≈ Rp${valueRp.toLocaleString("id-ID")} buat diskon`
                  : "Belanja untuk kumpulkan poin"
                : current >= target
                  ? "Siap ditukar! 🎉"
                  : `${target - current} lagi gratis`;
            return (
              <Link
                href={`/user/me/loyalty/${c.tenant_id}`}
                className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-white/10 dark:bg-[#10141f]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
                  <Sparkles className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-slate-900 dark:text-white">{c.tenant_name}</span>
                    <span className="ml-auto shrink-0 text-sm font-bold text-slate-700 dark:text-slate-200">
                      {isPoints ? `${balance.toLocaleString("id-ID")} poin` : `${current}/${target}`}
                    </span>
                  </div>
                  <div className="truncate text-xs font-semibold text-amber-600 dark:text-amber-300">{sub}</div>
                </div>
                {more > 0 ? (
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-white/10 dark:text-slate-300">
                    +{more} lain
                  </span>
                ) : null}
              </Link>
            );
          })()}
        </section>
      )}

      {/* Banner aktivitas: sesi booking aktif (mirror banner aktivitas mobile) */}
      {activeBookings.length ? (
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
        ) : null}
      </section>
      ) : null}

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




"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Eye,
  EyeOff,
  ImagePlus,
  Monitor,
  Plus,
  ShoppingCart,
  Sparkles,
  Store,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import api from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { hasPermission } from "@/lib/admin-access";
import { toast } from "sonner";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { CashSessionDialog, useCashSession } from "@/components/pos/cash-session-button";
import { RealtimePill } from "@/components/dashboard/realtime-pill";
import { PaymentSetupNudge } from "@/components/dashboard/payment-setup-nudge";
import { ProductTour, type TourStep } from "@/components/dashboard/product-tour";
import {
  AdminSurfaceError,
} from "@/components/dashboard/admin-surface-state";
import { useRealtime } from "@/lib/realtime/use-realtime";
import {
  tenantBookingsChannel,
  tenantDashboardChannel,
  tenantDevicesChannel,
} from "@/lib/realtime/channels";
import {
  BOOKING_EVENT_PREFIXES,
  DEVICE_EVENT_PREFIXES,
  matchesRealtimePrefix,
} from "@/lib/realtime/event-types";
import { DashboardPanel } from "@/components/dashboard/analytics-kit";
import {
  DASH_ROWS,
  STALE_SESSION_MIN,
  liveTime,
  payPill,
  relLabel,
  whenLabel,
  type PayPill,
} from "./dashboard-tile";

type ResourceRow = {
  id: string;
  name: string;
  status?: string;
  category?: string;
};

type SessionRow = {
  id: string;
  resource_name?: string;
  customer_name?: string;
  start_time?: string;
  end_time?: string;
  grand_total?: number;
  total_resource?: number;
  total_fnb?: number;
  created_at?: string;
  status?: string;
  payment_status?: string;
  paid_amount?: number;
  balance_due?: number;
};

type BookingRow = {
  id: string;
  customer_name?: string;
  resource_name?: string;
  start_time?: string;
  end_time?: string;
  created_at?: string;
  status?: string;
  grand_total?: number;
  total_resource?: number;
  total_fnb?: number;
  needs_refund?: boolean;
  payment_status?: string;
  paid_amount?: number;
  balance_due?: number;
};

type SubscriptionRow = {
  plan?: string;
  status?: string;
  current_period_end?: string;
};

type OnboardingStep = {
  id: string;
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  complete: boolean;
  required?: boolean;
};

type OnboardingSummaryResponse = {
  has_business_identity?: boolean;
  has_business_contact?: boolean;
  has_visual_identity?: boolean;
  resources_count?: number;
  price_packages_count?: number;
  payment_ready?: boolean;
  progress_percent?: number;
  steps?: Array<{
    id: string;
    label: string;
    description: string;
    href: string;
    complete: boolean;
    required?: boolean;
  }>;
  is_published?: boolean;
  tour_done?: boolean;
};

// Langkah First-run Product Tour (Lapis B). Anchor = href nav (data-tour di
// sidebar). Langkah dgn anchor yang navnya tak ada (mode-dependent) otomatis
// disaring oleh ProductTour; langkah tanpa anchor selalu tampil sbg kartu tengah.
const PRODUCT_TOUR_STEPS: TourStep[] = [
  {
    anchor: "/admin/dashboard",
    title: "Ini pusat kendalimu",
    body: "Ringkasan pemasukan, booking, dan aktivitas harian ada di sini.",
  },
  {
    anchor: "/admin/bookings",
    title: "Kelola reservasi",
    body: "Lihat, buat, dan atur booking pelanggan dari satu tempat.",
  },
  {
    anchor: "/admin/kasir",
    title: "Kasir & transaksi",
    body: "Proses pembayaran walk-in dan pesanan langsung di kasir.",
  },
  {
    anchor: "/admin/reports",
    title: "Laporan & pemasukan",
    body: "Pantau omzet, transaksi, dan rekap kas kapan pun.",
  },
  {
    title: "Ubah tampilan bisnismu",
    body: "Profil, halaman publik, dan pengaturan lain ada di menu Pengaturan → Profil bisnis.",
  },
];

type ActionFeedRow = {
  id: string;
  kind?: string;
  status?: string;
  payment_status?: string;
  action_label?: string;
  priority?: number;
};

type RecentTxnRow = {
  id: string;
  ref: string;
  customer: string;
  method: string;
  status: string;
  total: number;
  outstanding: number;
  tanggal: string;
};

// Bersihkan label placeholder backend ("-", "", "null") → kosong (paritas
// _cleanLabel mobile) agar judul baris jatuh ke ref, bukan menampilkan "-".
const cleanLabel = (v: unknown): string => {
  const s = String(v ?? "").trim();
  return s === "-" || s.toLowerCase() === "null" ? "" : s;
};

// Jam ringkas "HH.MM" dari ISO/tanggal (paritas _humanClock mobile). Kosong bila
// tak bisa diparse.
const humanClock = (v: unknown): string => {
  const raw = String(v ?? "").trim();
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw.length <= 5 ? raw : "";
  return d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
};

// Status bayar manusiawi (paritas _humanPaymentStatus mobile).
const humanTxnStatus = (v: string): string => {
  switch (v.toLowerCase()) {
    case "paid":
    case "settled":
      return "Lunas";
    case "partial":
      return "DP";
    case "unpaid":
    case "pending":
      return "Belum bayar";
    default:
      return v;
  }
};

const normalizeBookings = (payload: unknown): BookingRow[] => {
  if (Array.isArray(payload)) return payload as BookingRow[];
  if (payload && typeof payload === "object" && "items" in payload) {
    return (payload as { items?: BookingRow[] }).items || [];
  }
  return [];
};

const formatIDR = (value?: number) =>
  new Intl.NumberFormat("id-ID").format(Number(value || 0));

// Sembunyikan angka: ganti semua digit & pemisah dengan '*' (paritas _mask mobile).
const maskDigits = (v: string) => v.replace(/[\d.,]/g, "*");

// Rupiah ringkas untuk tile stat hero (mis. "Rp3,1jt", "Rp45rb") — paritas
// _rpShort mobile agar angka tak terpotong di panel sempit.
const formatRpShort = (value?: number) => {
  const v = Number(value || 0);
  if (v >= 1_000_000) {
    const j = v / 1_000_000;
    return `Rp${(j >= 10 ? Math.round(j) : Math.round(j * 10) / 10)
      .toString()
      .replace(".", ",")}jt`;
  }
  if (v >= 1000) return `Rp${Math.round(v / 1000)}rb`;
  return `Rp${v}`;
};

const parseSafeDate = (value?: string) => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const getBookingTotal = (booking: BookingRow) => {
  const explicitTotal = Number(booking.grand_total || 0);
  if (explicitTotal > 0) return explicitTotal;
  return Number(booking.total_resource || 0) + Number(booking.total_fnb || 0);
};

const isSameDay = (date: string | undefined, target: Date) => {
  const parsed = parseSafeDate(date);
  return parsed
    ? format(parsed, "yyyy-MM-dd") === format(target, "yyyy-MM-dd")
    : false;
};

// Warna ikon aksi cepat — selaras aksen mobile (_QuickAction).
const QUICK_ACTION_TONES: Record<"blue" | "green" | "amber" | "indigo" | "red", string> = {
  blue: "bg-blue-50 text-[var(--bookinaja-600)] dark:bg-blue-500/15 dark:text-blue-300",
  green: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300",
  amber: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300",
  indigo: "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300",
  red: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300",
};

export default function DashboardPage() {
  const searchParams = useSearchParams();
  const {
    user: sessionUser,
    appMode,
    tenantName,
    currentWorkspace,
    trialInfo,
  } = useAdminSession();
  const [resources, setResources] = useState<ResourceRow[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [actionFeed, setActionFeed] = useState<ActionFeedRow[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionRow | null>(
    null,
  );
  const [onboardingSummary, setOnboardingSummary] =
    useState<OnboardingSummaryResponse | null>(null);
  // Transaksi kasir terakhir (mode pos_only) — paritas section "TRANSAKSI
  // TERAKHIR" home kasir mobile. Sumber: /reports/transactions (hari ini).
  const [recentTxns, setRecentTxns] = useState<RecentTxnRow[]>([]);
  // Transaksi/bon yang butuh perhatian (piutang / belum lunas) — paritas
  // section "BUTUH PERHATIAN" home kasir mobile.
  const [attentionTxns, setAttentionTxns] = useState<RecentTxnRow[]>([]);
  // Sembunyikan omzet (ikon mata) — paritas _HeroShell mobile. Disimpan di
  // localStorage (key sama 'home_omzet_hidden') agar konsisten antar kunjungan.
  const [omzetHidden, setOmzetHidden] = useState(false);
  useEffect(() => {
    try {
      setOmzetHidden(localStorage.getItem("home_omzet_hidden") === "1");
    } catch {
      /* private mode / storage diblokir → biarkan tampil */
    }
  }, []);
  const toggleOmzetHidden = useCallback(() => {
    setOmzetHidden((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("home_omzet_hidden", next ? "1" : "0");
      } catch {
        /* abaikan */
      }
      return next;
    });
  }, []);
  // Omzet hari ini mengikuti laporan revenue (sales_orders: booking + POS +
  // self-order), BUKAN sekadar turunan /bookings — supaya sinkron dgn beranda
  // mobile untuk tenant pos_only/self-order yang penjualannya lewat kasir.
  const [revenueToday, setRevenueToday] = useState<{
    total: number;
    paid: number;
    outstanding: number;
    entries: number;
    prevTotal: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string>("");
  const [showOnboarding, setShowOnboarding] = useState(false);
  const hasLoadedRef = useRef(false);
  const refreshTimerRef = useRef<number | null>(null);

  const role = String(sessionUser?.role || "staff").toLowerCase();
  const permissions = useMemo(
    () => sessionUser?.permission_keys || [],
    [sessionUser?.permission_keys],
  );
  const tenantId = sessionUser?.tenant_id || "";
  const ownerOnly = role === "owner";
  // Mode-aware section gating: pos_only tak punya booking/resource → sembunyikan
  // panel booking-framed (sesi lantai, leaderboard resource/booking) agar
  // dashboard pos fokus ke pendapatan + antrian, bukan jargon booking.
  const bookingEnabled = appMode !== "pos_only";
  const canReadBookings =
    ownerOnly ||
    hasPermission({ role, permission_keys: permissions }, "bookings.read");
  const canManageExpenses =
    ownerOnly ||
    hasPermission({ role, permission_keys: permissions }, "expenses.read");
  const canManagePos =
    ownerOnly ||
    hasPermission({ role, permission_keys: permissions }, "pos.read");

  const fetchDashboard = useCallback(
    async (mode: "initial" | "background" = "initial") => {
      const background = mode === "background" && hasLoadedRef.current;
      if (background) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const scope = { role, permission_keys: permissions };
        const allowBookings = hasPermission(scope, "bookings.read");
        const allowResources = hasPermission(scope, "resources.read");
        const allowPos = ownerOnly || hasPermission(scope, "pos.read");
        // Baris transaksi /reports/* = izin laporan penjualan kanal mana pun
        // (backend mengunci kanalnya).
        const allowReports = ownerOnly || hasPermission(scope, ["reports.cashier", "reports.booking"]);
        // Transaksi terakhir hanya relevan di home kasir (pos_only) & butuh izin
        // laporan — selaras home kasir mobile.
        const allowRecentTxns = appMode === "pos_only" && allowReports;

        const ymd = (d: Date) =>
          `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
            d.getDate(),
          ).padStart(2, "0")}`;
        const todayStr = ymd(new Date());
        const yesterdayDate = new Date();
        yesterdayDate.setDate(yesterdayDate.getDate() - 1);
        const yesterdayStr = ymd(yesterdayDate);
        const allowDashboardSummary = allowPos || allowBookings;

        const [
          resourcesRes,
          sessionsRes,
          bookingsRes,
          actionFeedRes,
          revenueSummaryRes,
          recentTxnsRes,
        ] = await Promise.allSettled([
          allowResources
            ? api.get("/admin/resources/summary")
            : Promise.resolve(null),
          allowBookings
            ? api.get("/bookings/pos/active")
            : Promise.resolve(null),
          // Jendela 60 hari ke belakang (lewat jadwal / perlu refund / kemarin)
          // s.d. 30 hari ke depan (agenda berikutnya) — bukan seluruh histori.
          allowBookings
            ? api.get("/bookings", {
                params: { from: ymd(new Date(Date.now() - 60 * 86400000)), to: ymd(new Date(Date.now() + 30 * 86400000)) },
              })
            : Promise.resolve(null),
          allowPos
            ? api.get("/pos/action-feed?window_minutes=360&limit=80")
            : Promise.resolve(null),
          allowDashboardSummary
            ? api.get("/admin/dashboard/summary", {
                params: {
                  from: todayStr,
                  to: todayStr,
                  prev_from: yesterdayStr,
                  prev_to: yesterdayStr,
                },
              })
            : Promise.resolve(null),
          allowRecentTxns
            ? api.get("/reports/transactions", {
                params: {
                  from: todayStr,
                  to: todayStr,
                  // Hanya transaksi kasir (POS). JANGAN kirim status:"paid":
                  // order POS yang lunas tersimpan payment_status='settled'
                  // (bukan 'paid'), jadi filter 'paid' server-side membuang
                  // semuanya → daftar kosong walau ada transaksi. Saring
                  // "lunas" di klien (sisa<=0) spt home kasir mobile.
                  source: "pos",
                  page: 1,
                  page_size: 30,
                },
              })
            : Promise.resolve(null),
        ]);

        setResources(
          resourcesRes.status === "fulfilled"
            ? resourcesRes.value?.data?.items || []
            : [],
        );
        setSessions(
          sessionsRes.status === "fulfilled"
            ? sessionsRes.value?.data || []
            : [],
        );
        setBookings(
          bookingsRes.status === "fulfilled"
            ? normalizeBookings(bookingsRes.value?.data)
            : [],
        );
        setActionFeed(
          actionFeedRes.status === "fulfilled"
            ? actionFeedRes.value?.data?.items || []
            : [],
        );
        {
          const rawTxns: Record<string, unknown>[] =
            recentTxnsRes.status === "fulfilled" && recentTxnsRes.value
              ? ((recentTxnsRes.value.data?.items || []) as Record<string, unknown>[])
              : [];
          const mapTxn = (row: Record<string, unknown>): RecentTxnRow => ({
            id: cleanLabel(row.id ?? row.order_id ?? row.sales_order_id),
            ref: cleanLabel(row.ref || row.nomor),
            customer: cleanLabel(row.customer || row.pelanggan),
            method: cleanLabel(
              row.metode_label ?? row.payment_method_label ?? row.metode ?? row.payment_method,
            ),
            status: cleanLabel(row.status_bayar ?? row.payment_status),
            total: Number(row.total || 0),
            outstanding: Number(row.sisa ?? row.balance_due ?? 0),
            tanggal: humanClock(row.tanggal ?? row.created_at),
          });
          const sisaOf = (row: Record<string, unknown>) => Number(row.sisa ?? row.balance_due ?? 0);
          const bayarOf = (row: Record<string, unknown>) =>
            String(row.status_bayar ?? row.payment_status ?? "").toLowerCase();
          const isCancelled = (row: Record<string, unknown>) => {
            const s = `${String(row.status ?? "")} ${bayarOf(row)}`.toLowerCase();
            return s.includes("cancel") || s.includes("void") || s.includes("batal");
          };
          // Lunas = tak ada sisa (paritas home kasir mobile: outstanding<=0 &
          // status paid/settled). Status POS bisa 'paid' maupun 'settled'.
          setRecentTxns(
            rawTxns
              .filter((row) => sisaOf(row) <= 0 || bayarOf(row) === "paid" || bayarOf(row) === "settled")
              .map(mapTxn)
              .slice(0, 8),
          );
          // Butuh perhatian = piutang (sisa>0) atau belum lunas, non-batal.
          setAttentionTxns(
            rawTxns
              .filter((row) => {
                if (isCancelled(row)) return false;
                const bayar = bayarOf(row);
                return sisaOf(row) > 0 || (bayar !== "" && bayar !== "paid" && bayar !== "settled");
              })
              .map(mapTxn)
              .slice(0, 4),
          );
        }
        if (
          revenueSummaryRes.status === "fulfilled" &&
          revenueSummaryRes.value?.data?.revenue
        ) {
          const rev = revenueSummaryRes.value.data.revenue as Record<
            string,
            unknown
          >;
          const prev = (rev.prev_summary as Record<string, unknown>) || {};
          setRevenueToday({
            total: Number(rev.total || 0),
            paid: Number(rev.paid || 0),
            outstanding: Number(rev.outstanding || 0),
            entries: Number(rev.entries || 0),
            prevTotal: Number(prev.total || 0),
          });
        } else if (revenueSummaryRes.status === "fulfilled") {
          // Permission tak mengizinkan / tenant tanpa data → biarkan fallback.
          setRevenueToday(null);
        }
        setLoadError(false);

        if (ownerOnly) {
          const [subscriptionRes, onboardingRes] = await Promise.allSettled([
            api.get("/billing/subscription"),
            api.get("/admin/tenant/onboarding-summary"),
          ]);
          setSubscription(
            subscriptionRes.status === "fulfilled"
              ? subscriptionRes.value.data || null
              : null,
          );
          setOnboardingSummary(
            onboardingRes.status === "fulfilled"
              ? onboardingRes.value.data || null
              : null,
          );
        } else {
          setSubscription(null);
          setOnboardingSummary(null);
        }

        setLastSyncAt(
          new Date().toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit",
          }),
        );
        hasLoadedRef.current = true;
      } catch {
        if (!background) {
          setLoadError(true);
        }
        if (!background) {
          toast.error("Gagal memuat dashboard");
        }
      } finally {
        if (background) {
          setRefreshing(false);
        } else {
          setLoading(false);
        }
      }
    },
    [appMode, ownerOnly, permissions, role],
  );

  useEffect(() => {
    if (!sessionUser) return;
    void fetchDashboard("initial");
    return () => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, [fetchDashboard, sessionUser]);

  const scheduleDashboardRefresh = useCallback(
    (delay = 500) => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        void fetchDashboard("background");
      }, delay);
    },
    [fetchDashboard],
  );

  const { connected: realtimeConnected, status: realtimeStatus } = useRealtime({
    enabled: Boolean(tenantId),
    channels: tenantId
      ? [
          tenantDashboardChannel(tenantId),
          tenantBookingsChannel(tenantId),
          tenantDevicesChannel(tenantId),
        ]
      : [],
    onEvent: (event) => {
      if (
        matchesRealtimePrefix(event.type, BOOKING_EVENT_PREFIXES) ||
        matchesRealtimePrefix(event.type, DEVICE_EVENT_PREFIXES)
      ) {
        scheduleDashboardRefresh();
      }
    },
    onReconnect: () => {
      scheduleDashboardRefresh(150);
    },
  });

  const metrics = useMemo(() => {
    const totalResources = resources.length;
    const activeSessions = sessions.length;
    const occupiedPercent =
      totalResources > 0
        ? Math.round((activeSessions / totalResources) * 100)
        : 0;
    const availableResources = resources.filter(
      (resource) => resource.status === "available",
    ).length;
    const maintenanceResources = resources.filter(
      (resource) => resource.status === "maintenance",
    ).length;
    const today = new Date();
    const todayBookings = bookings.filter((booking) =>
      isSameDay(booking.start_time || booking.created_at, today),
    ).length;
    // Sumber kebenaran omzet = laporan revenue (booking + POS + self-order).
    // Fallback ke turunan /bookings hanya bila summary belum termuat.
    const todayRevenue =
      revenueToday?.total ??
      bookings
        .filter((booking) =>
          isSameDay(booking.start_time || booking.created_at, today),
        )
        .reduce((sum, booking) => sum + getBookingTotal(booking), 0);
    const actionRequiredCount = actionFeed.length;
    const verificationCount = actionFeed.filter(
      (item) =>
        String(item.payment_status || "").toLowerCase() ===
        "awaiting_verification",
    ).length;

    return {
      totalResources,
      activeSessions,
      occupiedPercent,
      availableResources,
      maintenanceResources,
      todayBookings,
      todayRevenue,
      actionRequiredCount,
      verificationCount,
      plan: subscription?.plan || "-",
      status: subscription?.status || "-",
    };
  }, [actionFeed, bookings, resources, sessions, subscription, revenueToday]);

  // Agenda "Berikutnya" (mirror dash.upcoming mobile) — booking yang jam
  // mulainya masih di depan & belum selesai/batal, diurutkan paling dekat dulu.
  const upcomingBookings = useMemo(() => {
    const nowMs = Date.now();
    // Sesi yang dimulai lebih awal dari jadwal sudah ada di Sesi aktif —
    // jangan tampil dua kali (paritas mobile).
    const liveIds = new Set(sessions.map((s) => s.id));
    return bookings
      .filter((booking) => {
        if (liveIds.has(booking.id)) return false;
        const start = parseSafeDate(booking.start_time);
        if (!start) return false;
        const status = String(booking.status || "").toLowerCase();
        if (["completed", "cancelled", "canceled", "no_show"].includes(status))
          return false;
        return start.getTime() >= nowMs;
      })
      .sort(
        (a, b) =>
          (parseSafeDate(a.start_time)?.getTime() || 0) -
          (parseSafeDate(b.start_time)?.getTime() || 0),
      );
  }, [bookings, sessions]);

  const greetingName = useMemo(() => {
    const raw = String(sessionUser?.name || "").trim();
    if (!raw) return ownerOnly ? "Owner" : "Tim";
    return raw.split(" ")[0];
  }, [sessionUser?.name, ownerOnly]);

  const greetingTime = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 11) return "Selamat pagi";
    if (hour < 15) return "Selamat siang";
    if (hour < 19) return "Selamat sore";
    return "Selamat malam";
  }, []);

  // Subjudul header (paritas "workspace · tanggal" mobile).
  const workspaceName = String(currentWorkspace?.name || tenantName || "").trim();
  const todayLabel = useMemo(
    () =>
      new Date().toLocaleDateString("id-ID", {
        weekday: "short",
        day: "2-digit",
        month: "short",
      }),
    [],
  );

  // Chip trial/grace di header — hanya owner (billing area owner), paritas chip
  // trial/grace di _Header mobile.
  const trialChip = useMemo<{ label: string; tone: "grace" | "trial" } | null>(() => {
    if (!ownerOnly || !trialInfo) return null;
    if (trialInfo.graceActive) {
      // Pill fase (paritas chip mobile): Berakhir · Dibatasi · Terkunci.
      const ph = trialInfo.gracePhase ?? 1;
      return { label: ph >= 3 ? "Terkunci" : ph >= 2 ? "Dibatasi" : "Berakhir", tone: "grace" };
    }
    const days = trialInfo.daysLeft;
    if (typeof days === "number" && days <= 7) {
      return {
        label: days <= 0 ? "Trial · hari ini" : `Trial · ${days} hari`,
        tone: "trial",
      };
    }
    return null;
  }, [ownerOnly, trialInfo]);

  const revenueComparison = useMemo(() => {
    // Pembanding "kemarin" ikut sumber yang sama (prev_summary dari laporan
    // revenue); fallback ke turunan /bookings bila summary belum termuat.
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    const yesterdayRevenue =
      revenueToday?.prevTotal ??
      bookings
        .filter((booking) =>
          isSameDay(booking.start_time || booking.created_at, yesterday),
        )
        .reduce((sum, booking) => sum + getBookingTotal(booking), 0);
    const delta = metrics.todayRevenue - yesterdayRevenue;
    const percent =
      yesterdayRevenue > 0 ? Math.round((delta / yesterdayRevenue) * 100) : null;
    return { yesterdayRevenue, delta, percent };
  }, [bookings, metrics.todayRevenue, revenueToday]);

  const liveSessions = useMemo(() => {
    const now = Date.now();
    return sessions
      .map((session) => {
        const end = parseSafeDate(session.end_time);
        const remainingMin = end
          ? Math.round((end.getTime() - now) / 60000)
          : null;
        const start = parseSafeDate(session.start_time);
        return {
          id: session.id,
          resourceName: session.resource_name || "Tanpa unit",
          customerName: session.customer_name || "Guest",
          startLabel: start ? format(start, "HH:mm") : null,
          endLabel: end ? format(end, "HH:mm") : null,
          remainingMin,
          pay: payPill(session),
        };
      })
      .sort(
        (a, b) =>
          (a.remainingMin ?? Number.POSITIVE_INFINITY) -
          (b.remainingMin ?? Number.POSITIVE_INFINITY),
      );
  }, [sessions]);

  // Sesi lewat selesai > 24 jam = lupa ditutup, bukan sedang berjalan.
  // Dipisah agar Sesi aktif & angka Berlangsung tak membengkak (paritas mobile).
  const isStale = (s: { remainingMin: number | null }) =>
    s.remainingMin != null && s.remainingMin < -STALE_SESSION_MIN;
  const activeLive = useMemo(() => liveSessions.filter((s) => !isStale(s)), [liveSessions]);
  const staleSessions = liveSessions.length - activeLive.length;

  const overtimeSessions = useMemo(
    () =>
      activeLive.filter(
        (session) => session.remainingMin != null && session.remainingMin < 0,
      ).length,
    [activeLive],
  );

  type ActionTone = "amber" | "rose" | "sky";
  const actionQueue = useMemo(() => {
    const items: Array<{
      label: string;
      value: string;
      detail: string;
      href: string;
      icon: LucideIcon;
      tone: ActionTone;
    }> = [];

    if (canManagePos && metrics.verificationCount > 0) {
      items.push({
        label: "Verifikasi pembayaran",
        value: String(metrics.verificationCount),
        detail: "Bukti bayar manual menunggu persetujuan.",
        href: "/admin/pos",
        icon: CheckCircle2,
        tone: "amber",
      });
    }

    const otherActions = Math.max(
      0,
      metrics.actionRequiredCount - metrics.verificationCount,
    );
    if (canManagePos && otherActions > 0) {
      items.push({
        label: "Antrian POS",
        value: String(otherActions),
        detail: "Sesi atau pembayaran yang perlu dituntaskan.",
        href: "/admin/pos",
        icon: Clock3,
        tone: "sky",
      });
    }

    if (canReadBookings && staleSessions > 0) {
      items.push({
        label: "Belum ditutup",
        value: String(staleSessions),
        detail: "Sesi sudah lewat lebih dari sehari tapi belum diselesaikan.",
        href: "/admin/bookings?view=list",
        icon: AlertCircle,
        tone: "rose",
      });
    }

    if (canReadBookings && overtimeSessions > 0) {
      items.push({
        label: "Sesi lewat waktu",
        value: String(overtimeSessions),
        detail: "Sudah melewati jam selesai, cek untuk closing.",
        href: "/admin/bookings?view=list",
        icon: AlertCircle,
        tone: "rose",
      });
    }

    // Lewat jadwal: belum dimulai padahal jam selesai sudah lewat → admin putuskan
    // (tandai tidak hadir / mulai / batalkan). Tidak otomatis no-show.
    const nowMs = Date.now();
    const overdueCount = bookings.filter((b) => {
      const st = String(b.status || "").toLowerCase();
      if (st !== "pending" && st !== "confirmed") return false;
      const end = parseSafeDate(b.end_time);
      return !!end && end.getTime() < nowMs;
    }).length;
    if (canReadBookings && overdueCount > 0) {
      items.push({
        label: "Lewat jadwal",
        value: String(overdueCount),
        detail: "Belum dimulai padahal jadwal sudah lewat — tandai tidak hadir, mulai, atau batalkan.",
        href: "/admin/bookings?view=list",
        icon: CalendarClock,
        tone: "amber",
      });
    }

    // Sudah bayar tapi booking gugur → admin wajib refund manual (paritas mobile).
    const refundCount = bookings.filter((b) => b.needs_refund).length;
    if (canReadBookings && refundCount > 0) {
      items.push({
        label: "Perlu refund",
        value: String(refundCount),
        detail: "Pelanggan sudah bayar tapi booking tidak berlaku.",
        href: "/admin/bookings?view=list",
        icon: Wallet,
        tone: "rose",
      });
    }

    return items;
  }, [
    bookings,
    canManagePos,
    canReadBookings,
    metrics.actionRequiredCount,
    metrics.verificationCount,
    overtimeSessions,
    staleSessions,
  ]);

  // Total "perlu aksi" untuk badge hero (paritas needsActionTotal mobile).
  const heroNeedsAction = useMemo(
    () => actionQueue.reduce((sum, item) => sum + (Number(item.value) || 0), 0),
    [actionQueue],
  );

  // Trio stat hero — persis mobile (dashboard.dart): booking → Booking /
  // Berlangsung / Akan datang; kasir (pos_only) → Transaksi / Diterima /
  // Piutang. TANPA tile "Customer" (mobile hero tak punya).
  const heroStats = useMemo<{ label: string; value: string }[]>(() => {
    if (bookingEnabled && canReadBookings) {
      return [
        { label: "Booking", value: String(metrics.todayBookings) },
        { label: "Berlangsung", value: String(activeLive.length) },
        { label: "Akan datang", value: String(upcomingBookings.length) },
      ];
    }
    if (canManagePos) {
      return [
        { label: "Transaksi", value: revenueToday ? String(revenueToday.entries) : "—" },
        { label: "Diterima", value: revenueToday ? formatRpShort(revenueToday.paid) : "—" },
        { label: "Piutang", value: revenueToday ? formatRpShort(revenueToday.outstanding) : "—" },
      ];
    }
    return [];
  }, [
    bookingEnabled,
    canManagePos,
    canReadBookings,
    activeLive.length,
    metrics.todayBookings,
    revenueToday,
    upcomingBookings.length,
  ]);

  // Badge hero — booking: "N perlu aksi"/"Semua beres"; kasir: "N struk"
  // (jumlah transaksi hari ini), paritas mobile.
  const heroBadge = useMemo<{ label: string; ok: boolean } | null>(() => {
    if (!bookingEnabled && canManagePos) {
      return { label: `${revenueToday?.entries ?? 0} struk`, ok: true };
    }
    if (bookingEnabled && canReadBookings) {
      return heroNeedsAction > 0
        ? { label: `${heroNeedsAction} perlu aksi`, ok: false }
        : { label: "Semua beres", ok: true };
    }
    return null;
  }, [bookingEnabled, canManagePos, canReadBookings, heroNeedsAction, revenueToday]);

  const onboardingSteps = useMemo<OnboardingStep[]>(() => {
    if (!ownerOnly || !onboardingSummary?.steps?.length) return [];

    const iconByStepId: Record<string, LucideIcon> = {
      business_info: Store,
      identity: Building2,
      resources: Monitor,
      payments: Wallet,
      branding: ImagePlus,
    };

    return onboardingSummary.steps.map((step) => ({
      ...step,
      icon: iconByStepId[step.id] || Sparkles,
    }));
  }, [onboardingSummary, ownerOnly]);

  const completedOnboardingSteps = onboardingSteps.filter(
    (step) => step.complete,
  ).length;
  const onboardingProgress =
    onboardingSummary?.progress_percent ??
    (onboardingSteps.length
      ? Math.round((completedOnboardingSteps / onboardingSteps.length) * 100)
      : 100);
  const onboardingDismissKey = tenantId
    ? `tenant-onboarding-dismissed:${tenantId}`
    : "";
  const onboardingWelcome = searchParams.get("welcome") === "1";

  // Nyalakan checklist onboarding untuk owner saat setup tenant belum selesai
  // & belum di-sembunyikan. Tanpa ini showOnboarding tak pernah true → checklist
  // tidak muncul (paritas dgn mobile yang menampilkan guided setup otomatis).
  useEffect(() => {
    if (!ownerOnly || onboardingSteps.length === 0) {
      setShowOnboarding(false);
      return;
    }
    const dismissed =
      onboardingDismissKey && typeof window !== "undefined"
        ? window.localStorage.getItem(onboardingDismissKey) === "1"
        : false;
    const incomplete =
      onboardingProgress < 100 ||
      onboardingSteps.some((step) => step.required !== false && !step.complete);
    // Welcome (baru buat workspace) tetap tampil walau pernah di-dismiss.
    setShowOnboarding(incomplete && (onboardingWelcome || !dismissed));
  }, [
    ownerOnly,
    onboardingSteps,
    onboardingProgress,
    onboardingDismissKey,
    onboardingWelcome,
  ]);

  // Aksi cepat gaya mobile (_bookingQuick): Booking · Kasir · Kas · Laporan ·
  // Biaya, masing-masing kartu ikon berwarna. Tampil utk semua peran (termasuk
  // owner) & digerbang per izin/fitur — menggantikan tombol "Baru" di toolbar.
  const scope = { role, permission_keys: permissions };
  const canCreateBookings = ownerOnly || hasPermission(scope, "bookings.create");
  const canReadReports = ownerOnly || hasPermission(scope, ["reports.cashier", "reports.booking"]);
  // "Kas" buka dialog sesi kas in-place (paritas CashScreen mobile), bukan
  // pindah halaman — hanya saat fitur sesi kas menyala untuk tenant ini.
  const cash = useCashSession();
  const quickActions = (
    [
      bookingEnabled && canCreateBookings
        ? { href: "/admin/bookings/new", label: "Booking", icon: Plus, tone: "blue" as const }
        : null,
      canManagePos
        ? { href: "/admin/kasir", label: "Kasir", icon: ShoppingCart, tone: "green" as const }
        : null,
      canManagePos && (cash.sessionEnabled || cash.drawerEnabled)
        ? { onClick: () => cash.setDialogOpen(true), label: "Kas", icon: Wallet, tone: "amber" as const }
        : null,
      canReadReports
        ? { href: "/admin/reports", label: "Laporan", icon: BarChart3, tone: "indigo" as const }
        : null,
      canManageExpenses
        ? { href: "/admin/expenses", label: "Biaya", icon: Banknote, tone: "red" as const }
        : null,
    ].filter(Boolean) as Array<{
      href?: string;
      onClick?: () => void;
      label: string;
      icon: LucideIcon;
      tone: "blue" | "green" | "amber" | "indigo" | "red";
    }>
  );

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3 px-3 pb-20 pt-3 font-plus-jakarta md:px-5">
      {ownerOnly ? <PaymentSetupNudge /> : null}
      {ownerOnly ? (
        <ProductTour
          active={Boolean(onboardingSummary?.is_published) && onboardingSummary?.tour_done === false}
          steps={PRODUCT_TOUR_STEPS}
        />
      ) : null}
      {/* Header: sapaan + nama + workspace·tanggal + status realtime
          (paritas _Header mobile). */}
      <div className="flex items-start justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-slate-400 dark:text-slate-500">
            {greetingTime},
          </p>
          <h1 className="truncate text-2xl font-semibold leading-tight tracking-tight text-slate-950 dark:text-white">
            {greetingName}
          </h1>
          {workspaceName ? (
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500">
              <Store className="h-3 w-3" />
              <span className="truncate">
                {workspaceName} · {todayLabel}
              </span>
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {trialChip ? (
            <Link
              href="/admin/settings/billing/subscribe"
              prefetch={false}
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold",
                trialChip.tone === "grace"
                  ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-200"
                  : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-200",
              )}
            >
              <Clock3 className="h-3 w-3" />
              {trialChip.label}
            </Link>
          ) : null}
          <RealtimePill connected={realtimeConnected} status={realtimeStatus} />
          <span className="hidden text-[11px] font-medium text-slate-400 dark:text-slate-500 sm:inline">
            {refreshing ? "Menyegarkan…" : `Sinkron ${lastSyncAt || "--:--"}`}
          </span>
        </div>
      </div>

      {/* Hero gradient omzet (paritas _HeroShell mobile): label + angka besar,
          badge perlu-aksi, panel stat trio. */}
      <section className="overflow-hidden rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-4 shadow-[0_10px_28px_-14px_rgba(13,21,38,0.7)] sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/70">
                {ownerOnly ? "Omzet hari ini" : "Kondisi lantai"}
              </p>
              {ownerOnly && !loading ? (
                <button
                  type="button"
                  onClick={toggleOmzetHidden}
                  aria-label={omzetHidden ? "Tampilkan omzet" : "Sembunyikan omzet"}
                  className="-my-1 rounded-md p-1 text-white/70 transition hover:text-white"
                >
                  {omzetHidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              ) : null}
            </div>
            {ownerOnly ? (
              <>
                {loading ? (
                  <Skeleton className="mt-2 h-9 w-44 rounded-md bg-white/20" />
                ) : (
                  <h2 className="mt-2 text-3xl font-extrabold leading-none tracking-tight text-white sm:text-[2.3rem]">
                    {omzetHidden ? maskDigits(`Rp ${formatIDR(metrics.todayRevenue)}`) : `Rp ${formatIDR(metrics.todayRevenue)}`}
                  </h2>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {!omzetHidden && Number(revenueComparison.percent || 0) !== 0 ? (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                        revenueComparison.delta >= 0
                          ? "bg-emerald-400/20 text-emerald-100"
                          : "bg-rose-400/20 text-rose-100",
                      )}
                    >
                      {revenueComparison.delta >= 0 ? "▲" : "▼"}
                      {Math.abs(Number(revenueComparison.percent || 0))}% vs kemarin
                    </span>
                  ) : null}
                  <span className="text-[12px] text-white/70">
                    {omzetHidden
                      ? "Omzet disembunyikan"
                      : revenueComparison.yesterdayRevenue > 0
                        ? `Kemarin Rp ${formatIDR(revenueComparison.yesterdayRevenue)}`
                        : "Omzet hari ini"}
                  </span>
                </div>
              </>
            ) : (
              <>
                {loading ? (
                  <Skeleton className="mt-2 h-9 w-24 rounded-md bg-white/20" />
                ) : (
                  <div className="mt-2 flex items-end gap-2">
                    <h2 className="text-3xl font-extrabold leading-none tracking-tight text-white sm:text-[2.3rem]">
                      {metrics.activeSessions}
                    </h2>
                    <span className="pb-1 text-sm font-medium text-white/70">sesi aktif</span>
                  </div>
                )}
                <p className="mt-2 text-[12px] text-white/70">
                  Okupansi {metrics.occupiedPercent}% hari ini
                </p>
              </>
            )}
          </div>
          {!loading && heroBadge ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/20 bg-white/15 px-3 py-1.5 text-[11px] font-bold text-white">
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  heroBadge.ok ? "bg-emerald-300" : "bg-amber-300",
                )}
              />
              {omzetHidden && appMode === "pos_only" ? maskDigits(heroBadge.label) : heroBadge.label}
            </span>
          ) : null}
        </div>

        {/* Panel stat trio (glass) — paritas _HeroStatPanel mobile. */}
        {heroStats.length ? (
          <div className="mt-4 grid grid-cols-3 overflow-hidden rounded-xl border border-white/16 bg-white/10">
            {heroStats.map((stat, index) => (
              <div
                key={stat.label}
                className={cn(
                  "px-3 py-3 text-center",
                  index > 0 ? "border-l border-white/16" : "",
                )}
              >
                {loading ? (
                  <Skeleton className="mx-auto h-5 w-10 rounded bg-white/20" />
                ) : (
                  <div className="text-base font-black leading-none text-white">
                    {omzetHidden && appMode === "pos_only" ? maskDigits(stat.value) : stat.value}
                  </div>
                )}
                <div className="mt-1.5 truncate text-[10px] font-semibold text-white/70">
                  {stat.label}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* Aksi cepat (paritas section "AKSI CEPAT" mobile) — kartu ikon berwarna. */}
      {quickActions.length ? (
        <section className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
            Aksi cepat
          </p>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
            {quickActions.map((action) => {
              const tileClass =
                "flex flex-col items-center gap-1.5 rounded-2xl border border-slate-200 bg-white p-3 text-center shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950 dark:hover:bg-white/5";
              const inner = (
                <>
                  <span
                    className={cn(
                      "flex h-10 w-10 items-center justify-center rounded-xl",
                      QUICK_ACTION_TONES[action.tone],
                    )}
                  >
                    <action.icon className="h-5 w-5" />
                  </span>
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    {action.label}
                  </span>
                </>
              );
              return action.href ? (
                <Link key={action.label} href={action.href} prefetch={false} className={tileClass}>
                  {inner}
                </Link>
              ) : (
                <button key={action.label} type="button" onClick={action.onClick} className={tileClass}>
                  {inner}
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Dialog sesi kas (buka/tutup shift & kas masuk/keluar) — dipicu tile "Kas". */}
      {cash.sessionEnabled || cash.drawerEnabled ? (
        <CashSessionDialog
          open={cash.dialogOpen}
          onOpenChange={cash.setDialogOpen}
          cash={cash}
        />
      ) : null}

      {ownerOnly && showOnboarding && onboardingSteps.length ? (
        <DashboardPanel
          eyebrow="Onboarding owner"
          title="Tenant baru kamu belum selesai disiapkan"
          description="Checklist pendek untuk menuntaskan setup tenant."
          actions={
            <Button
              type="button"
              variant="ghost"
              className="rounded-lg"
              onClick={() => {
                if (onboardingDismissKey) {
                  window.localStorage.setItem(onboardingDismissKey, "1");
                }
                setShowOnboarding(false);
              }}
            >
              <X className="mr-2 h-4 w-4" />
              Sembunyikan
            </Button>
          }
        >
          <div className="grid gap-4 xl:grid-cols-[0.95fr_1.05fr]">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/40">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                    Progress
                  </div>
                  <div className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
                    {onboardingProgress}%
                  </div>
                </div>
                <Badge className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-medium uppercase text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
                  {completedOnboardingSteps}/{onboardingSteps.length} selesai
                </Badge>
              </div>
              <div className="mt-4 h-2 rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-[var(--bookinaja-600)]"
                  style={{ width: `${Math.max(onboardingProgress, 6)}%` }}
                />
              </div>
              <div className="mt-4 space-y-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <p>
                  Fokus dulu ke identitas bisnis dan katalog resource. Dua area
                  ini paling berpengaruh ke rasa “siap live”.
                </p>
                <p>
                  Begitu itu rapi, owner biasanya jauh lebih enak lanjut ke
                  metode bayar dan page builder.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {onboardingSteps.map((step, index) => (
                <div
                  key={step.id}
                  className={cn(
                    "rounded-lg border p-4 transition-colors",
                    step.complete
                      ? "border-emerald-200 bg-emerald-50 dark:border-emerald-500/20 dark:bg-emerald-500/10"
                      : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950",
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                        step.complete
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-100 text-slate-700 dark:bg-slate-900 dark:text-slate-200",
                      )}
                    >
                      {step.complete ? (
                        <CheckCircle2 className="h-5 w-5" />
                      ) : (
                        <step.icon className="h-5 w-5" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                          Step {index + 1}
                        </div>
                        {step.required ? (
                          <Badge className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium uppercase text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
                            Prioritas
                          </Badge>
                        ) : null}
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                        {step.label}
                      </div>
                      <div className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                        {step.description}
                      </div>
                      <div className="mt-3">
                        <Button
                          asChild
                          size="sm"
                          className={cn(
                            "rounded-lg",
                            step.complete
                              ? "bg-emerald-600 text-white hover:bg-emerald-500"
                              : "bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]",
                          )}
                        >
                          <Link href={step.href} prefetch={false}>
                            {step.complete ? "Review lagi" : "Lanjut setup"}
                            <ArrowRight className="ml-2 h-4 w-4" />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </DashboardPanel>
      ) : null}

      {loadError && !hasLoadedRef.current ? (
        <AdminSurfaceError
          title="Dashboard gagal dimuat"
          description="Semua panel dashboard bergantung pada data operasional awal. Muat ulang sebelum memakai angka di halaman ini."
          action={
            <Button
              onClick={() => void fetchDashboard("initial")}
              variant="outline"
              className="rounded-xl"
            >
              Coba lagi
            </Button>
          }
        />
      ) : (
        <>
          {/* Perlu ditindak — paritas section "PERLU DITINDAK / BUTUH PERHATIAN"
              mobile (prioritas paling atas). */}
          {(bookingEnabled && canReadBookings) || canManagePos ? (
            <DashboardPanel
              eyebrow="Prioritas"
              title={appMode === "pos_only" ? "Butuh perhatian" : "Perlu ditindak"}
              description="Yang sebaiknya dituntaskan lebih dulu."
            >
              {appMode === "pos_only" && canManagePos ? (
                attentionTxns.length ? (
                  <div className="space-y-2">
                    {attentionTxns.map((txn) => {
                      const title = txn.customer || txn.ref || "Transaksi";
                      const meta = [
                        txn.ref && txn.ref !== title ? txn.ref : "",
                        txn.method,
                        humanTxnStatus(txn.status),
                        txn.tanggal,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      const row = (
                        <div className="flex items-center gap-3 rounded-xl border border-[var(--admin-line-soft)] bg-[var(--admin-surface-soft)] px-3 py-2.5">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/12 dark:text-amber-300">
                            <AlertCircle className="h-4 w-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                              {title}
                            </div>
                            {meta ? (
                              <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                                {meta}
                              </div>
                            ) : null}
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="text-sm font-semibold text-slate-950 dark:text-white">
                              Rp {formatIDR(txn.total)}
                            </div>
                            {txn.outstanding > 0 ? (
                              <div className="mt-0.5 text-[11px] font-semibold text-rose-500">
                                Sisa Rp {formatIDR(txn.outstanding)}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                      return (
                        <Link
                          key={txn.id || txn.ref || title}
                          href={txn.id ? `/admin/kasir/pesanan/${txn.id}` : "/admin/pos"}
                          prefetch={false}
                          className="block"
                        >
                          {row}
                        </Link>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200">
                    <CheckCircle2 className="h-5 w-5 shrink-0" />
                    Tidak ada item yang perlu perhatian khusus.
                  </div>
                )
              ) : actionQueue.length ? (
                <div className="space-y-2.5">
                  {actionQueue.map((item) => (
                    <ActionQueueItem key={item.label} item={item} />
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200">
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  Tidak ada yang mendesak. Operasional aman terkendali.
                </div>
              )}
            </DashboardPanel>
          ) : null}

          {/* Sesi aktif — paritas section "SESI AKTIF" mobile. */}
          {bookingEnabled && canReadBookings ? (
            <DashboardPanel
              eyebrow="Operasional"
              title="Sesi aktif"
              description="Sesi yang berjalan di lantai sekarang."
            >
              {activeLive.length ? (
                <div className="space-y-2">
                  {activeLive.slice(0, DASH_ROWS).map((session) => (
                    <LiveSessionRow key={session.id} session={session} />
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/30 dark:text-slate-400">
                  Belum ada sesi aktif. Mulai sesi dari POS saat customer datang.
                </div>
              )}
              {canManagePos && activeLive.length ? (
                <div className="flex justify-end">
                  <Button asChild variant="outline">
                    <Link href="/admin/pos" prefetch={false}>
                      {activeLive.length > DASH_ROWS ? `Lihat semua (${activeLive.length})` : "Buka POS"}
                      <ArrowRight className="ml-2 h-4 w-4" />
                    </Link>
                  </Button>
                </div>
              ) : null}
            </DashboardPanel>
          ) : null}

          {/* Transaksi terakhir — paritas section "TRANSAKSI TERAKHIR" home
              kasir mobile (hanya pos_only). */}
          {appMode === "pos_only" && canManagePos ? (
            <DashboardPanel
              eyebrow="Kasir"
              title="Transaksi terakhir"
              description="Transaksi kasir yang sudah lunas hari ini."
            >
              {recentTxns.length ? (
                <div className="space-y-2">
                  {recentTxns.map((txn) => {
                    const title = txn.customer || txn.ref || "Pesanan";
                    const meta = [
                      txn.ref && txn.ref !== title ? txn.ref : "",
                      txn.method,
                      humanTxnStatus(txn.status),
                      txn.tanggal,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    const inner = (
                      <>
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/12 dark:text-emerald-300">
                          <Banknote className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                            {title}
                          </div>
                          {meta ? (
                            <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                              {meta}
                            </div>
                          ) : null}
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-sm font-semibold text-slate-950 dark:text-white">
                            Rp {formatIDR(txn.total)}
                          </div>
                          {txn.outstanding > 0 ? (
                            <div className="mt-0.5 text-[11px] font-semibold text-rose-500">
                              Sisa Rp {formatIDR(txn.outstanding)}
                            </div>
                          ) : null}
                        </div>
                      </>
                    );
                    const rowClass =
                      "flex items-center gap-3 rounded-xl border border-[var(--admin-line-soft)] bg-[var(--admin-surface-soft)] px-3 py-2.5";
                    return txn.id ? (
                      <Link
                        key={txn.id}
                        href={`/admin/kasir/pesanan/${txn.id}`}
                        prefetch={false}
                        className={cn(rowClass, "transition hover:border-slate-300 dark:hover:border-white/20")}
                      >
                        {inner}
                      </Link>
                    ) : (
                      <div key={txn.ref || title} className={rowClass}>
                        {inner}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/30 dark:text-slate-400">
                  Belum ada transaksi. Transaksi kasir hari ini akan tampil di sini.
                </div>
              )}
              {recentTxns.length ? (
                <div className="flex justify-end">
                  <Button asChild variant="outline">
                    <Link href="/admin/reports/transactions" prefetch={false}>
                      Lihat semua transaksi
                      <ArrowRight className="ml-2 h-4 w-4" />
                    </Link>
                  </Button>
                </div>
              ) : null}
            </DashboardPanel>
          ) : null}

          {/* BERIKUTNYA — agenda booking mendatang (mirror section "Berikutnya"
              dashboard mobile). Panel analitik (tren, leaderboard, transaksi
              terbaru) sengaja tak ditaruh di sini: pindah ke Analitik/Laporan
              agar dashboard seringkas mobile. */}
          {bookingEnabled && canReadBookings ? (
            <DashboardPanel
              eyebrow="Agenda"
              title="Berikutnya"
              description="Booking mendatang yang sudah terjadwal."
            >
              {upcomingBookings.length ? (
                <div className="space-y-2">
                  {upcomingBookings.slice(0, DASH_ROWS).map((booking) => {
                    const start = parseSafeDate(booking.start_time);
                    return (
                      <Link
                        key={booking.id}
                        href={`/admin/bookings/${booking.id}`}
                        prefetch={false}
                        className="group flex items-center gap-3 rounded-xl border border-l-4 border-[var(--admin-line-soft)] border-l-amber-400 bg-[var(--admin-surface-soft)] px-3 py-2.5 transition hover:border-slate-300 hover:border-l-amber-400 hover:bg-slate-100 dark:hover:border-slate-700 dark:hover:bg-slate-900/60"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                            {booking.customer_name || "Guest"}
                            <span className="font-normal text-slate-400"> · {booking.resource_name || "-"}</span>
                          </div>
                          <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {start ? `${whenLabel(start)} · ${relLabel(start)}` : "-"}
                          </div>
                        </div>
                        <PayPillBadge pay={payPill(booking)} />
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/30 dark:text-slate-400">
                  Belum ada agenda berikutnya. Booking mendatang akan tampil di sini.
                </div>
              )}
              {upcomingBookings.length ? (
                <div className="flex justify-end">
                  <Button asChild variant="outline">
                    <Link href="/admin/bookings" prefetch={false}>
                      {upcomingBookings.length > DASH_ROWS ? `Lihat semua (${upcomingBookings.length})` : "Lihat semua booking"}
                      <ArrowRight className="ml-2 h-4 w-4" />
                    </Link>
                  </Button>
                </div>
              ) : null}
            </DashboardPanel>
          ) : null}

          {!ownerOnly && quickActions.length === 0 ? (
            <DashboardPanel
              eyebrow="Mode staf"
              title="Akses operasional terbatas"
              description="Modul sensitif tetap disimpan untuk owner."
            >
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900/30 dark:text-slate-300">
                Saat ini akun ini belum memiliki modul operasional tambahan yang
                bisa dibuka.
              </div>
            </DashboardPanel>
          ) : null}
        </>
      )}
    </div>
  );
}


const PAY_TONE: Record<PayPill["tone"], string> = {
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/12 dark:text-emerald-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/12 dark:text-amber-300",
  red: "bg-rose-50 text-rose-700 dark:bg-rose-500/12 dark:text-rose-300",
  slate: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
};

function PayPillBadge({ pay }: { pay: PayPill | null }) {
  if (!pay) return null;
  return (
    <span className={cn("shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold", PAY_TONE[pay.tone])}>
      {pay.label}
    </span>
  );
}

// Tile sesi berjalan — paritas _LiveRow mobile: strip warna status waktu,
// "Pelanggan · Unit", "13:00–17:00 · Sisa/Lewat …", pill status bayar.
function LiveSessionRow({
  session,
}: {
  session: {
    id: string;
    resourceName: string;
    customerName: string;
    startLabel: string | null;
    endLabel: string | null;
    remainingMin: number | null;
    pay: PayPill | null;
  };
}) {
  const t = liveTime(session.remainingMin);
  const strip = t.tone === "over" ? "border-l-rose-500" : t.tone === "soon" ? "border-l-amber-400" : "border-l-blue-500";
  const timeColor =
    t.tone === "over"
      ? "font-semibold text-rose-600 dark:text-rose-300"
      : t.tone === "soon"
        ? "font-semibold text-amber-600 dark:text-amber-300"
        : "";
  const range = session.startLabel && session.endLabel ? `${session.startLabel}–${session.endLabel}` : session.endLabel ? `s.d. ${session.endLabel}` : "";

  return (
    <Link
      href={`/admin/bookings/${session.id}`}
      prefetch={false}
      className={cn(
        "group flex items-center gap-3 rounded-xl border border-l-4 border-[var(--admin-line-soft)] bg-[var(--admin-surface-soft)] px-3 py-2.5 transition hover:bg-slate-100 dark:hover:bg-slate-900/60",
        strip,
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold text-slate-950 dark:text-white">
          {session.customerName}
          <span className="font-normal text-slate-400"> · {session.resourceName}</span>
        </div>
        <div className="truncate text-xs text-slate-500 dark:text-slate-400">
          {range ? `${range} · ` : ""}
          <span className={timeColor}>{t.label}</span>
        </div>
      </div>
      <PayPillBadge pay={session.pay} />
    </Link>
  );
}

function ActionQueueItem({
  item,
}: {
  item: {
    label: string;
    value: string;
    detail: string;
    href: string;
    icon: LucideIcon;
    tone: "amber" | "rose" | "sky";
  };
}) {
  const toneClass: Record<"amber" | "rose" | "sky", string> = {
    amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/12 dark:text-amber-200",
    rose: "bg-rose-50 text-rose-700 dark:bg-rose-500/12 dark:text-rose-200",
    sky: "bg-sky-50 text-sky-700 dark:bg-sky-500/12 dark:text-sky-200",
  };
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      prefetch={false}
      className="group flex items-center gap-3 rounded-xl border border-[var(--admin-line-soft)] bg-[var(--admin-surface-soft)] px-3 py-3 transition hover:border-slate-300 hover:bg-slate-100 dark:hover:border-slate-700 dark:hover:bg-slate-900/60"
    >
      <div
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
          toneClass[item.tone],
        )}
      >
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-950 dark:text-white">
            {item.label}
          </span>
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 text-[11px] font-bold",
              toneClass[item.tone],
            )}
          >
            {item.value}
          </span>
        </div>
        <div className="mt-0.5 text-xs leading-5 text-slate-500 dark:text-slate-400">
          {item.detail}
        </div>
      </div>
      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5" />
    </Link>
  );
}

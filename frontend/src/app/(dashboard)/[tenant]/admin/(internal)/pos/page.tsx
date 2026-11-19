"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  MonitorPlay,
  ChevronRight,
  Store,
  UtensilsCrossed,
  ShoppingBag,
  Search,
  AlertTriangle,
  ChevronLeft,
  ShoppingCart,
  ClipboardList,
  Plus,
  History,
  ReceiptText,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import api from "@/lib/api";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { hasPermission } from "@/lib/admin-access";
import { useRealtime } from "@/lib/realtime/use-realtime";
import {
  tenantBookingsChannel,
  tenantDashboardChannel,
  tenantOrdersChannel,
} from "@/lib/realtime/channels";
import {
  BOOKING_EVENT_PREFIXES,
  matchesRealtimePrefix,
} from "@/lib/realtime/event-types";
import {
  POSControlHub,
  type POSControlAction,
  type POSSalesOrderDetail,
  type POSSessionDetail,
} from "@/components/pos/pos-control-hub";
import { BookingDetailView } from "@/components/booking/booking-detail-view";
import type { FnBMenuItem } from "@/components/pos/fnb-catalog-dialog";
import { format, differenceInMinutes } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import { RealtimePill } from "@/components/dashboard/realtime-pill";
import { useAdminSession } from "@/components/dashboard/admin-session-context";

type POSFeedItem = {
  kind: "booking" | "sales_order";
  id: string;
  tenant_id: string;
  resource_id: string;
  resource_name?: string;
  customer_id?: string | null;
  customer_name?: string;
  customer_phone?: string;
  status?: string;
  payment_status?: string;
  deposit_override_active?: boolean;
  action_label?: string;
  priority?: number;
  scheduled_at?: string | null;
  end_time?: string | null;
  total?: number;
  balance_due?: number;
  operating_mode?: string;
};

const POS_UPCOMING_WINDOW_MINUTES = 6 * 60;

// Baris Riwayat (mirror tab "Riwayat" kasir_open_orders mobile) — transaksi
// kasir final (lunas/selesai). Sumber data: GET /sales-orders (kind=menu),
// sama dgn hub /admin/kasir/pesanan.
type HistoryRow = {
  id: string;
  order_number: string;
  grand_total: number;
  status: string;
  payment_status: string;
  table_label?: string;
  customer_name?: string;
  channel?: string;
  balance_due?: number;
  created_at?: string | null;
};

// Badge bayar Riwayat — paritas _payBadge kasir_history mobile.
function historyPayBadge(r: HistoryRow): { label: string; cls: string } {
  const s = String(r.payment_status || "").toLowerCase();
  if (s === "settled" || s === "paid")
    return { label: "Lunas", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" };
  if (s.includes("await") || s.includes("verif"))
    return { label: "Verifikasi", cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" };
  if (s === "rejected") return { label: "Ditolak", cls: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300" };
  if (s === "partial_paid")
    return { label: "DP", cls: "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300" };
  return { label: s ? r.payment_status : "Belum bayar", cls: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300" };
}

const HISTORY_MONTHS = [
  "",
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

function formatHistoryDateTime(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()} ${HISTORY_MONTHS[d.getMonth() + 1]}, ${String(
    d.getHours(),
  ).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function POSControlSkeleton() {
  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-white font-plus-jakarta dark:bg-slate-950">
      <div className="shrink-0 space-y-4 border-b border-slate-200 px-4 py-4 dark:border-white/10">
        <div className="flex items-center gap-3">
          <Skeleton className="h-10 w-10 rounded-lg bg-slate-100 dark:bg-white/5" />
          <div className="space-y-2">
            <Skeleton className="h-4 w-32 bg-slate-100 dark:bg-white/5" />
            <Skeleton className="h-3 w-24 bg-slate-100 dark:bg-white/5" />
          </div>
        </div>
      </div>
      <div className="space-y-4 p-4">
        <Skeleton className="h-28 w-full rounded-xl dark:bg-slate-900" />
        <Skeleton className="h-28 w-full rounded-xl dark:bg-slate-900" />
        <Skeleton className="h-28 w-full rounded-xl dark:bg-slate-900" />
      </div>
    </div>
  );
}

function isBookingItem(item: POSFeedItem) {
  return item.kind === "booking";
}

function isSalesOrderItem(item: POSFeedItem) {
  return item.kind === "sales_order";
}

function needsBookingSettlement(item: POSFeedItem) {
  if (!isBookingItem(item)) return false;
  const status = String(item.status || "").toLowerCase();
  const paymentStatus = String(item.payment_status || "").toLowerCase();
  const balanceDue = Number(item.balance_due || 0);
  return (
    status === "completed" &&
    paymentStatus !== "settled" &&
    (balanceDue > 0 ||
      ["pending", "partial_paid", "unpaid", "failed", "expired", "awaiting_verification"].includes(
        paymentStatus,
      ))
  );
}

function isActiveBooking(item: POSFeedItem) {
  if (!isBookingItem(item)) return false;
  const status = String(item.status || "").toLowerCase();
  return status === "active" || status === "ongoing";
}

function isUpcomingBooking(item: POSFeedItem, now: Date) {
  if (!isBookingItem(item) || !item.scheduled_at) return false;
  const status = String(item.status || "").toLowerCase();
  if (!["pending", "confirmed"].includes(status)) return false;
  const startsIn = differenceInMinutes(new Date(item.scheduled_at), now);
  return startsIn >= 0 && startsIn <= POS_UPCOMING_WINDOW_MINUTES;
}

function getItemTotal(item: POSFeedItem) {
  return Number(item.total || 0);
}

function getStatusMeta(item: POSFeedItem, now: Date) {
  if (isSalesOrderItem(item)) {
    const status = String(item.status || "").toLowerCase();
    const paymentStatus = String(item.payment_status || "").toLowerCase();
    if (paymentStatus === "awaiting_verification") {
      return {
        label: "Menunggu verifikasi",
        className: "bg-amber-500 text-white",
        toneClass: "border-amber-300 bg-gradient-to-br from-amber-50 to-orange-50 dark:border-amber-500/25 dark:from-amber-500/10 dark:to-orange-500/10",
        lineClass: "bg-amber-500",
      };
    }
    if (status === "pending_payment") {
      return {
        label: "Menunggu bayar",
        className: "bg-orange-500 text-white",
        toneClass: "border-orange-200 bg-orange-50/50 dark:border-orange-500/20 dark:bg-orange-500/8",
        lineClass: "bg-orange-500",
      };
    }
    if (status === "paid") {
      return {
        label: "Siap ditutup",
        className: "bg-emerald-500 text-white",
        toneClass: "border-emerald-200 bg-emerald-50/40 dark:border-emerald-500/20 dark:bg-emerald-500/8",
        lineClass: "bg-emerald-500",
      };
    }
    return {
      label: "Order langsung",
      className: "bg-[var(--bookinaja-600)] text-white",
      toneClass: "border-blue-200 bg-blue-50/40 dark:border-blue-500/20 dark:bg-blue-500/8",
      lineClass: "bg-[var(--bookinaja-600)]",
    };
  }

  const paymentStatus = String(item.payment_status || "").toLowerCase();
  const remaining = item.end_time ? differenceInMinutes(new Date(item.end_time), now) : 0;
  const hasDepositOverride = Boolean(item.deposit_override_active);

  if (paymentStatus === "awaiting_verification") {
    return {
      label: "Menunggu verifikasi",
      className: "bg-amber-500 text-white",
      toneClass: "border-amber-200 bg-amber-50/50 dark:border-amber-500/20 dark:bg-amber-500/8",
      lineClass: "bg-amber-500",
    };
  }

  if (needsBookingSettlement(item)) {
    return {
      label: "Perlu pelunasan",
      className: "bg-orange-500 text-white",
      toneClass: "border-orange-200 bg-orange-50/50 dark:border-orange-500/20 dark:bg-orange-500/8",
      lineClass: "bg-orange-500",
    };
  }

  if (
    isBookingItem(item) &&
    ["pending", "confirmed"].includes(String(item.status || "").toLowerCase()) &&
    ["pending", "partial_paid", "unpaid", "failed", "expired"].includes(paymentStatus)
  ) {
    return {
      label: hasDepositOverride ? "Tanpa DP" : "Menunggu bayar",
      className: hasDepositOverride ? "bg-amber-500 text-white" : "bg-orange-500 text-white",
      toneClass: hasDepositOverride
        ? "border-amber-200 bg-amber-50/50 dark:border-amber-500/20 dark:bg-amber-500/8"
        : "border-orange-200 bg-orange-50/50 dark:border-orange-500/20 dark:bg-orange-500/8",
      lineClass: hasDepositOverride ? "bg-amber-500" : "bg-orange-500",
    };
  }

  if (isActiveBooking(item)) {
    if (remaining <= 0) {
      return {
        label: "Overtime",
        className: "bg-red-500 text-white",
        toneClass: "border-red-200 bg-red-50/50 dark:border-red-500/20 dark:bg-red-500/8",
        lineClass: "bg-red-500",
      };
    }
    if (remaining <= 15) {
      return {
        label: "Segera habis",
        className: "bg-amber-500 text-white",
        toneClass: "border-amber-200 bg-amber-50/50 dark:border-amber-500/20 dark:bg-amber-500/8",
        lineClass: "bg-amber-500",
      };
    }
    return {
      label: "Sedang berjalan",
      className: "bg-emerald-500 text-white",
      toneClass: "border-emerald-200 bg-emerald-50/40 dark:border-emerald-500/20 dark:bg-emerald-500/8",
      lineClass: "bg-emerald-500",
    };
  }

  if (isUpcomingBooking(item, now)) {
    return {
      label: "Akan datang",
      className: "bg-blue-600 text-white",
      toneClass: "border-blue-200 bg-blue-50/40 dark:border-blue-500/20 dark:bg-blue-500/8",
      lineClass: "bg-blue-600",
    };
  }

  return {
    label: item.status || "Transaksi",
    className: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
    toneClass: "border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]",
    lineClass: "bg-slate-300",
  };
}

function requiresVerification(item: POSFeedItem) {
  return (
    String(item.payment_status || "").toLowerCase() === "awaiting_verification"
  );
}

function isOpenSalesOrder(item: POSFeedItem) {
  if (!isSalesOrderItem(item)) return false;
  const status = String(item.status || "").toLowerCase();
  return status !== "completed" && status !== "closed" && status !== "cancelled";
}

function compareActionItems(a: POSFeedItem, b: POSFeedItem) {
  const aPriority = Number(a.priority || 999);
  const bPriority = Number(b.priority || 999);
  if (aPriority !== bPriority) return aPriority - bPriority;
  const aDate = a.scheduled_at || a.end_time || "";
  const bDate = b.scheduled_at || b.end_time || "";
  if (!aDate && !bDate) return 0;
  if (!aDate) return 1;
  if (!bDate) return -1;
  return new Date(aDate).getTime() - new Date(bDate).getTime();
}

// Kartu order ringkas — satu baris, mirror `_OpenOrderCard` beranda Pesanan
// mobile: avatar kanal, no/nama + pill status, meta, total + sisa, chevron.
function OrderRow({
  item,
  now,
  isSelected,
  onOpen,
}: {
  item: POSFeedItem;
  now: Date;
  isSelected: boolean;
  onOpen: () => void;
}) {
  const isSales = isSalesOrderItem(item);
  const statusMeta = getStatusMeta(item, now);
  const total = getItemTotal(item);
  const timeLabel = item.scheduled_at
    ? formatTenantTime(item.scheduled_at, "Asia/Jakarta", "HH:mm")
    : "";
  const channelLabel = item.resource_name || (isSales ? "Counter POS" : "Unit");
  const sub = [channelLabel, timeLabel].filter(Boolean).join(" · ");
  const typeLabel = isSales ? "ORDER KASIR" : "BOOKING";

  // Nominal mirror _PosActionCard mobile: "belum dibayar" dari kebenaran bayar
  // (bukan balance_due yang di mode full = 0 walau belum bayar).
  const pay = String(item.payment_status || "").toLowerCase();
  const settled = pay === "settled" || pay === "paid";
  const partial = pay === "partial_paid";
  const balance = Number(item.balance_due || 0);
  const owed = balance > 0 ? balance : settled ? 0 : total;
  const showOwed = !settled && owed > 0;
  const amount = showOwed ? owed : total;
  const amountLabel = showOwed
    ? partial
      ? "Sisa tagihan"
      : "Belum dibayar"
    : "Nilai transaksi";
  const idr = (n: number) => new Intl.NumberFormat("id-ID").format(n);
  const actionLabel = item.action_label || "Lihat";

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "group relative w-full overflow-hidden rounded-2xl border border-slate-200 text-left shadow-sm transition-colors hover:border-[var(--bookinaja-300)] dark:border-white/10",
        isSales ? "bg-[#fafaff] dark:bg-[#111018]" : "bg-white dark:bg-[#0f0f17]",
        isSelected && "border-[var(--bookinaja-400)] ring-2 ring-[color:rgba(59,130,246,0.18)]",
      )}
    >
      {/* Strip tipe di tepi kiri — penanda tercepat Booking vs Order kasir. */}
      <span
        className={cn("absolute inset-y-0 left-0 w-[5px]", isSales ? "bg-indigo-500" : "bg-[var(--bookinaja-500)]")}
      />
      <div className="py-3 pl-4 pr-3.5">
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold",
              isSales
                ? "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300"
                : "bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-[var(--bookinaja-500)]/15 dark:text-[var(--bookinaja-300)]",
            )}
          >
            {isSales ? (
              <ShoppingCart className="h-5 w-5" />
            ) : (
              (item.customer_name || "?").trim().charAt(0).toUpperCase() || "?"
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p
              className={cn(
                "text-[9.5px] font-extrabold tracking-[0.06em]",
                isSales ? "text-indigo-600 dark:text-indigo-300" : "text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]",
              )}
            >
              {typeLabel}
            </p>
            <p className="truncate text-sm font-bold text-slate-950 dark:text-white">
              {item.customer_name || (isSales ? "Walk-in" : "Customer")}
            </p>
            {sub ? (
              <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">{sub}</p>
            ) : null}
          </div>
          <Badge
            className={cn(
              "shrink-0 rounded-full border-none text-[10px] font-semibold",
              statusMeta.className,
            )}
          >
            {statusMeta.label}
          </Badge>
        </div>

        <div className="my-2.5 h-px bg-slate-100 dark:bg-white/10" />

        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-medium text-slate-400 dark:text-slate-500">{amountLabel}</div>
            <div
              className={cn(
                "text-base font-extrabold tabular-nums",
                showOwed ? "text-rose-600 dark:text-rose-300" : "text-slate-950 dark:text-white",
              )}
            >
              Rp{idr(Math.round(amount))}
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-bold text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]">
            {actionLabel}
            <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </span>
        </div>
      </div>
    </button>
  );
}

function DrawerShell({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <>
      <div
        className={cn(
          "fixed inset-0 z-40 hidden bg-slate-950/20 transition-opacity lg:block",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        onClick={onClose}
      />
      <aside
        className={cn(
          "fixed inset-y-0 right-0 z-50 hidden w-[840px] max-w-[98vw] border-l border-slate-200 bg-white shadow-2xl transition-transform lg:block xl:w-[920px] dark:border-white/15 dark:bg-[#0f0f17]",
          open ? "translate-x-0" : "translate-x-full",
        )}
      >
        {children}
      </aside>
    </>
  );
}

export default function POSPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const activeId = searchParams.get("active");
  const { user: adminUser, kasirEnabled, appMode } = useAdminSession();
  const tenantId = adminUser?.tenant_id || "";
  // Mode-aware: di pos_only tak ada booking/sesi, jadi lane & istilah booking
  // (Ledger booking, "Sedang berjalan", "Siap mulai", "unit") disembunyikan.
  const isPosOnly = appMode === "pos_only";

  const [actions, setActions] = useState<POSFeedItem[]>([]);
  const [menuItems, setMenuItems] = useState<FnBMenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAction, setSelectedAction] = useState<POSControlAction | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [isSheetLoading, setIsSheetLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isDesktop, setIsDesktop] = useState(false);
  const [now, setNow] = useState(new Date());
  const lastRealtimeToastRef = useRef<string>("");
  // Board Pesanan: "active" = action desk (lanes), "history" = transaksi final.
  // Mirror tab Terbuka/Riwayat di kasir_open_orders mobile.
  const [board, setBoard] = useState<"active" | "history">("active");
  // Lane terpilih di tab Aktif (paritas chip lane mobile). pos_only hanya punya
  // Prioritas + Transaksi; booking_pos punya 4 (Prioritas/Live/Siap/Lainnya).
  const [lane, setLane] = useState<"priority" | "active" | "upcoming" | "backlog">("priority");
  // Filter rentang waktu untuk Riwayat (transaksi final → "kapan" yg relevan).
  const [historyRange, setHistoryRange] = useState<"today" | "week" | "month" | "all">("week");
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  // Ringkasan seluruh rentang dari server (bukan cuma baris yang dimuat).
  const [historyMeta, setHistoryMeta] = useState<{ total: number; amount: number } | null>(null);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const historyReqRef = useRef(0);
  const historySentinelRef = useRef<HTMLDivElement>(null);

  const canReadPos = hasPermission(adminUser, "pos.read");
  const canOperateSession = hasPermission(adminUser, [
    "bookings.confirm",
    "sessions.start",
    "sessions.extend",
    "sessions.complete",
    "pos.order.add",
    "pos.checkout",
    "pos.cash.settle",
  ]);
  const canConfirmBookings = hasPermission(adminUser, "bookings.confirm");
  const canStartSessions = hasPermission(adminUser, "sessions.start");
  const canCompleteSessions = hasPermission(adminUser, "sessions.complete");
  const canSettleCash = hasPermission(adminUser, "pos.cash.settle");
  const canReadFnb = hasPermission(adminUser, "fnb.read");
  const canManageFnb = hasPermission(adminUser, ["fnb.create", "fnb.update", "fnb.delete"]);

  const fetchData = useCallback(async () => {
    try {
      const [actionsRes, menuRes] = await Promise.allSettled([
        canReadPos ? api.get("/pos/action-feed", { params: { window_minutes: 360, limit: 80 } }) : Promise.resolve(null),
        canReadFnb ? api.get("/fnb") : Promise.resolve(null),
      ]);

      setActions(
        actionsRes.status === "fulfilled" ? actionsRes.value?.data?.items || [] : [],
      );
      setMenuItems(menuRes.status === "fulfilled" ? menuRes.value?.data || [] : []);
    } catch {
      toast.error("Gagal sinkronisasi daftar tindakan");
    } finally {
      setLoading(false);
    }
  }, [canReadFnb, canReadPos]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const syncViewport = () => setIsDesktop(query.matches);
    syncViewport();
    query.addEventListener("change", syncViewport);
    return () => query.removeEventListener("change", syncViewport);
  }, []);

  // Riwayat per rentang + cari di server, halaman 50 (infinite scroll).
  const HISTORY_PAGE = 50;
  const loadHistory = useCallback(
    async (more = false) => {
      if (!canReadPos) return;
      const seq = more ? historyReqRef.current : ++historyReqRef.current;
      if (more) setHistoryLoadingMore(true);
      else setHistoryLoading(true);
      try {
        const res = await api.get("/sales-orders", {
          params: {
            kind: "menu",
            range: historyRange,
            search: searchQuery.trim() || undefined,
            limit: HISTORY_PAGE,
            offset: more ? historyRows.length : 0,
          },
        });
        if (seq !== historyReqRef.current) return;
        const items: HistoryRow[] = Array.isArray(res.data?.items) ? res.data.items : [];
        setHistoryRows((prev) => (more ? [...prev, ...items] : items));
        setHistoryMeta({ total: Number(res.data?.total || 0), amount: Number(res.data?.total_amount || 0) });
      } catch {
        if (seq === historyReqRef.current && !more) {
          setHistoryRows([]);
          setHistoryMeta(null);
        }
      } finally {
        if (more) setHistoryLoadingMore(false);
        else if (seq === historyReqRef.current) setHistoryLoading(false);
      }
    },
    [canReadPos, historyRange, searchQuery, historyRows.length],
  );
  const loadHistoryRef = useRef(loadHistory);
  loadHistoryRef.current = loadHistory;

  // Muat ulang saat tab Riwayat dibuka / rentang / kata kunci berubah (debounce cari).
  useEffect(() => {
    if (board !== "history") return;
    const t = window.setTimeout(() => void loadHistoryRef.current(false), searchQuery.trim() ? 300 : 0);
    return () => window.clearTimeout(t);
  }, [board, historyRange, searchQuery]);

  const historyHasMore = historyMeta != null && historyRows.length < historyMeta.total;
  useEffect(() => {
    const el = historySentinelRef.current;
    if (!el || !historyHasMore) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && !historyLoadingMore) void loadHistoryRef.current(true);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [historyHasMore, historyLoadingMore, historyRows.length]);

  const openActionDetail = useCallback(
    async (item: POSFeedItem) => {
      if (!canReadPos) return;
      setSelectedKey(`${item.kind}:${item.id}`);
      setSelectedAction(null);
      setIsSheetLoading(true);
      try {
        if (item.kind === "sales_order") {
          const res = await api.get(`/sales-orders/${item.id}`);
          setSelectedAction({ kind: "sales_order", data: res.data as POSSalesOrderDetail });
        } else {
          const res = await api.get(`/bookings/${item.id}`);
          setSelectedAction({ kind: "booking", data: res.data as POSSessionDetail });
        }
      } catch {
        toast.error("Detail gagal dimuat");
        setSelectedKey(null);
      } finally {
        setIsSheetLoading(false);
      }
    },
    [canReadPos],
  );

  useEffect(() => {
    if (activeId && actions.length > 0 && !selectedKey) {
      const exists = actions.find((item) => item.id === activeId);
      if (exists) {
        void openActionDetail(exists);
        const params = new URLSearchParams(searchParams.toString());
        params.delete("active");
        router.replace(`/admin/pos?${params.toString()}`, { scroll: false });
      }
    }
  }, [activeId, actions, openActionDetail, selectedKey, router, searchParams]);

  const refreshSelectedAction = async (kind: "booking" | "sales_order", id: string) => {
    if (kind === "sales_order") {
      const res = await api.get(`/sales-orders/${id}`);
      setSelectedAction({ kind: "sales_order", data: res.data as POSSalesOrderDetail });
      setActions((prev) =>
        prev.map((item) =>
          item.kind === kind && item.id === id
            ? {
                ...item,
                status: res.data.status,
                payment_status: res.data.payment_status,
                balance_due: res.data.balance_due,
                total: res.data.grand_total,
              }
            : item,
        ),
      );
      return;
    }

    const res = await api.get(`/bookings/${id}`);
    setSelectedAction({ kind: "booking", data: res.data as POSSessionDetail });
    setActions((prev) =>
      prev.map((item) =>
        item.kind === kind && item.id === id
          ? {
              ...item,
              status: res.data.status,
              payment_status: res.data.payment_status,
              // Sisa nyata = total − dibayar (balance_due booking memakai max(paid, DP)).
              balance_due: ["settled", "paid"].includes(String(res.data.payment_status || "").toLowerCase())
                ? 0
                : Math.max(Number(res.data.grand_total || 0) - Number(res.data.paid_amount || 0), 0),
              total: res.data.grand_total,
            }
          : item,
      ),
    );
  };

  const { connected: realtimeConnected, status: realtimeStatus } = useRealtime({
    enabled: Boolean(tenantId),
    channels: tenantId
      ? [
          tenantBookingsChannel(tenantId),
          tenantOrdersChannel(tenantId),
          tenantDashboardChannel(tenantId),
        ]
      : [],
    onEvent: (event) => {
      if (!matchesRealtimePrefix(event.type, BOOKING_EVENT_PREFIXES)) return;
      const bookingId = String(event.refs?.booking_id || "");
      const orderId = String(event.refs?.order_id || "");

      if (bookingId) {
        setActions((prev) =>
          prev.map((item) =>
            item.kind === "booking" && item.id === bookingId
              ? {
                  ...item,
                  status:
                    event.type === "session.completed"
                      ? "completed"
                      : (event.summary?.status as string) || item.status,
                  payment_status:
                    (event.summary?.payment_status as string) || item.payment_status,
                  balance_due:
                    typeof event.summary?.balance_due === "number"
                      ? Number(event.summary.balance_due)
                      : item.balance_due,
                  total:
                    typeof event.summary?.grand_total === "number"
                      ? Number(event.summary.grand_total)
                      : item.total,
                }
              : item,
          ),
        );
      }
      if (orderId) {
        setActions((prev) =>
          prev.map((item) =>
            item.kind === "sales_order" && item.id === orderId
              ? {
                  ...item,
                  status: (event.summary?.status as string) || item.status,
                  payment_status:
                    (event.summary?.payment_status as string) || item.payment_status,
                  balance_due:
                    typeof event.summary?.balance_due === "number"
                      ? Number(event.summary.balance_due)
                      : item.balance_due,
                  total:
                    typeof event.summary?.grand_total === "number"
                      ? Number(event.summary.grand_total)
                      : item.total,
                }
              : item,
          ),
        );
      }
      fetchData();
      if (selectedAction) {
        void refreshSelectedAction(selectedAction.kind, selectedAction.data.id);
      }
      if (
        selectedAction?.kind === "sales_order" &&
        orderId &&
        orderId === selectedAction.data.id
      ) {
        const eventKey = `${event.type}:${orderId}:${event.occurred_at || ""}`;
        if (lastRealtimeToastRef.current !== eventKey) {
          lastRealtimeToastRef.current = eventKey;
          if (event.type === "order.created") {
            toast.success("Order langsung berhasil dibuat");
          } else if (event.type === "payment.awaiting_verification") {
            toast.message("Pembayaran order menunggu verifikasi admin");
          } else if (
            event.type === "payment.cash.settled" ||
            event.type === "payment.gateway.paid" ||
            event.type === "payment.manual.verified"
          ) {
            toast.success("Pembayaran order sudah diterima");
          } else if (event.type === "order.completed") {
            toast.success("Order langsung sudah ditutup");
          }
        }
        return;
      }
      if (!selectedAction || selectedAction.kind !== "booking" || bookingId !== selectedAction.data.id) {
        return;
      }
      const eventKey = `${event.type}:${bookingId}:${event.occurred_at || ""}`;
      if (lastRealtimeToastRef.current === eventKey) return;
      lastRealtimeToastRef.current = eventKey;
      if (event.type === "session.completed") {
        toast.success("Sesi dipindahkan ke status selesai");
      } else if (
        event.type === "payment.cash.settled" ||
        event.type === "payment.settlement.paid"
      ) {
        toast.success("Pembayaran booking sudah diterima");
      } else if (event.type === "payment.awaiting_verification") {
        toast.message("Ada bukti bayar yang perlu direview");
      } else if (event.type === "order.fnb.added") {
        toast.message("Pesanan Menu baru masuk");
      } else if (event.type === "order.addon.added") {
        toast.message("Add-on baru masuk");
      }
    },
    onReconnect: fetchData,
  });

  const filteredActions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const sorted = [...actions].sort(compareActionItems);
    if (!query) return sorted;
    return sorted.filter((item) =>
      [item.customer_name, item.resource_name, item.customer_phone]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query)),
    );
  }, [actions, searchQuery]);

  const operationalLanes = useMemo(() => {
    const priority: POSFeedItem[] = [];
    const active: POSFeedItem[] = [];
    const upcoming: POSFeedItem[] = [];
    const backlog: POSFeedItem[] = [];

    filteredActions.forEach((item) => {
      if (
        isOpenSalesOrder(item) ||
        requiresVerification(item) ||
        needsBookingSettlement(item)
      ) {
        priority.push(item);
        return;
      }
      if (isActiveBooking(item)) {
        active.push(item);
        return;
      }
      if (isUpcomingBooking(item, now)) {
        upcoming.push(item);
        return;
      }
      backlog.push(item);
    });

    return { priority, active, upcoming, backlog };
  }, [filteredActions, now]);

  // Daftar datar (mirror beranda Pesanan mobile): urut prioritas → berjalan →
  // siap → lainnya, tanpa papan 3-kolom. Satu sumber untuk list & summary.
  const orderedActions = useMemo(
    () => [
      ...operationalLanes.priority,
      ...operationalLanes.active,
      ...operationalLanes.upcoming,
      ...operationalLanes.backlog,
    ],
    [operationalLanes],
  );
  // Chip lane (paritas mobile). Live/Siap disembunyikan di pos_only.
  const laneDefs = useMemo(
    () => [
      { key: "priority" as const, label: "Prioritas", items: operationalLanes.priority },
      ...(isPosOnly
        ? []
        : [
            { key: "active" as const, label: "Live", items: operationalLanes.active },
            { key: "upcoming" as const, label: "Siap", items: operationalLanes.upcoming },
          ]),
      {
        key: "backlog" as const,
        label: isPosOnly ? "Transaksi" : "Lainnya",
        items: operationalLanes.backlog,
      },
    ],
    [operationalLanes, isPosOnly],
  );
  const currentLane = laneDefs.find((l) => l.key === lane) ?? laneDefs[0];

  const closeDetail = () => {
    setSelectedAction(null);
    setSelectedKey(null);
  };

  if (!isDesktop && selectedKey) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-white font-plus-jakarta dark:bg-[#0f0f17]">
        {/* Booking pakai BookingDetailView yang punya tombol kembali sendiri. */}
        {selectedAction?.kind === "booking" && !isSheetLoading ? null : (
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 dark:border-white/15 dark:bg-[#0f0f17]">
          <Button
            variant="ghost"
            size="icon"
            onClick={closeDetail}
            className="h-10 w-10 rounded-lg"
          >
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-200)]">
              Tindakan pesanan
            </p>
            <h1 className="truncate text-sm font-semibold text-slate-950 dark:text-white">
              {isSheetLoading
                ? "Memuat transaksi..."
                : selectedAction?.kind === "sales_order"
                  ? selectedAction.data.order_number ||
                    selectedAction.data.resource_name ||
                    "Transaksi kasir"
                  : selectedAction?.data.resource_name ||
                    selectedAction?.data.customer_name ||
                    "Transaksi"}
            </h1>
          </div>
        </div>
        )}

        <div className="min-h-0 flex-1 overflow-hidden">
          {isSheetLoading ? (
            <POSControlSkeleton />
          ) : selectedAction?.kind === "booking" ? (
            <div className="h-full overflow-y-auto">
              <BookingDetailView
                key={selectedAction.data.id}
                bookingId={selectedAction.data.id}
                embedded
                onClose={closeDetail}
                onChanged={() => void fetchData()}
              />
            </div>
          ) : selectedAction ? (
            <POSControlHub
              action={selectedAction}
              menuItems={menuItems}
                onRefresh={refreshSelectedAction}
              canWriteBookings={canOperateSession}
              canConfirmBookings={canConfirmBookings}
              canStartSessions={canStartSessions}
              canCompleteSessions={canCompleteSessions}
              canSettleCash={canSettleCash}
              canManageFnb={canManageFnb}
            />
          ) : (
            <POSControlSkeleton />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-3 px-3 pb-20 pt-4 font-plus-jakarta sm:px-4">
      {/* Toggle Aktif | Riwayat full-width + pil meluncur (paritas mobile). */}
      <div className="flex items-center gap-2.5">
        <div className="relative flex flex-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5">
          <span
            className="absolute inset-y-1 left-1 rounded-lg bg-white shadow-sm transition-transform duration-300 ease-out dark:bg-slate-950"
            style={{
              width: "calc((100% - 0.5rem) / 2)",
              transform: `translateX(${board === "history" ? 100 : 0}%)`,
            }}
          />
          {(
            [
              { v: "active", label: "Aktif", icon: MonitorPlay },
              { v: "history", label: "Riwayat", icon: History },
            ] as const
          ).map((t) => {
            const on = board === t.v;
            return (
              <button
                key={t.v}
                type="button"
                onClick={() => setBoard(t.v)}
                className={cn(
                  "relative z-10 flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors",
                  on
                    ? "text-slate-900 dark:text-white"
                    : "text-slate-400 hover:text-slate-600 dark:hover:text-slate-200",
                )}
              >
                <t.icon className={cn("h-4 w-4", on && "text-[var(--bookinaja-600)]")} />
                {t.label}
              </button>
            );
          })}
        </div>
        <RealtimePill connected={realtimeConnected} status={realtimeStatus} />
      </div>

      {/* Baris pencarian + Order baru (paritas baris search mobile). */}
      <div className="flex items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={
              isPosOnly
                ? "Cari customer, WA, atau no. order..."
                : "Cari customer, WA, atau unit..."
            }
            className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm font-medium outline-none transition focus:border-[var(--bookinaja-500)] focus:ring-4 focus:ring-[color:rgba(59,130,246,0.14)] dark:border-white/10 dark:bg-white/5 dark:text-white"
          />
        </div>
        {kasirEnabled ? (
          <Button
            onClick={() => router.push("/admin/kasir")}
            className="h-11 shrink-0 rounded-xl bg-[var(--bookinaja-600)] px-4 text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
          >
            <Plus className="mr-1.5 h-4 w-4" />
            Order baru
          </Button>
        ) : null}
      </div>

      {board === "history" ? (
        !canReadPos ? (
          <div className="flex h-72 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-amber-200 bg-amber-50 text-center shadow-sm dark:border-amber-500/20 dark:bg-amber-950/20">
            <AlertTriangle size={38} className="text-amber-500" />
            <h3 className="text-base font-semibold text-amber-700 dark:text-amber-200">
              Akses POS belum diberikan
            </h3>
            <p className="max-w-sm text-sm text-amber-600 dark:text-amber-300">
              Halaman ini butuh izin `pos.read` agar riwayat bisa dibuka.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {historyMeta || historyRows.length > 0 ? (
              <>
                {/* Filter rentang waktu (Riwayat = transaksi final → "kapan"). */}
                <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0">
                  {(
                    [
                      { v: "today", label: "Hari ini" },
                      { v: "week", label: "7 hari" },
                      { v: "month", label: "30 hari" },
                      { v: "all", label: "Semua" },
                    ] as const
                  ).map((r) => {
                    const on = historyRange === r.v;
                    return (
                      <button
                        key={r.v}
                        type="button"
                        onClick={() => setHistoryRange(r.v)}
                        className={cn(
                          "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold transition",
                          on
                            ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-white/10 dark:text-white"
                            : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5",
                        )}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
                {/* Ringkasan: jumlah transaksi + total (ikut filter). */}
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-white/[0.03]">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
                    <ReceiptText className="h-4 w-4 text-slate-400" />
                    {historyMeta?.total ?? historyRows.length} transaksi
                  </div>
                  <div className="text-sm">
                    <span className="text-xs text-slate-400">Total </span>
                    <span className="font-extrabold tabular-nums text-slate-950 dark:text-white">
                      Rp{new Intl.NumberFormat("id-ID").format(Math.round(historyMeta?.amount ?? 0))}
                    </span>
                  </div>
                </div>
              </>
            ) : null}
            {historyLoading ? (
              <div className="flex justify-center py-16">
                <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
              </div>
            ) : historyRows.length === 0 && historyRange === "all" && !searchQuery.trim() ? (
              <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-white/5 dark:text-slate-500">
                  <ReceiptText className="h-7 w-7" />
                </span>
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Belum ada riwayat pesanan
                  </h3>
                  <p className="mx-auto max-w-sm text-sm text-slate-500 dark:text-slate-400">
                    Transaksi yang sudah final akan terkumpul di sini.
                  </p>
                </div>
                {kasirEnabled ? (
                  <Button
                    onClick={() => router.push("/admin/kasir")}
                    className="h-10 rounded-xl bg-[var(--bookinaja-600)] px-4 text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
                  >
                    <Plus className="mr-1.5 h-4 w-4" />
                    Order baru
                  </Button>
                ) : null}
              </div>
            ) : historyRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
                <ReceiptText className="h-6 w-6 text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Tidak ada transaksi
                </p>
                <p className="max-w-xs text-xs text-slate-500 dark:text-slate-400">
                  Tak ada yang cocok dengan rentang waktu atau pencarian ini.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-[#0f0f17]">
                {historyRows.map((r) => {
                  // Baris = paritas _row kasir_history mobile: ikon kanal, no. order +
                  // badge bayar, kanal · pelanggan · waktu, total + sisa.
                  const badge = historyPayBadge(r);
                  const paid = badge.label === "Lunas" && Number(r.balance_due || 0) <= 0;
                  const ch = String(r.channel || "kasir");
                  const ChIcon = ch === "dinein" ? UtensilsCrossed : ch === "takeaway" ? ShoppingBag : Store;
                  const channel =
                    ch === "dinein"
                      ? r.table_label?.trim()
                        ? `Meja ${r.table_label.trim()}`
                        : "Pesan di Meja"
                      : ch === "takeaway"
                        ? "Bawa pulang"
                        : "Kasir";
                  const meta = [channel, r.customer_name?.trim(), formatHistoryDateTime(r.created_at)]
                    .filter(Boolean)
                    .join(" · ");
                  const due = Math.round(Number(r.balance_due || 0));
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() =>
                        void openActionDetail({
                          kind: "sales_order",
                          id: r.id,
                        } as POSFeedItem)
                      }
                      className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                    >
                      <span
                        className={cn(
                          "flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px]",
                          paid
                            ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300"
                            : "bg-slate-100 text-slate-400 dark:bg-white/5",
                        )}
                      >
                        <ChIcon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {r.order_number}
                          </span>
                          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold", badge.cls)}>
                            {badge.label}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-xs text-slate-400">{meta}</div>
                        <div className="mt-1 flex items-baseline gap-2">
                          <span className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                            Rp{new Intl.NumberFormat("id-ID").format(Math.round(Number(r.grand_total || 0)))}
                          </span>
                          {due > 0 ? (
                            <span className="text-xs font-bold text-red-600 dark:text-red-400">
                              Sisa Rp{new Intl.NumberFormat("id-ID").format(due)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                    </button>
                  );
                })}
                {historyHasMore ? (
                  <div ref={historySentinelRef} className="flex justify-center py-3">
                    <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                  </div>
                ) : null}
              </div>
            )}
          </div>
        )
      ) : (
      <>
      {!canReadPos ? (
        <div className="flex h-72 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-amber-200 bg-amber-50 text-center shadow-sm dark:border-amber-500/20 dark:bg-amber-950/20">
          <AlertTriangle size={38} className="text-amber-500" />
          <h3 className="text-base font-semibold text-amber-700 dark:text-amber-200">
            Akses POS belum diberikan
          </h3>
          <p className="max-w-sm text-sm text-amber-600 dark:text-amber-300">
            Halaman ini butuh izin `pos.read` agar daftar tindakan bisa dibuka.
          </p>
        </div>
      ) : loading ? (
        <div className="space-y-2.5">
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-2xl" />
          ))}
        </div>
      ) : orderedActions.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-[var(--bookinaja-500)]/15 dark:text-[var(--bookinaja-300)]">
            <CheckCircle2 className="h-7 w-7" />
          </span>
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Semua pesanan beres
            </h3>
            <p className="mx-auto max-w-sm text-sm text-slate-500 dark:text-slate-400">
              {isPosOnly
                ? "Belum ada transaksi yang perlu ditindak. Mulai order baru atau cek riwayat transaksi."
                : "Belum ada booking atau transaksi yang perlu ditindak sekarang. Mulai order baru atau cek riwayat."}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {kasirEnabled ? (
              <Button
                onClick={() => router.push("/admin/kasir")}
                className="h-10 rounded-xl bg-[var(--bookinaja-600)] px-4 text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Order baru
              </Button>
            ) : null}
            <Button
              variant="outline"
              onClick={() => setBoard("history")}
              className="h-10 rounded-xl px-4 text-sm font-semibold"
            >
              <History className="mr-1.5 h-4 w-4" />
              Lihat riwayat
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Chip lane (paritas mobile: Prioritas/Live/Siap/Lainnya). */}
          <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0">
            {laneDefs.map((l) => {
              const on = currentLane.key === l.key;
              return (
                <button
                  key={l.key}
                  type="button"
                  onClick={() => setLane(l.key)}
                  className={cn(
                    "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold transition",
                    on
                      ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-white/10 dark:text-white"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5",
                  )}
                >
                  {l.label}
                  {l.items.length > 0 ? (
                    <span className={cn("ml-1.5", on ? "text-[var(--bookinaja-600)] dark:text-white" : "text-slate-400")}>
                      {l.items.length}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {currentLane.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
              <ClipboardList className="h-6 w-6 text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Tidak ada di &ldquo;{currentLane.label}&rdquo;
              </p>
              <p className="max-w-xs text-xs text-slate-500 dark:text-slate-400">
                Coba lane lain untuk melihat pesanan yang perlu ditindak.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {currentLane.items.map((item) => (
                <OrderRow
                  key={`${item.kind}:${item.id}`}
                  item={item}
                  now={now}
                  isSelected={selectedKey === `${item.kind}:${item.id}`}
                  onOpen={() => void openActionDetail(item)}
                />
              ))}
            </div>
          )}
        </>
      )}
      </>
      )}

      <DrawerShell open={Boolean(selectedKey)} onClose={closeDetail}>
        {isSheetLoading ? (
          <POSControlSkeleton />
        ) : selectedAction?.kind === "booking" ? (
          // Booking: tampilan SAMA dengan halaman detail booking.
          <div className="h-full overflow-y-auto">
            <BookingDetailView
              key={selectedAction.data.id}
              bookingId={selectedAction.data.id}
              embedded
              onClose={closeDetail}
              onChanged={() => void fetchData()}
            />
          </div>
        ) : selectedAction ? (
          <POSControlHub
            action={selectedAction}
            menuItems={menuItems}
            onRefresh={refreshSelectedAction}
            canWriteBookings={canOperateSession}
            canConfirmBookings={canConfirmBookings}
            canStartSessions={canStartSessions}
            canCompleteSessions={canCompleteSessions}
            canSettleCash={canSettleCash}
            canManageFnb={canManageFnb}
            onClose={closeDetail}
          />
        ) : (
          <div className="flex h-full items-center justify-center p-6">
            <div className="text-sm text-slate-500">Pilih transaksi untuk melihat tindakan.</div>
          </div>
        )}
      </DrawerShell>

    </div>
  );
}

function getTimeZoneParts(date: Date, timezone = "Asia/Jakarta") {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value || "0");

  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: pick("hour"),
    minute: pick("minute"),
    second: pick("second"),
  };
}

function toTenantWallClock(dateValue: string, timezone = "Asia/Jakarta") {
  const parts = getTimeZoneParts(new Date(dateValue), timezone);
  return new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    0,
  );
}

function formatTenantTime(
  dateValue: string,
  timezone = "Asia/Jakarta",
  pattern = "HH:mm",
) {
  return format(toTenantWallClock(dateValue, timezone), pattern);
}

"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Clock,
  MonitorPlay,
  ChevronRight,
  User as UserIcon,
  Search,
  RefreshCw,
  Timer,
  AlertTriangle,
  ChevronLeft,
  ShoppingCart,
  Plus,
  History,
  ReceiptText,
  Loader2,
} from "lucide-react";
import api from "@/lib/api";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { hasPermission, isOwner } from "@/lib/admin-access";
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
  created_at?: string | null;
};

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

function getActionHint(item: POSFeedItem, now: Date) {
  if (isSalesOrderItem(item)) return item.action_label || "Buka transaksi";
  const paymentStatus = String(item.payment_status || "").toLowerCase();
  const hasDepositOverride = Boolean(item.deposit_override_active);
  if (paymentStatus === "awaiting_verification") return "Review bukti bayar";
  if (
    ["pending", "confirmed"].includes(String(item.status || "").toLowerCase()) &&
    ["pending", "partial_paid", "unpaid", "failed", "expired"].includes(paymentStatus)
  ) {
    return hasDepositOverride ? "Bayar penuh di akhir" : "Tuntaskan pembayaran";
  }
  if (needsBookingSettlement(item)) return "Tutup tagihan booking";
  if (isActiveBooking(item)) return "Buka kontrol sesi";
  if (isUpcomingBooking(item, now)) return "Review booking sebelum mulai";
  return item.action_label || "Lihat detail";
}

function getRelativeWindow(item: POSFeedItem, now: Date) {
  if (isSalesOrderItem(item)) {
    const status = String(item.status || "").toLowerCase();
    const paymentStatus = String(item.payment_status || "").toLowerCase();
    if (paymentStatus === "awaiting_verification") return "Review admin";
    if (status === "pending_payment") return "Tunggu pembayaran";
    if (status === "paid") return "Siap ditutup";
    return "Order langsung";
  }

  if (isActiveBooking(item) && item.end_time) {
    const remaining = differenceInMinutes(new Date(item.end_time), now);
    if (remaining <= 0) return "Waktu habis";
    if (remaining < 60) return `${remaining} menit lagi`;
    return `${Math.floor(remaining / 60)}j ${remaining % 60}m lagi`;
  }

  if (item.scheduled_at) {
    if (Boolean(item.deposit_override_active)) return "Tanpa DP";
    const untilStart = differenceInMinutes(new Date(item.scheduled_at), now);
    if (untilStart <= 0) return "Siap ditangani";
    if (untilStart < 60) return `${untilStart} menit lagi`;
    return `${Math.floor(untilStart / 60)}j ${untilStart % 60}m lagi`;
  }

  return "Perlu aksi";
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

function EmptyLane({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-8 text-center dark:border-white/10 dark:bg-[#0f0f17]">
      <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
        {title}
      </div>
      <div className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        {description}
      </div>
    </div>
  );
}

function ActionLane({
  title,
  description,
  badge,
  items,
  now,
  selectedKey,
  onOpen,
  emptyTitle,
  emptyDescription,
  variant = "stack",
  accent = "slate",
}: {
  title: string;
  description: string;
  badge: string;
  items: POSFeedItem[];
  now: Date;
  selectedKey: string | null;
  onOpen: (item: POSFeedItem) => void;
  emptyTitle: string;
  emptyDescription: string;
  variant?: "stack" | "column";
  accent?: "amber" | "emerald" | "blue" | "slate";
}) {
  const dot =
    accent === "amber"
      ? "bg-amber-500"
      : accent === "emerald"
        ? "bg-emerald-500"
        : accent === "blue"
          ? "bg-[var(--bookinaja-500)]"
          : "bg-slate-400";

  if (variant === "column") {
    return (
      <section className="flex min-h-[120px] flex-col rounded-2xl border border-slate-200 bg-slate-50/60 dark:border-white/10 dark:bg-white/[0.02]">
        <div className="flex items-center gap-2 border-b border-slate-200/70 px-3.5 py-3 dark:border-white/10">
          <span className={cn("h-2 w-2 shrink-0 rounded-full", dot)} />
          <h2 className="text-sm font-semibold text-slate-950 dark:text-white">{title}</h2>
          <span className="ml-auto rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
            {items.length}
          </span>
        </div>
        <div className="flex flex-1 flex-col gap-2.5 p-3">
          {items.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-200 px-3 py-8 text-center text-xs text-slate-400 dark:border-white/10">
              {emptyTitle || "Kosong"}
            </div>
          ) : (
            items.map((item) => (
              <ActionCard
                key={`${item.kind}:${item.id}`}
                item={item}
                now={now}
                isSelected={selectedKey === `${item.kind}:${item.id}`}
                onOpen={() => onOpen(item)}
              />
            ))
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-950 dark:text-white">
            {title}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {description}
          </p>
        </div>
        <Badge className="rounded-full bg-slate-100 text-xs font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">
          {badge}
        </Badge>
      </div>
      {items.length === 0 ? (
        <EmptyLane title={emptyTitle} description={emptyDescription} />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {items.map((item) => (
            <ActionCard
              key={`${item.kind}:${item.id}`}
              item={item}
              now={now}
              isSelected={selectedKey === `${item.kind}:${item.id}`}
              onOpen={() => onOpen(item)}
            />
          ))}
        </div>
      )}
    </section>
  );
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

function ActionCard({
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
  const statusMeta = getStatusMeta(item, now);
  const isSales = isSalesOrderItem(item);
  const startLabel = item.scheduled_at
    ? formatTenantTime(item.scheduled_at, "Asia/Jakarta", "HH:mm")
    : "Langsung";
  const endLabel = item.end_time
    ? formatTenantTime(item.end_time, "Asia/Jakarta", "HH:mm")
    : "Kasir";
  const amountLabel = isSales
    ? Number(item.balance_due || 0) > 0
      ? Number(item.balance_due || 0)
      : getItemTotal(item)
    : needsBookingSettlement(item)
    ? Number(item.balance_due || 0)
    : getItemTotal(item);

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "group w-full overflow-hidden rounded-xl border bg-white text-left shadow-sm transition-colors hover:border-[var(--bookinaja-300)] hover:bg-slate-50 dark:bg-[#0f0f17] dark:hover:bg-white/[0.03]",
        statusMeta.toneClass,
        isSelected && "border-[var(--bookinaja-400)] ring-2 ring-[color:rgba(59,130,246,0.18)]",
      )}
    >
      <div className={cn("h-1 w-full", statusMeta.lineClass)} />
      <div className="space-y-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/80 text-slate-700 shadow-sm dark:bg-white/10 dark:text-white">
                {isSales ? <ShoppingCart className="h-4 w-4" /> : <UserIcon className="h-4 w-4" />}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                    {item.customer_name || (isSales ? "Walk-in order" : "Customer")}
                  </p>
                  <Badge
                    className={cn(
                      "shrink-0 rounded-full border-none text-[10px] font-semibold",
                      isSales
                        ? "bg-slate-950 text-white dark:bg-white dark:text-slate-950"
                        : "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-200",
                    )}
                  >
                    {isSales ? "Direct sale" : "Booking timed"}
                  </Badge>
                </div>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {item.resource_name || (isSales ? "Counter POS" : "Unit")}
                </p>
              </div>
            </div>
          </div>
          <Badge className={cn("rounded-full border-none text-[10px] font-semibold", statusMeta.className)}>
            {statusMeta.label}
          </Badge>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-white/80 px-3 py-2 dark:bg-white/5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {isSales ? "Mode" : "Waktu"}
            </p>
            <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Clock className="h-3.5 w-3.5 text-[var(--bookinaja-600)]" />
              {isSales ? "Direct sale" : `${startLabel} - ${endLabel}`}
            </p>
          </div>
          <div className="rounded-lg bg-white/80 px-3 py-2 dark:bg-white/5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Kondisi
            </p>
            <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Timer className="h-3.5 w-3.5 text-[var(--bookinaja-600)]" />
              {getRelativeWindow(item, now)}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200/70 pt-3 dark:border-white/10">
          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {Number(item.balance_due || 0) > 0 ? "Sisa tagihan" : "Nilai transaksi"}
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
              Rp{new Intl.NumberFormat("id-ID").format(amountLabel)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Aksi</p>
            <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-200)]">
              {getActionHint(item, now)}
              <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </div>
          </div>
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
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const historyLoadedRef = useRef(false);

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
  const canUseReceiptActions = hasPermission(adminUser, ["receipts.send", "receipts.print"]);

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

  const loadHistory = useCallback(async () => {
    if (!canReadPos) return;
    setHistoryLoading(true);
    try {
      const res = await api.get("/sales-orders", {
        params: { limit: 50, kind: "menu" },
      });
      setHistoryRows(Array.isArray(res.data?.items) ? res.data.items : []);
      historyLoadedRef.current = true;
    } catch {
      setHistoryRows([]);
    } finally {
      setHistoryLoading(false);
    }
  }, [canReadPos]);

  // Muat Riwayat lazy sekali saat tab pertama dibuka (paritas mobile).
  useEffect(() => {
    if (board === "history" && !historyLoadedRef.current) {
      void loadHistory();
    }
  }, [board, loadHistory]);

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
              balance_due: res.data.balance_due,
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


  const closeDetail = () => {
    setSelectedAction(null);
    setSelectedKey(null);
  };

  if (!isDesktop && selectedKey) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-white font-plus-jakarta dark:bg-[#0f0f17]">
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
              POS Action
            </p>
            <h1 className="truncate text-sm font-semibold text-slate-950 dark:text-white">
              {selectedAction?.data.resource_name ||
                selectedAction?.data.customer_name ||
                "Memuat transaksi..."}
            </h1>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden">
          {isSheetLoading ? (
            <POSControlSkeleton />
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
              canUseReceiptActions={canUseReceiptActions && isOwner(adminUser)}
            />
          ) : (
            <POSControlSkeleton />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-360 space-y-3 px-3 pb-20 pt-3 font-plus-jakarta">
      <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="rounded-full border-none bg-[var(--bookinaja-600)] text-white">
            Pesanan
          </Badge>
          <RealtimePill connected={realtimeConnected} status={realtimeStatus} />
            {!isPosOnly ? (
              <Button
                variant="ghost"
                onClick={() => router.push("/admin/bookings")}
                className="h-8 rounded-lg px-3 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/5 dark:hover:text-white"
              >
                Ledger booking
              </Button>
            ) : null}
        </div>

        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-end">
          <div className="relative min-w-0 lg:w-[320px] xl:w-[360px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={
                isPosOnly
                  ? "Cari customer, WA, atau no. order..."
                  : "Cari customer, WA, atau unit..."
              }
              className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-10 pr-4 text-sm font-medium outline-none transition focus:border-[var(--bookinaja-500)] focus:ring-4 focus:ring-[color:rgba(59,130,246,0.14)] dark:border-white/10 dark:bg-white/5 dark:text-white"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              onClick={fetchData}
              disabled={loading}
              className="h-10 rounded-lg px-3 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/5 dark:hover:text-white"
            >
              <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} />
              Refresh
            </Button>
            {/* IA F4: "Order baru" = alur buat order (Kasir), mirror tombol
                tengah bottom-nav mobile. Board ini = daftar Pesanan. */}
            {kasirEnabled ? (
              <Button
                onClick={() => router.push("/admin/kasir")}
                className="h-10 rounded-lg bg-[var(--bookinaja-600)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--bookinaja-700)]"
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Order baru
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      </div>

      {/* Segmented Aktif / Riwayat — mirror tab Terbuka/Riwayat mobile. */}
      <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-white/10 dark:bg-white/[0.03]">
        {(
          [
            { v: "active", label: "Aktif", icon: MonitorPlay },
            { v: "history", label: "Riwayat", icon: History },
          ] as const
        ).map((t) => (
          <button
            key={t.v}
            type="button"
            onClick={() => setBoard(t.v)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold transition",
              board === t.v
                ? "bg-[var(--bookinaja-600)] text-white"
                : "text-slate-500 hover:text-slate-800 dark:hover:text-white",
            )}
          >
            <t.icon className="h-3.5 w-3.5" />
            {t.label}
          </button>
        ))}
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
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Transaksi kasir yang sudah final.
              </p>
              <Button
                variant="ghost"
                onClick={() => void loadHistory()}
                disabled={historyLoading}
                className="h-9 rounded-lg px-3 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/5 dark:hover:text-white"
              >
                <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", historyLoading && "animate-spin")} />
                Refresh
              </Button>
            </div>
            {historyLoading ? (
              <div className="flex justify-center py-16">
                <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
              </div>
            ) : historyRows.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center text-sm text-slate-400 dark:border-white/10">
                <ReceiptText className="mx-auto mb-2 h-6 w-6 text-slate-300 dark:text-slate-600" />
                Belum ada riwayat pesanan.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-[#0f0f17]">
                {historyRows.map((r) => {
                  const unpaid = r.status === "open" || r.payment_status === "unpaid";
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
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {r.order_number}
                          {r.customer_name ? ` · ${r.customer_name}` : ""}
                          {r.table_label ? ` · Meja ${r.table_label}` : ""}
                        </div>
                        <div className="text-xs text-slate-400">
                          {formatHistoryDateTime(r.created_at)}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                          Rp{new Intl.NumberFormat("id-ID").format(Math.round(Number(r.grand_total || 0)))}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-bold",
                            unpaid
                              ? "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
                              : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
                          )}
                        >
                          {unpaid ? "Belum dibayar" : "Lunas"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )
      ) : (
      <>
      <div className={cn("grid gap-2.5", isPosOnly ? "md:grid-cols-1" : "md:grid-cols-3 xl:grid-cols-3")}>
        <Card className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-[#0f0f17] md:p-3.5">
          <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">Perlu tindakan</div>
          <div className="mt-1.5 text-lg font-semibold text-orange-600 md:text-xl">
            {operationalLanes.priority.length}
          </div>
        </Card>
        {!isPosOnly ? (
          <>
            <Card className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-[#0f0f17] md:p-3.5">
              <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">Sedang berjalan</div>
              <div className="mt-1.5 text-lg font-semibold text-emerald-600 md:text-xl">
                {operationalLanes.active.length}
              </div>
            </Card>
            <Card className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-[#0f0f17] md:p-3.5">
              <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">Siap mulai</div>
              <div className="mt-1.5 text-lg font-semibold text-[var(--bookinaja-600)] md:text-xl">
                {operationalLanes.upcoming.length}
              </div>
            </Card>
          </>
        ) : null}
      </div>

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
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {[...Array(9)].map((_, i) => (
            <Card
              key={i}
              className="h-52 overflow-hidden rounded-xl border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-slate-950"
            >
              <Skeleton className="h-1 w-full" />
              <div className="space-y-4 p-4">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-16 w-full rounded-lg" />
                <Skeleton className="h-14 w-full rounded-lg" />
                <Skeleton className="h-8 w-24 rounded-lg" />
              </div>
            </Card>
          ))}
        </div>
      ) : filteredActions.length === 0 ? (
        <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-200 bg-white text-center shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
          <MonitorPlay size={34} className="text-slate-300" />
          <h3 className="text-base font-semibold text-slate-700 dark:text-slate-200">
            Tidak ada transaksi untuk action desk
          </h3>
          <p className="text-sm text-slate-500">
            {isPosOnly
              ? "Transaksi POS yang masih perlu ditindak akan muncul di sini."
              : "Yang tampil di sini hanya booking atau transaksi POS yang masih perlu ditindak."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className={cn("grid gap-3", isPosOnly ? "lg:grid-cols-1" : "lg:grid-cols-3")}>
            <ActionLane
              variant="column"
              accent="amber"
              title="Perlu tindakan"
              description=""
              badge={`${operationalLanes.priority.length}`}
              items={operationalLanes.priority}
              now={now}
              selectedKey={selectedKey}
              onOpen={(item) => void openActionDetail(item)}
              emptyTitle="Tidak ada prioritas"
              emptyDescription=""
            />
            {!isPosOnly ? (
              <>
                <ActionLane
                  variant="column"
                  accent="emerald"
                  title="Sedang berjalan"
                  description=""
                  badge={`${operationalLanes.active.length}`}
                  items={operationalLanes.active}
                  now={now}
                  selectedKey={selectedKey}
                  onOpen={(item) => void openActionDetail(item)}
                  emptyTitle="Belum ada sesi aktif"
                  emptyDescription=""
                />
                <ActionLane
                  variant="column"
                  accent="blue"
                  title="Siap mulai"
                  description=""
                  badge={`${operationalLanes.upcoming.length}`}
                  items={operationalLanes.upcoming}
                  now={now}
                  selectedKey={selectedKey}
                  onOpen={(item) => void openActionDetail(item)}
                  emptyTitle="Tidak ada booking dekat"
                  emptyDescription=""
                />
              </>
            ) : null}
          </div>
          {operationalLanes.backlog.length > 0 ? (
            <ActionLane
              title="Lainnya"
              description="Transaksi yang masih perlu dipantau tapi bukan lane utama operasional."
              badge={`${operationalLanes.backlog.length} item`}
              items={operationalLanes.backlog}
              now={now}
              selectedKey={selectedKey}
              onOpen={(item) => void openActionDetail(item)}
              emptyTitle=""
              emptyDescription=""
            />
          ) : null}
        </div>
      )}
      </>
      )}

      <DrawerShell open={Boolean(selectedKey)} onClose={closeDetail}>
        {isSheetLoading ? (
          <POSControlSkeleton />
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
            canUseReceiptActions={canUseReceiptActions && isOwner(adminUser)}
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

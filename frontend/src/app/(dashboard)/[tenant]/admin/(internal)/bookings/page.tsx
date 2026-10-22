"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import api from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Plus,
  Calendar as CalendarIcon,
  Search,
  LayoutGrid,
  List,
  Layers,
} from "lucide-react";
import { addDays, endOfDay, format, startOfDay } from "date-fns";
import { id } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { cn } from "@/lib/utils";
import { hasPermission } from "@/lib/admin-access";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { RealtimePill } from "@/components/dashboard/realtime-pill";
import {
  AdminSurfaceEmpty,
  AdminSurfaceError,
} from "@/components/dashboard/admin-surface-state";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import {
  tenantBookingsChannel,
  tenantDashboardChannel,
} from "@/lib/realtime/channels";
import {
  BOOKING_EVENT_PREFIXES,
  type RealtimeEvent,
  matchesRealtimePrefix,
} from "@/lib/realtime/event-types";

type BookingRow = {
  id: string;
  customer_name: string;
  customer_phone: string;
  resource_name: string;
  start_time: string;
  end_time: string;
  status: string;
  payment_status?: string;
  deposit_override_active?: boolean;
  deposit_amount?: number;
  balance_due?: number;
  total_resource: number;
  total_fnb: number;
};

type RangePreset = "today" | "7days" | "custom";

// Avatar inisial customer — paritas kartu booking mobile (accentSoft + accent).
function AvatarInitial({ name, className }: { name?: string; className?: string }) {
  const initial = (name || "").trim().charAt(0).toUpperCase() || "?";
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] font-bold text-[var(--bookinaja-600)] dark:bg-[var(--bookinaja-500)]/15 dark:text-[var(--bookinaja-300)]",
        className,
      )}
    >
      {initial}
    </div>
  );
}

// Label tanggal ringkas (Hari ini / Besok / Kemarin / "Sen, 25 Agu") — paritas
// bookingDateLabel mobile.
function bookingDateShort(d: Date) {
  const today = startOfDay(new Date());
  const target = startOfDay(d);
  const diff = Math.round((target.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return "Hari ini";
  if (diff === 1) return "Besok";
  if (diff === -1) return "Kemarin";
  return format(d, "EEE, dd MMM", { locale: id });
}

const isOperationallyActive = (booking: BookingRow) => {
  const status = String(booking.status || "").toLowerCase();
  const paymentStatus = String(booking.payment_status || "").toLowerCase();
  const balanceDue = Number(booking.balance_due || 0);
  return (
    status === "active" ||
    status === "ongoing" ||
    (status === "completed" &&
      (balanceDue > 0 || ["pending", "partial_paid", "unpaid", "failed", "expired"].includes(paymentStatus)))
  );
};

const getBookingStatusMeta = (booking: BookingRow) => {
  const paymentStatus = String(booking.payment_status || "").toLowerCase();
  if (isOperationallyActive(booking) && booking.status === "completed") {
    return { label: "Perlu Pelunasan", className: "bg-[var(--bookinaja-600)] text-white" };
  }
  if (paymentStatus === "awaiting_verification") {
    return { label: "Menunggu Verifikasi", className: "bg-[var(--bookinaja-600)] text-white" };
  }
  if (booking.status === "active" || booking.status === "ongoing") {
    return { label: "Aktif", className: "bg-emerald-500 text-white" };
  }
  if (booking.status === "confirmed") {
    return { label: "Confirmed", className: "bg-blue-600 text-white" };
  }
  return {
    label: booking.status || "pending",
    className: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
  };
};

function patchBookingFromEvent(prev: BookingRow[], event: RealtimeEvent) {
  const bookingID = String(event.refs?.booking_id || event.entity_id || "");
  if (!bookingID) return prev;

  let found = false;
  const next = prev.map((booking) => {
    if (booking.id !== bookingID) return booking;
    found = true;
    return {
      ...booking,
      status: String(event.summary?.status ?? booking.status),
      payment_status: String(
        event.summary?.payment_status ?? booking.payment_status ?? "",
      ),
      deposit_override_active:
        typeof event.summary?.deposit_override_active === "boolean"
          ? Boolean(event.summary.deposit_override_active)
          : booking.deposit_override_active,
      resource_name: String(
        event.summary?.resource_name ?? booking.resource_name ?? "",
      ),
      customer_name: String(
        event.summary?.customer_name ?? booking.customer_name ?? "",
      ),
      start_time: String(event.summary?.start_time ?? booking.start_time),
      end_time: String(event.summary?.end_time ?? booking.end_time),
      balance_due:
        typeof event.summary?.balance_due === "number"
          ? Number(event.summary.balance_due)
          : booking.balance_due,
    };
  });

  if (found) return next;
  return prev;
}

// Sumber tunggal opsi filter (dipakai layout mobile & desktop biar tak drift).
// Label status selaras vokabulari mobile/POS (pos-format getBookingStatusLabel).
const RANGE_PRESETS = [
  { value: "today", label: "Hari ini" },
  { value: "7days", label: "7 hari" },
  { value: "custom", label: "Custom" },
] as const;

export default function BookingsPage() {
  const router = useRouter();
  const { user: adminUser } = useAdminSession();
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  // Filter status & pembayaran dihapus dari UI redesign (daftar satu-kolom ala
  // mobile) — dipertahankan sebagai konstanta "all" agar logika filter tetap.
  const filterStatus = "all";
  const filterPaymentStatus = "all";
  const [filterResource, setFilterResource] = useState("all");
  const [rangePreset, setRangePreset] = useState<RangePreset>("today");
  const [customRange, setCustomRange] = useState<DateRange | undefined>();

  const fetchBookings = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const res = await api.get("/bookings");
      setBookings(res.data || []);
    } catch {
      setLoadError(true);
      toast.error("Gagal mengambil data reservasi");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchBookings();
  }, [fetchBookings]);

  const { connected: realtimeConnected, status: realtimeStatus } = useRealtime({
    enabled: Boolean(adminUser?.tenant_id),
    channels: adminUser?.tenant_id
      ? [
          tenantBookingsChannel(adminUser.tenant_id),
          tenantDashboardChannel(adminUser.tenant_id),
        ]
      : [],
    onEvent: (event) => {
      if (matchesRealtimePrefix(event.type, BOOKING_EVENT_PREFIXES)) {
        setBookings((current) => patchBookingFromEvent(current, event));
        if (event.type === "booking.created") {
          fetchBookings();
        }
      }
    },
    onReconnect: fetchBookings,
  });

  const canCreateBookings = hasPermission(adminUser, "bookings.create");

  const formatIDR = (val: number) => new Intl.NumberFormat("id-ID").format(val);

  const getPaymentMeta = (booking: BookingRow) => {
    const status = (booking?.payment_status || "").toLowerCase();
    const depositAmount = Number(booking?.deposit_amount || 0);
    const balanceDue = Number(booking?.balance_due || 0);
    const hasDepositOverride = Boolean(booking?.deposit_override_active);

    if (status === "awaiting_verification") {
      return {
        label: "Menunggu Verifikasi Admin",
        className: "bg-[var(--bookinaja-600)] text-white",
      };
    }
    if (status === "settled" || (status === "paid" && balanceDue === 0)) {
      return { label: "Lunas", className: "bg-emerald-500 text-white" };
    }
    if (status === "partial_paid" || (status === "paid" && depositAmount > 0)) {
      return { label: "DP Masuk", className: "bg-blue-600 text-white" };
    }
    if (status === "pending") {
      return {
        label: hasDepositOverride ? "Tanpa DP" : depositAmount > 0 ? "Menunggu DP" : "Bayar Nanti",
        className: "bg-[var(--bookinaja-600)] text-white",
      };
    }
    if (status === "expired") {
      return { label: "DP Kadaluarsa", className: "bg-red-500 text-white" };
    }
    if (status === "failed" || status === "denied" || status === "cancelled") {
      return {
        label: status === "cancelled" ? "Pembayaran Dibatalkan" : "Gagal Bayar",
        className: "bg-red-500 text-white",
      };
    }
    return { label: "Belum Dibayar", className: "bg-slate-500 text-white" };
  };

  const getNormalizedPaymentStatus = (booking: BookingRow) => {
    const status = (booking?.payment_status || "").toLowerCase();
    const depositAmount = Number(booking?.deposit_amount || 0);
    const balanceDue = Number(booking?.balance_due || 0);

    if (status === "awaiting_verification") return "awaiting_verification";
    if (status === "settled" || (status === "paid" && balanceDue === 0)) {
      return "settled";
    }
    if (status === "partial_paid" || (status === "paid" && depositAmount > 0)) {
      return "partial_paid";
    }
    if (status === "pending") return "pending";
    if (status === "expired") return "expired";
    if (status === "failed" || status === "denied" || status === "cancelled") return "failed";
    return "unpaid";
  };

  const effectiveDateRange = useMemo(() => {
    const now = new Date();
    if (rangePreset === "today") {
      return {
        from: startOfDay(now),
        to: endOfDay(now),
      };
    }
    if (rangePreset === "7days") {
      return {
        from: startOfDay(now),
        to: endOfDay(addDays(now, 6)),
      };
    }
    if (customRange?.from) {
      return {
        from: startOfDay(customRange.from),
        to: endOfDay(customRange.to ?? customRange.from),
      };
    }
    return undefined;
  }, [customRange, rangePreset]);

  const uniqueResources = useMemo(() => {
    const resources = Array.from(new Set(bookings.map((b) => b.resource_name)));
    return resources.sort();
  }, [bookings]);

  const timeRangeLabel = useMemo(() => {
    if (rangePreset === "today") return "Hari ini";
    if (rangePreset === "7days") return "7 hari";
    if (customRange?.from && customRange?.to) {
      return `${format(customRange.from, "dd MMM")} - ${format(customRange.to, "dd MMM yyyy")}`;
    }
    if (customRange?.from) {
      return format(customRange.from, "dd MMM yyyy");
    }
    return "Custom";
  }, [customRange, rangePreset]);

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      const bDate = new Date(b.start_time);
      const matchSearch =
        b.customer_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        b.customer_phone.includes(searchQuery);

      const matchStatus =
        filterStatus === "all" ||
        (filterStatus === "active" ? isOperationallyActive(b) : b.status === filterStatus);
      const matchPaymentStatus =
        filterPaymentStatus === "all" ||
        getNormalizedPaymentStatus(b) === filterPaymentStatus;
      const matchResource =
        filterResource === "all" || b.resource_name === filterResource;
      const matchDate =
        !effectiveDateRange ||
        (bDate >= effectiveDateRange.from && bDate <= effectiveDateRange.to);

      return (
        matchSearch &&
        matchStatus &&
        matchPaymentStatus &&
        matchDate &&
        matchResource
      );
    });
  }, [
    bookings,
    searchQuery,
    filterStatus,
    filterPaymentStatus,
    filterResource,
    effectiveDateRange,
  ]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3 px-3 pb-24 pt-4 font-plus-jakarta md:px-4">
      {/* Toggle List | Kalender + Baru (paritas mobile) */}
      <div className="flex items-center gap-2.5">
        <div className="flex flex-1 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5">
          <span className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white">
            <List className="h-4 w-4 text-[var(--bookinaja-600)]" /> List
          </span>
          <Link
            href="/admin/bookings/calendar"
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-400 transition hover:text-slate-600 dark:hover:text-slate-200"
          >
            <CalendarIcon className="h-4 w-4" /> Kalender
          </Link>
        </div>
        <Button
          onClick={() => canCreateBookings && router.push("/admin/bookings/new")}
          disabled={!canCreateBookings}
          className="h-10 rounded-xl bg-[var(--bookinaja-600)] px-4 text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
        >
          <Plus className="mr-1.5 h-4 w-4" /> Baru
        </Button>
      </div>

      {/* Pencarian */}
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input
          placeholder="Cari customer / WA"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="h-10 rounded-xl pl-10"
        />
      </div>

      {/* Sumbu waktu (chip) + realtime */}
      <div className="flex flex-wrap items-center gap-2">
        {RANGE_PRESETS.map((preset) => (
          <button
            key={preset.value}
            type="button"
            onClick={() => setRangePreset(preset.value)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
              rangePreset === preset.value
                ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)] text-white"
                : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5",
            )}
          >
            {preset.label}
          </button>
        ))}
        <RealtimePill connected={realtimeConnected} status={realtimeStatus} />
      </div>
      {rangePreset === "custom" ? (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              className="h-9 w-full justify-start rounded-lg border-slate-200 bg-slate-50 px-3 text-xs font-medium dark:border-slate-800 dark:bg-slate-900/30"
            >
              <CalendarIcon className="mr-2 h-4 w-4 text-[var(--bookinaja-600)]" />
              {timeRangeLabel}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            className="w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-800 dark:bg-slate-950"
            align="start"
          >
            <Calendar
              mode="range"
              selected={customRange}
              onSelect={setCustomRange}
              numberOfMonths={1}
              className="w-full [--cell-size:2.4rem]"
            />
          </PopoverContent>
        </Popover>
      ) : null}

      {/* Sumbu resource (chip) */}
      <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 md:mx-0 md:px-0">
        {[{ value: "all", label: "Semua" }, ...uniqueResources.map((r) => ({ value: r, label: r }))].map(
          (r) => {
            const on = filterResource === r.value;
            return (
              <button
                key={r.value}
                type="button"
                onClick={() => setFilterResource(r.value)}
                className={cn(
                  "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
                  on
                    ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-white/10 dark:text-white"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5",
                )}
              >
                {r.label}
              </button>
            );
          },
        )}
      </div>

      {/* Konten */}
      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-2xl" />
          ))}
        </div>
      ) : loadError ? (
        <AdminSurfaceError
          title="Gagal memuat daftar booking"
          description="List booking tidak berhasil dimuat. Filter dan realtime tidak akan akurat sebelum data awal berhasil diambil."
          action={
            <Button onClick={() => void fetchBookings()} variant="outline" className="rounded-xl">
              Coba lagi
            </Button>
          }
        />
      ) : filteredBookings.length === 0 ? (
        <AdminSurfaceEmpty
          title="Tidak ada booking"
          description="Belum ada booking di filter ini. Coba ganti rentang atau resource."
          action={
            <Button
              onClick={() => canCreateBookings && router.push("/admin/bookings/new")}
              disabled={!canCreateBookings}
              className="rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
            >
              <Plus className="mr-2 h-4 w-4" />
              Booking baru
            </Button>
          }
        />
      ) : (
        <>
          <div className="flex items-center gap-2 px-1 pt-1">
            {filterResource === "all" ? (
              <LayoutGrid className="h-4 w-4 text-[var(--bookinaja-600)]" />
            ) : (
              <Layers className="h-4 w-4 text-[var(--bookinaja-600)]" />
            )}
            <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
              {filterResource === "all" ? "Semua resource" : filterResource}
            </span>
            <span className="text-xs text-slate-400">· {filteredBookings.length} booking</span>
          </div>
          <div className="space-y-2">
            {filteredBookings.map((b) => {
              const statusMeta = getBookingStatusMeta(b);
              const payMeta = getPaymentMeta(b);
              const start = new Date(b.start_time);
              const end = new Date(b.end_time);
              const schedule = `${bookingDateShort(start)} · ${format(start, "HH:mm")}-${format(end, "HH:mm")}`;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => router.push(`/admin/bookings/${b.id}`)}
                  className="flex w-full items-start gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-sm transition hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950 dark:hover:bg-white/[0.03]"
                >
                  <AvatarInitial name={b.customer_name} className="h-11 w-11 text-base" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                        {b.customer_name || "Tanpa nama"}
                      </span>
                      <Badge
                        className={cn(
                          "shrink-0 rounded-full border-none px-2.5 py-0.5 text-[9px] font-semibold",
                          statusMeta.className,
                        )}
                      >
                        {statusMeta.label}
                      </Badge>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {schedule}
                        {b.resource_name ? `  ·  ${b.resource_name}` : ""}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <Badge
                        className={cn(
                          "rounded-full border-none px-2.5 py-0.5 text-[9px] font-semibold",
                          payMeta.className,
                        )}
                      >
                        {payMeta.label}
                      </Badge>
                      <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                        Rp {formatIDR(b.total_resource + b.total_fnb)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

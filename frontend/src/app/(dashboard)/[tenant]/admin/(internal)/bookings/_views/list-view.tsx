"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Plus, Calendar as CalendarIcon, Search, SlidersHorizontal, Clock3 } from "lucide-react";
import { addDays, endOfDay, format, startOfDay } from "date-fns";
import { id } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AdminSurfaceEmpty,
  AdminSurfaceError,
} from "@/components/dashboard/admin-surface-state";
import {
  type BookingRow,
  formatIDR,
  getBookingTotal,
  isOperationallyActive,
} from "./booking-shared";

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

// Label tanggal ringkas (Hari ini / Besok / Kemarin / "Sen, 25 Agu").
function bookingDateShort(d: Date) {
  const today = startOfDay(new Date());
  const target = startOfDay(d);
  const diff = Math.round((target.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return "Hari ini";
  if (diff === 1) return "Besok";
  if (diff === -1) return "Kemarin";
  return format(d, "EEE, dd MMM", { locale: id });
}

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

const getPaymentMeta = (booking: BookingRow) => {
  const status = (booking?.payment_status || "").toLowerCase();
  const depositAmount = Number(booking?.deposit_amount || 0);
  const balanceDue = Number(booking?.balance_due || 0);
  const hasDepositOverride = Boolean(booking?.deposit_override_active);

  if (status === "awaiting_verification") {
    return { label: "Menunggu Verifikasi Admin", className: "bg-[var(--bookinaja-600)] text-white" };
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
  if (status === "refunded") {
    return { label: "Dana Dikembalikan", className: "bg-slate-500 text-white" };
  }
  if (status === "failed" || status === "denied" || status === "cancelled") {
    return {
      label: status === "cancelled" ? "Pembayaran Dibatalkan" : "Gagal Bayar",
      className: "bg-red-500 text-white",
    };
  }
  return { label: "Belum Dibayar", className: "bg-slate-500 text-white" };
};

function FilterSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">{title}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function FilterChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
        on
          ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-white/10 dark:text-white"
          : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5",
      )}
    >
      {children}
    </button>
  );
}

const RANGE_PRESETS = [
  { value: "today", label: "Hari ini" },
  { value: "7days", label: "7 hari" },
  { value: "custom", label: "Custom" },
] as const;

export function BookingsListView({
  bookings,
  loading,
  loadError,
  refetch,
  canCreateBookings,
  initialResource,
}: {
  bookings: BookingRow[];
  loading: boolean;
  loadError: boolean;
  refetch: () => void;
  canCreateBookings: boolean;
  initialResource?: string;
}) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  // Urutan: jadwal main (default) atau kapan booking dibuat (terbaru di atas).
  // Saat "Terbaru dibuat", filter rentang tanggal juga memakai waktu dibuat.
  const [sortMode, setSortMode] = useState<"schedule" | "created">("schedule");
  const [filterResource, setFilterResource] = useState(initialResource || "all");
  const [rangePreset, setRangePreset] = useState<RangePreset>("today");
  const [customRange, setCustomRange] = useState<DateRange | undefined>();

  const effectiveDateRange = useMemo(() => {
    const now = new Date();
    if (rangePreset === "today") return { from: startOfDay(now), to: endOfDay(now) };
    if (rangePreset === "7days") {
      // Urut "Terbaru dibuat" → 7 hari terakhir (waktu dibuat tak di masa depan).
      return sortMode === "created"
        ? { from: startOfDay(addDays(now, -6)), to: endOfDay(now) }
        : { from: startOfDay(now), to: endOfDay(addDays(now, 6)) };
    }
    if (customRange?.from) {
      return { from: startOfDay(customRange.from), to: endOfDay(customRange.to ?? customRange.from) };
    }
    return undefined;
  }, [customRange, rangePreset, sortMode]);

  const uniqueResources = useMemo(
    () => Array.from(new Set(bookings.map((b) => b.resource_name))).sort(),
    [bookings],
  );

  const timeRangeLabel = useMemo(() => {
    if (rangePreset === "today") return "Hari ini";
    if (rangePreset === "7days") return "7 hari";
    if (customRange?.from && customRange?.to) {
      return `${format(customRange.from, "dd MMM")} - ${format(customRange.to, "dd MMM yyyy")}`;
    }
    if (customRange?.from) return format(customRange.from, "dd MMM yyyy");
    return "Custom";
  }, [customRange, rangePreset]);

  // Jumlah filter yang berbeda dari bawaan (Hari ini · Semua resource · Jadwal).
  const activeFilters =
    (rangePreset !== "today" ? 1 : 0) + (filterResource !== "all" ? 1 : 0) + (sortMode === "created" ? 1 : 0);

  const filteredBookings = useMemo(() => {
    const byCreated = sortMode === "created";
    const rows = bookings.filter((b) => {
      const bDate = new Date(byCreated && b.created_at ? b.created_at : b.start_time);
      const matchSearch =
        b.customer_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        b.customer_phone.includes(searchQuery);
      const matchResource = filterResource === "all" || b.resource_name === filterResource;
      const matchDate =
        !effectiveDateRange || (bDate >= effectiveDateRange.from && bDate <= effectiveDateRange.to);
      return matchSearch && matchResource && matchDate;
    });
    const t = (v?: string) => (v ? new Date(v).getTime() : 0);
    return rows.sort((a, b) =>
      byCreated
        ? t(b.created_at) - t(a.created_at)
        : t(a.start_time) - t(b.start_time),
    );
  }, [bookings, searchQuery, filterResource, effectiveDateRange, sortMode]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3">
      {/* Satu baris: cari + tombol Filter (waktu, urutan, resource di popover) — paritas mobile */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Cari customer / WA"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-10 rounded-xl pl-10"
          />
        </div>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              className={cn(
                "relative h-10 gap-2 rounded-xl px-3",
                activeFilters > 0 &&
                  "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-white/10 dark:text-white",
              )}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">Filter</span>
              {activeFilters > 0 ? (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--bookinaja-600)] px-1 text-[10px] font-bold text-white">
                  {activeFilters}
                </span>
              ) : null}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="max-h-[75vh] w-[min(22rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-800 dark:bg-slate-950"
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-extrabold text-slate-900 dark:text-white">Filter booking</p>
              {activeFilters > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setRangePreset("today");
                    setFilterResource("all");
                    setSortMode("schedule");
                  }}
                  className="text-xs font-semibold text-[var(--bookinaja-600)] hover:underline"
                >
                  Reset
                </button>
              ) : null}
            </div>

            <FilterSection title="Waktu">
              {RANGE_PRESETS.map((preset) => (
                <FilterChip
                  key={preset.value}
                  on={rangePreset === preset.value}
                  onClick={() => setRangePreset(preset.value)}
                >
                  {preset.value === "custom" && rangePreset === "custom" ? timeRangeLabel : preset.label}
                </FilterChip>
              ))}
            </FilterSection>
            {rangePreset === "custom" ? (
              <div className="-mt-2 mb-4 rounded-xl border border-slate-200 p-1 dark:border-white/10">
                <Calendar
                  mode="range"
                  selected={customRange}
                  onSelect={setCustomRange}
                  numberOfMonths={1}
                  className="w-full [--cell-size:2.3rem]"
                />
              </div>
            ) : null}

            <FilterSection title="Urutkan">
              <FilterChip on={sortMode === "schedule"} onClick={() => setSortMode("schedule")}>
                Jadwal
              </FilterChip>
              <FilterChip on={sortMode === "created"} onClick={() => setSortMode("created")}>
                Terbaru dibuat
              </FilterChip>
            </FilterSection>

            {uniqueResources.length > 0 ? (
              <FilterSection title="Resource">
                <FilterChip on={filterResource === "all"} onClick={() => setFilterResource("all")}>
                  Semua
                </FilterChip>
                {uniqueResources.map((r) => (
                  <FilterChip key={r} on={filterResource === r} onClick={() => setFilterResource(r)}>
                    {r}
                  </FilterChip>
                ))}
              </FilterSection>
            ) : null}
          </PopoverContent>
        </Popover>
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
            <Button onClick={refetch} variant="outline" className="rounded-xl">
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
          {/* Ringkasan filter aktif (1 baris) */}
          <div className="flex items-center gap-2 px-1 pt-1 text-xs">
            <span className="truncate text-slate-600 dark:text-slate-300">
              {[
                timeRangeLabel,
                filterResource === "all" ? "Semua resource" : filterResource,
                sortMode === "created" ? "Terbaru dibuat" : "Jadwal",
              ].join(" · ")}
            </span>
            <span className="ml-auto shrink-0 font-semibold text-slate-400">{filteredBookings.length} booking</span>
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
                    {b.created_at ? (
                      <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-400 dark:text-slate-500">
                        <Clock3 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          Dibuat {bookingDateShort(new Date(b.created_at))}, {format(new Date(b.created_at), "HH:mm")}
                          {b.created_by_name ? ` · ${b.created_by_name}` : ""}
                        </span>
                      </div>
                    ) : null}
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
                        Rp {formatIDR(getBookingTotal(b))}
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

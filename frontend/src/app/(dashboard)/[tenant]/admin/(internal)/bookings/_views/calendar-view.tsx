"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ArrowUpRight, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import {
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { id } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminSurfaceEmpty, AdminSurfaceError } from "@/components/dashboard/admin-surface-state";
import {
  type BookingRow,
  formatIDR,
  getBookingTotal,
  isOperationallyActive,
} from "./booking-shared";

function getBookingDate(value: string) {
  const parsed = parseISO(value);
  return Number.isNaN(parsed.getTime()) ? new Date(value) : parsed;
}

// Senin = awal pekan (paritas startingDayOfWeek.monday mobile).
const WEEK_OPTS = { weekStartsOn: 1 as const };

// Format tampilan kalender — paritas availableCalendarFormats mobile.
type CalFormat = "week" | "twoWeeks" | "month";
const FORMATS: { value: CalFormat; label: string }[] = [
  { value: "week", label: "Minggu" },
  { value: "twoWeeks", label: "2 Minggu" },
  { value: "month", label: "Bulan" },
];

function getPaymentMeta(booking: BookingRow) {
  const status = String(booking.payment_status || "").toLowerCase();
  const depositAmount = Number(booking.deposit_amount || 0);
  const balanceDue = Number(booking.balance_due || 0);
  const hasDepositOverride = Boolean(booking.deposit_override_active);

  if (status === "awaiting_verification") {
    return { label: "Verifikasi", className: "bg-amber-500 text-white" };
  }
  if (status === "settled" || (status === "paid" && balanceDue === 0)) {
    return { label: "Lunas", className: "bg-emerald-500 text-white" };
  }
  if (status === "partial_paid" || (status === "paid" && depositAmount > 0)) {
    return { label: "DP masuk", className: "bg-blue-600 text-white" };
  }
  if (status === "pending") {
    return {
      label: hasDepositOverride ? "Tanpa DP" : depositAmount > 0 ? "Menunggu DP" : "Bayar nanti",
      className: hasDepositOverride ? "bg-amber-500 text-white" : "bg-orange-500 text-white",
    };
  }
  return { label: "Belum dibayar", className: "bg-slate-500 text-white" };
}

function getStatusMeta(booking: BookingRow) {
  const status = String(booking.status || "").toLowerCase();
  if (isOperationallyActive(booking) && status === "completed") {
    return { label: "Perlu pelunasan", className: "bg-amber-500 text-white" };
  }
  if (status === "active" || status === "ongoing") {
    return { label: "Aktif", className: "bg-emerald-500 text-white" };
  }
  if (status === "confirmed") {
    return { label: "Confirmed", className: "bg-blue-600 text-white" };
  }
  return {
    label: booking.status || "pending",
    className: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
  };
}

const WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

export function BookingsCalendarView({
  bookings,
  loading,
  loadError,
  refetch,
  canCreateBookings,
}: {
  bookings: BookingRow[];
  loading: boolean;
  loadError: boolean;
  refetch: () => void;
  canCreateBookings: boolean;
}) {
  const router = useRouter();
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [anchor, setAnchor] = useState<Date>(() => new Date());
  const [calFormat, setCalFormat] = useState<CalFormat>("week");

  const countsByDay = useMemo(() => {
    const counts = new Map<string, number>();
    bookings.forEach((booking) => {
      const key = format(getBookingDate(booking.start_time), "yyyy-MM-dd");
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }, [bookings]);

  // Rentang hari yang tampil, sesuai format. Selalu pecahan baris minggu penuh.
  const visibleDays = useMemo(() => {
    if (calFormat === "month") {
      const start = startOfWeek(startOfMonth(anchor), WEEK_OPTS);
      const end = endOfWeek(endOfMonth(anchor), WEEK_OPTS);
      return eachDayOfInterval({ start, end });
    }
    const start = startOfWeek(anchor, WEEK_OPTS);
    const end =
      calFormat === "twoWeeks"
        ? endOfWeek(addWeeks(start, 1), WEEK_OPTS)
        : endOfWeek(start, WEEK_OPTS);
    return eachDayOfInterval({ start, end });
  }, [anchor, calFormat]);

  const title = useMemo(() => {
    if (calFormat === "month") return format(anchor, "MMMM yyyy", { locale: id });
    const first = visibleDays[0];
    const last = visibleDays[visibleDays.length - 1];
    return `${format(first, "dd MMM", { locale: id })} – ${format(last, "dd MMM yyyy", { locale: id })}`;
  }, [anchor, calFormat, visibleDays]);

  const step = (dir: 1 | -1) =>
    setAnchor((cur) =>
      calFormat === "month"
        ? addMonths(cur, dir)
        : addWeeks(cur, dir * (calFormat === "twoWeeks" ? 2 : 1)),
    );

  const selectedDayBookings = useMemo(
    () =>
      bookings
        .filter((booking) => isSameDay(getBookingDate(booking.start_time), selectedDate))
        .sort(
          (a, b) =>
            getBookingDate(a.start_time).getTime() - getBookingDate(b.start_time).getTime(),
        ),
    [bookings, selectedDate],
  );

  const groupedAgenda = useMemo(() => {
    const groups = new Map<string, true>();
    selectedDayBookings.forEach((b) => groups.set(b.resource_name || "Tanpa resource", true));
    return groups.size;
  }, [selectedDayBookings]);

  const revenue = useMemo(
    () => selectedDayBookings.reduce((sum, b) => sum + getBookingTotal(b), 0),
    [selectedDayBookings],
  );

  if (loadError) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <AdminSurfaceError
          title="Gagal memuat kalender booking"
          description="Data booking belum berhasil dimuat, jadi kalender dan agenda harian belum akurat."
          action={
            <Button onClick={refetch} variant="outline" className="rounded-xl">
              Coba lagi
            </Button>
          }
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Card className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800 dark:bg-slate-950">
          <Skeleton className="h-72 w-full rounded-2xl bg-slate-100 dark:bg-white/5" />
        </Card>
        <Skeleton className="h-24 rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  if (bookings.length === 0) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <AdminSurfaceEmpty
          title="Belum ada booking"
          description="Kalender akan otomatis terisi setelah tenant mulai menerima booking."
          action={
            canCreateBookings ? (
              <Button
                onClick={() => router.push("/admin/bookings/new?mode=scheduled")}
                className="rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
              >
                <Plus className="mr-2 h-4 w-4" />
                Buat booking baru
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.08fr)_minmax(360px,0.92fr)]">
      <Card className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
        {/* Header: judul + navigasi + toggle format (paritas header TableCalendar mobile) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="Sebelumnya"
              className="flex size-8 items-center justify-center rounded-full border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h2 className="min-w-[9.5rem] text-center text-lg font-semibold tracking-tight text-slate-950 dark:text-white">
              {title}
            </h2>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Berikutnya"
              className="flex size-8 items-center justify-center rounded-full border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5">
            {FORMATS.map((f) => {
              const on = f.value === calFormat;
              return (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setCalFormat(f.value)}
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors",
                    on
                      ? "bg-white text-[var(--bookinaja-700)] shadow-sm dark:bg-slate-950 dark:text-[var(--bookinaja-300)]"
                      : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-200",
                  )}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Baris nama hari */}
        <div className="grid grid-cols-7 border-b border-slate-100 px-2 pt-2 dark:border-slate-800">
          {WEEKDAYS.map((w) => (
            <div
              key={w}
              className="pb-1.5 text-center text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400 dark:text-slate-500"
            >
              {w}
            </div>
          ))}
        </div>

        {/* Grid hari */}
        <div className="grid grid-cols-7 gap-1 p-2">
          {visibleDays.map((day) => {
            const key = format(day, "yyyy-MM-dd");
            const count = countsByDay.get(key) || 0;
            const selected = isSameDay(day, selectedDate);
            const today = isToday(day);
            const outside = calFormat === "month" && !isSameMonth(day, anchor);
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedDate(day)}
                className={cn(
                  "relative flex h-14 flex-col items-center justify-center rounded-xl text-sm font-semibold transition-colors sm:h-16",
                  selected
                    ? "bg-[var(--bookinaja-600)] text-white"
                    : today
                      ? "bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[var(--bookinaja-500)]/15 dark:text-[var(--bookinaja-300)]"
                      : outside
                        ? "text-slate-300 hover:bg-slate-50 dark:text-slate-600 dark:hover:bg-white/5"
                        : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/5",
                )}
              >
                {format(day, "d")}
                {count > 0 ? (
                  <span
                    className={cn(
                      "absolute right-1.5 top-1.5 inline-flex min-w-4 items-center justify-center rounded-full px-1 py-0.5 text-[9px] font-bold leading-none",
                      selected
                        ? "bg-white/90 text-[var(--bookinaja-700)]"
                        : "bg-[var(--bookinaja-500)] text-white",
                    )}
                  >
                    {count > 9 ? "9+" : count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
        <div className="border-b border-slate-100 px-4 py-4 sm:px-5 dark:border-slate-800">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">Hari dipilih</p>
          <h3 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
            {format(selectedDate, "EEEE, dd MMMM yyyy", { locale: id })}
          </h3>
          <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
            Booking untuk tanggal yang dipilih tampil di daftar ini.
          </p>
        </div>

        <div className="px-4 py-4 sm:px-5">
          <div className="mb-4 flex items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <div className="text-sm font-semibold text-slate-950 dark:text-white">Daftar booking</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {selectedDayBookings.length} booking · {groupedAgenda} resource
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-400 dark:text-slate-500">Revenue</div>
              <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                Rp {formatIDR(revenue)}
              </div>
            </div>
          </div>

          <div className="max-h-[620px] space-y-3 overflow-y-auto pr-1">
            {selectedDayBookings.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-4 text-sm leading-6 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Belum ada booking di tanggal ini. Pilih hari lain untuk melihat aktivitas yang lebih ramai.
              </div>
            ) : (
              selectedDayBookings.map((booking) => {
                const statusMeta = getStatusMeta(booking);
                const paymentMeta = getPaymentMeta(booking);
                return (
                  <Link
                    key={booking.id}
                    href={`/admin/bookings/${booking.id}`}
                    prefetch={false}
                    className="block rounded-2xl border border-slate-200 bg-slate-50/90 p-4 transition hover:border-[var(--bookinaja-300)] hover:bg-white dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-slate-700"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="font-semibold text-slate-950 dark:text-white">
                            {booking.customer_name}
                          </div>
                          <Badge className={cn("rounded-full border-0 text-[11px]", statusMeta.className)}>
                            {statusMeta.label}
                          </Badge>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span>
                            {format(getBookingDate(booking.start_time), "HH:mm", { locale: id })} -{" "}
                            {format(getBookingDate(booking.end_time), "HH:mm", { locale: id })}
                          </span>
                          <span>{booking.resource_name}</span>
                        </div>
                        <div className="mt-2">
                          <Badge className={cn("rounded-full border-0 text-[11px]", paymentMeta.className)}>
                            {paymentMeta.label}
                          </Badge>
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-sm font-semibold text-slate-950 dark:text-white">
                          Rp {formatIDR(getBookingTotal(booking))}
                        </div>
                        <div className="mt-2 inline-flex items-center text-xs font-medium text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-200)]">
                          Detail
                          <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              })
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

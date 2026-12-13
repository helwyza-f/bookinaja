"use client";

import { bookingEndLabel } from "@/lib/price-units";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  addDays,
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
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { id } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminSurfaceError } from "@/components/dashboard/admin-surface-state";
import {
  type BookingRow,
  BOOKING_TONE,
  BOOKING_TONE_LEGEND,
  bookingTone,
  isOperationallyActive,
} from "./booking-shared";

function getBookingDate(value: string) {
  const parsed = parseISO(value);
  return Number.isNaN(parsed.getTime()) ? new Date(value) : parsed;
}

// Senin = awal pekan (paritas startingDayOfWeek.monday mobile).
const WEEK_OPTS = { weekStartsOn: 1 as const };

// Format tampilan kalender - paritas availableCalendarFormats mobile.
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
  initialDate,
  onRangeChange,
}: {
  bookings: BookingRow[];
  loading: boolean;
  loadError: boolean;
  refetch: () => void;
  canCreateBookings: boolean;
  // ?date=YYYY-MM-DD → buka kalender di tanggal itu (mis. setelah buat booking).
  initialDate?: string;
  /** Rentang tanggal yang perlu dimuat (grid bulan aktif + minggu tampil). */
  onRangeChange?: (from: Date, to: Date) => void;
}) {
  const startDate = () => {
    const d = initialDate ? new Date(`${initialDate}T00:00:00`) : new Date();
    return Number.isNaN(d.getTime()) ? new Date() : d;
  };
  const [selectedDate, setSelectedDate] = useState<Date>(startDate);
  const [anchor, setAnchor] = useState<Date>(startDate);
  const [calFormat, setCalFormat] = useState<CalFormat>("week");

  const countsByDay = useMemo(() => {
    const counts = new Map<string, number>();
    bookings.forEach((booking) => {
      // Sewa lintas hari dihitung di setiap hari yang ditempati.
      const start = startOfDay(getBookingDate(booking.start_time));
      const endMs = getBookingDate(booking.end_time).getTime() - 1;
      for (let d = start, i = 0; d.getTime() <= endMs && i < 400; d = addDays(d, 1), i++) {
        const key = format(d, "yyyy-MM-dd");
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      if (Number.isNaN(endMs) || endMs < start.getTime()) {
        const key = format(start, "yyyy-MM-dd");
        counts.set(key, (counts.get(key) || 0) + 1);
      }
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

  // Muat per bulan (grid penuh) + hari yang tampil, agar pindah minggu dalam
  // bulan yang sama tak memicu request baru.
  const fetchFrom = useMemo(() => {
    const m = startOfWeek(startOfMonth(anchor), WEEK_OPTS);
    return visibleDays[0] < m ? visibleDays[0] : m;
  }, [anchor, visibleDays]);
  const fetchTo = useMemo(() => {
    const m = endOfWeek(endOfMonth(anchor), WEEK_OPTS);
    const last = visibleDays[visibleDays.length - 1];
    return last > m ? last : m;
  }, [anchor, visibleDays]);
  useEffect(() => {
    onRangeChange?.(fetchFrom, fetchTo);
  }, [fetchFrom, fetchTo, onRangeChange]);

  // Judul = bulan fokus (paritas TableCalendar mobile yg selalu tampilkan bulan,
  // bukan rentang minggu).
  const title = useMemo(() => format(anchor, "MMMM yyyy", { locale: id }), [anchor]);

  // Label agenda hari terpilih: "Hari ini" / "Besok" / "Kemarin" / "Sen, 26 Okt".
  const agendaLabel = useMemo(() => {
    const diff = Math.round(
      (startOfDay(selectedDate).getTime() - startOfDay(new Date()).getTime()) / 86400000,
    );
    if (diff === 0) return "Hari ini";
    if (diff === 1) return "Besok";
    if (diff === -1) return "Kemarin";
    return format(selectedDate, "EEE, dd MMM", { locale: id });
  }, [selectedDate]);

  const step = (dir: 1 | -1) =>
    setAnchor((cur) =>
      calFormat === "month"
        ? addMonths(cur, dir)
        : addWeeks(cur, dir * (calFormat === "twoWeeks" ? 2 : 1)),
    );

  const selectedDayBookings = useMemo(
    () =>
      bookings
        .filter((booking) => {
          const start = getBookingDate(booking.start_time);
          const end = getBookingDate(booking.end_time);
          if (isSameDay(start, selectedDate)) return true;
          // Sewa lintas hari yang masih berjalan di hari terpilih.
          const dayStart = startOfDay(selectedDate).getTime();
          return start.getTime() < dayStart + 86400000 && end.getTime() > dayStart;
        })
        .sort(
          (a, b) =>
            getBookingDate(a.start_time).getTime() - getBookingDate(b.start_time).getTime(),
        ),
    [bookings, selectedDate],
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

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3">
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

      {/* Agenda hari terpilih - 1 kolom di bawah kalender (paritas mobile). */}
      <div>
        <div className="flex items-center gap-2 px-1 pb-2 pt-1">
          <h3 className="text-sm font-extrabold text-slate-950 dark:text-white">{agendaLabel}</h3>
          {selectedDayBookings.length > 0 ? (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--bookinaja-50)] px-1.5 py-0.5 text-[11px] font-extrabold text-[var(--bookinaja-600)] dark:bg-[var(--bookinaja-500)]/15 dark:text-[var(--bookinaja-300)]">
              {selectedDayBookings.length}
            </span>
          ) : null}
        </div>
        {selectedDayBookings.length > 0 ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 pb-2.5">
            {BOOKING_TONE_LEGEND.map((t) => (
              <span key={t} className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span className={cn("h-2 w-2 rounded-full", BOOKING_TONE[t].bar)} />
                {BOOKING_TONE[t].label}
              </span>
            ))}
          </div>
        ) : null}

        {selectedDayBookings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-center text-sm text-slate-500 dark:border-white/10 dark:bg-slate-950 dark:text-slate-400">
            Tak ada jadwal di {agendaLabel.toLowerCase()}.
          </div>
        ) : (
          <div className="space-y-2">
            {selectedDayBookings.map((booking) => {
              const statusMeta = getStatusMeta(booking);
              const paymentMeta = getPaymentMeta(booking);
              const start = getBookingDate(booking.start_time);
              const end = getBookingDate(booking.end_time);
              return (
                <Link
                  key={booking.id}
                  href={`/admin/bookings/${booking.id}`}
                  prefetch={false}
                  className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition hover:border-[var(--bookinaja-300)] dark:border-white/10 dark:bg-slate-950 dark:hover:border-slate-700"
                >
                  {/* Bar status untuk pindai cepat. */}
                  <span className={cn("h-10 w-1 shrink-0 rounded-full", BOOKING_TONE[bookingTone(booking)].bar)} />
                  <div className="w-12 shrink-0">
                    <div className="text-sm font-extrabold text-slate-950 dark:text-white">
                      {isSameDay(start, selectedDate) ? format(start, "HH:mm") : format(start, "dd/MM")}
                    </div>
                    <div className="text-[11px] text-slate-400">{bookingEndLabel(start, end)}</div>
                  </div>
                  <div className="h-9 w-px shrink-0 bg-slate-100 dark:bg-white/10" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-slate-950 dark:text-white">
                      {booking.customer_name || "Tanpa nama"}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {booking.resource_name}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge className={cn("rounded-full border-0 text-[10px]", statusMeta.className)}>
                      {statusMeta.label}
                    </Badge>
                    <Badge className={cn("rounded-full border-0 text-[10px]", paymentMeta.className)}>
                      {paymentMeta.label}
                    </Badge>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

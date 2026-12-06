"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import api from "@/lib/api";
import { Calendar as CalendarIcon, LayoutGrid, List } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { hasPermission } from "@/lib/admin-access";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import {
  tenantBookingsChannel,
  tenantDashboardChannel,
} from "@/lib/realtime/channels";
import { BOOKING_EVENT_PREFIXES, matchesRealtimePrefix } from "@/lib/realtime/event-types";
import { type BookingRow, patchBookingFromEvent } from "./_views/booking-shared";
import { BookingsListView } from "./_views/list-view";
import { BookingsOccupancyView } from "./_views/occupancy-view";
import { BookingsCalendarView } from "./_views/calendar-view";

// Layar Booking tunggal - paritas bookings.dart mobile: satu halaman, tiga panel
// (Kalender | Okupansi | List) yang ditukar via toggle slider, bukan rute terpisah.

type BookingView = "calendar" | "occupancy" | "list";
type BookingQuery = { from?: string; to?: string; by: "schedule" | "created" };

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const todayQuery = (): BookingQuery => {
  const t = ymd(new Date());
  return { from: t, to: t, by: "schedule" };
};

const SEGMENTS: { value: BookingView; label: string; icon: typeof List }[] = [
  { value: "calendar", label: "Kalender", icon: CalendarIcon },
  { value: "occupancy", label: "Okupansi", icon: LayoutGrid },
  { value: "list", label: "List", icon: List },
];

function parseView(v: string | null): BookingView {
  // Default = Kalender (paling cepat membaca jadwal); List/Okupansi via ?view=.
  return v === "calendar" || v === "occupancy" || v === "list" ? v : "calendar";
}

export default function BookingsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user: adminUser } = useAdminSession();

  const [view, setView] = useState<BookingView>(() => parseView(searchParams.get("view")));
  const initialResource = searchParams.get("resource") || undefined;

  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // Data diambil per rentang yang dibutuhkan view aktif (bukan semua booking):
  // List = filter aktif, Kalender = bulan tampil, Okupansi = hari ini.
  const [query, setQuery] = useState<BookingQuery | null>(() =>
    parseView(searchParams.get("view")) === "occupancy" ? todayQuery() : null,
  );
  const reqSeq = useRef(0);

  const fetchBookings = useCallback(async () => {
    if (!query) return;
    const seq = ++reqSeq.current;
    setLoadError(false);
    try {
      const res = await api.get("/bookings", { params: query });
      if (seq !== reqSeq.current) return; // respons usang (rentang sudah berganti)
      setBookings(res.data || []);
    } catch {
      if (seq !== reqSeq.current) return;
      setLoadError(true);
      toast.error("Gagal mengambil data reservasi");
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void fetchBookings();
  }, [fetchBookings]);

  const setQueryIfChanged = useCallback((next: BookingQuery) => {
    setQuery((cur) =>
      cur && cur.from === next.from && cur.to === next.to && cur.by === next.by ? cur : next,
    );
  }, []);
  const onListRange = useCallback(
    (range: { from: Date; to: Date } | undefined, by: "schedule" | "created") =>
      setQueryIfChanged(
        range ? { from: ymd(range.from), to: ymd(range.to), by } : { by },
      ),
    [setQueryIfChanged],
  );
  const onCalendarRange = useCallback(
    (from: Date, to: Date) => setQueryIfChanged({ from: ymd(from), to: ymd(to), by: "schedule" }),
    [setQueryIfChanged],
  );

  // Langganan realtime tetap aktif (data booking ter-update langsung); indikator
  // visualnya dilepas agar toolbar tak sempit.
  useRealtime({
    enabled: Boolean(adminUser?.tenant_id),
    channels: adminUser?.tenant_id
      ? [tenantBookingsChannel(adminUser.tenant_id), tenantDashboardChannel(adminUser.tenant_id)]
      : [],
    onEvent: (event) => {
      if (!matchesRealtimePrefix(event.type, BOOKING_EVENT_PREFIXES)) return;
      setBookings((current) => patchBookingFromEvent(current, event));
      if (event.type === "booking.created") void fetchBookings();
    },
    onReconnect: fetchBookings,
  });

  const canCreateBookings = hasPermission(adminUser, "bookings.create");

  // Ganti view di tempat (tanpa reload) + selaraskan URL (?view=) agar deep-link,
  // tombol back, & highlight nav tetap akurat.
  const changeView = (next: BookingView) => {
    setView(next);
    if (next === "occupancy") setQueryIfChanged(todayQuery());
    const params = new URLSearchParams();
    if (next !== "calendar") params.set("view", next);
    const qs = params.toString();
    router.replace(qs ? `/admin/bookings?${qs}` : "/admin/bookings", { scroll: false });
  };

  const activeIndex = SEGMENTS.findIndex((s) => s.value === view);

  return (
    <div className="w-full px-3 pb-24 pt-4 font-plus-jakarta md:px-4">
      <div className="mx-auto w-full max-w-5xl space-y-3">
        {/* Toggle slider List | Okupansi | Kalender (paritas _viewToggle mobile).
            Aksi "Baru" dipindah ke quick action dashboard; indikator realtime dilepas. */}
        <div className="flex items-center">
          <div className="relative flex flex-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5">
            {/* Indikator meluncur */}
            <span
              className="absolute inset-y-1 left-1 rounded-lg bg-white shadow-sm transition-transform duration-300 ease-out dark:bg-slate-950"
              style={{
                width: `calc((100% - 0.5rem) / ${SEGMENTS.length})`,
                transform: `translateX(${activeIndex * 100}%)`,
              }}
            />
            {SEGMENTS.map((seg) => {
              const Icon = seg.icon;
              const on = seg.value === view;
              return (
                <button
                  key={seg.value}
                  type="button"
                  onClick={() => changeView(seg.value)}
                  className={cn(
                    "relative z-10 flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors",
                    on
                      ? "text-slate-900 dark:text-white"
                      : "text-slate-400 hover:text-slate-600 dark:hover:text-slate-200",
                  )}
                >
                  <Icon className={cn("h-4 w-4", on && "text-[var(--bookinaja-600)]")} />
                  {seg.label}
                </button>
              );
            })}
          </div>
        </div>

        {view === "list" ? (
          <BookingsListView
            bookings={bookings}
            loading={loading}
            loadError={loadError}
            refetch={() => void fetchBookings()}
            canCreateBookings={canCreateBookings}
            initialResource={initialResource}
            onRangeChange={onListRange}
          />
        ) : view === "occupancy" ? (
          <BookingsOccupancyView bookings={bookings} canCreateBookings={canCreateBookings} />
        ) : (
          <BookingsCalendarView
            bookings={bookings}
            loading={loading}
            loadError={loadError}
            refetch={() => void fetchBookings()}
            canCreateBookings={canCreateBookings}
            initialDate={searchParams.get("date") || undefined}
            onRangeChange={onCalendarRange}
          />
        )}
      </div>
    </div>
  );
}

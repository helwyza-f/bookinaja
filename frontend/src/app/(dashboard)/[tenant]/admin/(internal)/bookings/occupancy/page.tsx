"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus } from "lucide-react";
import { startOfDay } from "date-fns";
import { cn } from "@/lib/utils";
import { hasPermission } from "@/lib/admin-access";
import { toast } from "sonner";
import { operatingWindow } from "@/lib/slot-engine";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { RealtimePill } from "@/components/dashboard/realtime-pill";
import {
  AdminSurfaceEmpty,
  AdminSurfaceError,
} from "@/components/dashboard/admin-surface-state";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { BookingsViewToggle } from "@/components/dashboard/bookings-view-toggle";
import {
  tenantBookingsChannel,
  tenantDashboardChannel,
} from "@/lib/realtime/channels";
import {
  BOOKING_EVENT_PREFIXES,
  type RealtimeEvent,
  matchesRealtimePrefix,
} from "@/lib/realtime/event-types";

// View Okupansi — paritas _okupansiView mobile (bookings.dart). Peta room × jam
// untuk HARI INI: jawab cepat "jam sekarang room mana yang bebas". Dihitung dari
// booking hari ini + daftar SEMUA room (termasuk yang kosong). Tap sel kosong →
// buat booking; sel terisi → buka detail; nama room → lompat ke List terfilter.

type BookingRow = {
  id: string;
  customer_name: string;
  resource_name: string;
  start_time: string;
  end_time: string;
  status: string;
  payment_status?: string;
  deposit_amount?: number;
  balance_due?: number;
};

type ResourceItem = {
  id: string;
  name: string;
  category?: string;
  status?: string;
};

type OperatingHours = { openMin: number; closeMin: number };

// Nada per-status untuk blok booking (paritas tone() mobile). Hijau dipesan untuk
// "kosong", jadi Lunas memakai hijau tetap (sel kosong abu netral, tak bentrok).
type Tone = { bg: string; border: string; text: string };
const TONE: Record<"live" | "dp" | "review" | "pending", Tone> = {
  live: {
    bg: "bg-emerald-50 dark:bg-emerald-500/15",
    border: "border-l-emerald-500",
    text: "text-emerald-700 dark:text-emerald-300",
  },
  dp: {
    bg: "bg-amber-50 dark:bg-amber-500/15",
    border: "border-l-amber-500",
    text: "text-amber-700 dark:text-amber-300",
  },
  review: {
    bg: "bg-red-50 dark:bg-red-500/15",
    border: "border-l-red-500",
    text: "text-red-700 dark:text-red-300",
  },
  pending: {
    bg: "bg-[var(--bookinaja-50)] dark:bg-[var(--bookinaja-500)]/15",
    border: "border-l-[var(--bookinaja-500)]",
    text: "text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-300)]",
  },
};

function toneFor(b: BookingRow): Tone {
  const status = String(b.status || "").toLowerCase();
  const pay = String(b.payment_status || "").toLowerCase();
  const deposit = Number(b.deposit_amount || 0);
  const balance = Number(b.balance_due || 0);
  if (pay === "awaiting_verification") return TONE.review;
  if (
    status === "active" ||
    status === "ongoing" ||
    pay === "settled" ||
    (pay === "paid" && balance === 0)
  ) {
    return TONE.live;
  }
  if (pay === "partial_paid" || (pay === "paid" && deposit > 0)) return TONE.dp;
  return TONE.pending;
}

function two(n: number) {
  return n.toString().padStart(2, "0");
}

// Blok booking yang tak dipakai slot (batal/tidak hadir) tak menghalangi.
function occupiesSlot(b: BookingRow) {
  const s = String(b.status || "").toLowerCase();
  return s !== "cancelled" && s !== "no_show" && s !== "noshow";
}

// Jam akhir efektif (minimal +1 jam dari mulai, paritas endHour mobile).
function endHour(start: Date, end: Date) {
  const sh = start.getHours();
  const eh = end.getHours();
  return eh <= sh ? sh + 1 : eh;
}

// ── geometri grid (px), paritas mobile ──
const CW = 46; // lebar kolom per jam (collapsed)
const CELL_H = 30;
const ROW_GAP = 8;
const HEAD_H = 36;
const GROUP_H = 24;
const LW = 120; // kolom kiri nama room (lebih lega dari mobile)
const SUB_MIN = 15; // granularitas sub-slot saat jam di-expand
const HOUR_EXPANDED_W = CW * 3.6;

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
  return found ? next : prev;
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("h-3 w-3 rounded-[3px]", className)} />
      <span className="text-xs text-slate-500 dark:text-slate-400">{label}</span>
    </span>
  );
}

export default function BookingOccupancyPage() {
  const router = useRouter();
  const { user: adminUser } = useAdminSession();
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [rooms, setRooms] = useState<ResourceItem[]>([]);
  const [hours, setHours] = useState<OperatingHours>({
    openMin: 10 * 60,
    closeMin: 23 * 60,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [expandedHours, setExpandedHours] = useState<Set<number>>(new Set());
  const seededRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const autoScrolledRef = useRef(false);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [bookingsRes, roomsRes, profileRes] = await Promise.all([
        api.get("/bookings"),
        api.get("/admin/resources/list"),
        api.get<{ open_time?: string; close_time?: string; is_24h?: boolean }>(
          "/admin/profile",
        ),
      ]);
      setBookings(bookingsRes.data || []);
      const items = Array.isArray(roomsRes.data?.items)
        ? roomsRes.data.items
        : Array.isArray(roomsRes.data)
          ? roomsRes.data
          : [];
      setRooms(
        (items as ResourceItem[]).filter((r) => r.status !== "deleted"),
      );
      const p = profileRes.data || {};
      const w = operatingWindow(p.open_time || "", p.close_time || "", {
        is24h: p.is_24h === true,
      });
      setHours({ openMin: w.open, closeMin: w.close });
    } catch {
      setLoadError(true);
      toast.error("Gagal memuat okupansi");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const { connected: realtimeConnected, status: realtimeStatus } = useRealtime({
    enabled: Boolean(adminUser?.tenant_id),
    channels: adminUser?.tenant_id
      ? [
          tenantBookingsChannel(adminUser.tenant_id),
          tenantDashboardChannel(adminUser.tenant_id),
        ]
      : [],
    onEvent: (event) => {
      if (!matchesRealtimePrefix(event.type, BOOKING_EVENT_PREFIXES)) return;
      setBookings((current) => patchBookingFromEvent(current, event));
      if (event.type === "booking.created") void fetchAll();
    },
    onReconnect: fetchAll,
  });

  const canCreateBookings = hasPermission(adminUser, "bookings.create");

  const model = useMemo(() => {
    const now = new Date();
    const today = startOfDay(now);
    const nowH = now.getHours();

    const todays = bookings
      .filter((b) => {
        const s = new Date(b.start_time);
        if (Number.isNaN(s.getTime())) return false;
        if (startOfDay(s).getTime() !== today.getTime()) return false;
        return occupiesSlot(b);
      })
      .map((b) => ({ b, start: new Date(b.start_time), end: new Date(b.end_time) }));

    // Rentang jam dari Jam Operasional, diperluas oleh booking & jam sekarang.
    let minH = Math.floor(hours.openMin / 60);
    let maxH = Math.ceil(hours.closeMin / 60);
    for (const { start, end } of todays) {
      if (start.getHours() < minH) minH = start.getHours();
      const eh = endHour(start, end);
      if (eh > maxH) maxH = eh;
    }
    if (nowH < minH) minH = nowH;
    if (nowH + 1 > maxH) maxH = nowH + 1;
    minH = Math.min(23, Math.max(0, minH));
    maxH = Math.min(24, Math.max(minH + 1, maxH));
    const hourList: number[] = [];
    for (let h = minH; h < maxH; h++) hourList.push(h);

    // Kelompokkan room per kategori (urutan pertama-muncul); header bila >1 kategori.
    const cats: string[] = [];
    const byCat = new Map<string, ResourceItem[]>();
    for (const r of rooms) {
      const c = (r.category || "").trim() || "Lainnya";
      if (!byCat.has(c)) {
        cats.push(c);
        byCat.set(c, []);
      }
      byCat.get(c)!.push(r);
    }
    const grouped = cats.length > 1;

    const roomBusyAt = (room: string, hour: number) => {
      for (const { b, start, end } of todays) {
        if (b.resource_name.trim() !== room.trim()) continue;
        if (hour >= start.getHours() && hour < endHour(start, end)) return true;
      }
      return false;
    };

    const inRange = nowH >= minH && nowH < maxH;
    let free = 0;
    let occ = 0;
    if (inRange) {
      for (const r of rooms) {
        if (roomBusyAt(r.name, nowH)) occ++;
        else free++;
      }
    }
    const rate = inRange && rooms.length > 0 ? Math.round((occ * 100) / rooms.length) : 0;

    // Jam ber-booking (titik penanda) + jam "padat sub-jam" yang layak auto-expand.
    const bookedHours = new Set<number>();
    const crowdedHours = new Set<number>();
    const roomHourCount = new Map<string, number>();
    for (const { b, start, end } of todays) {
      const sm = start.getHours() * 60 + start.getMinutes();
      let em = end.getHours() * 60 + end.getMinutes();
      if (em <= sm) em = sm + 60;
      const dur = em - sm;
      for (const h of hourList) {
        if (sm < (h + 1) * 60 && em > h * 60) {
          bookedHours.add(h);
          const key = `${b.resource_name.trim()}|${h}`;
          const cnt = (roomHourCount.get(key) || 0) + 1;
          roomHourCount.set(key, cnt);
          if (
            cnt >= 2 ||
            dur < 60 ||
            (start.getHours() === h && start.getMinutes() !== 0) ||
            (end.getHours() === h && end.getMinutes() !== 0)
          ) {
            crowdedHours.add(h);
          }
        }
      }
    }

    return {
      now,
      nowH,
      inRange,
      hourList,
      minH,
      maxH,
      cats,
      byCat,
      grouped,
      todays,
      roomBusyAt,
      free,
      occ,
      rate,
      bookedHours,
      crowdedHours,
    };
  }, [bookings, rooms, hours]);

  // Seed sekali per muat: jam sekarang + jam padat langsung ter-expand.
  useEffect(() => {
    if (loading || seededRef.current || rooms.length === 0) return;
    seededRef.current = true;
    const next = new Set<number>(model.crowdedHours);
    if (model.inRange) next.add(model.nowH);
    setExpandedHours(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, rooms.length]);

  const hw = useCallback(
    (h: number) => (expandedHours.has(h) ? HOUR_EXPANDED_W : CW),
    [expandedHours],
  );

  const geometry = useMemo(() => {
    const hourX = new Map<number, number>();
    let accX = 0;
    for (const h of model.hourList) {
      hourX.set(h, accX);
      accX += hw(h);
    }
    const hoursW = accX;
    let bodyH = 0;
    for (const c of model.cats) {
      if (model.grouped) bodyH += GROUP_H;
      bodyH += (model.byCat.get(c)?.length || 0) * (CELL_H + ROW_GAP);
    }
    return { hourX, hoursW, bodyH };
  }, [model, hw]);

  // x pada waktu tertentu (presisi menit) di penggaris jam, hormati expand.
  const xAt = useCallback(
    (t: Date) => {
      const m = t.getHours() * 60 + t.getMinutes();
      if (m <= model.minH * 60) return 0;
      if (m >= model.maxH * 60) return geometry.hoursW;
      return (geometry.hourX.get(t.getHours()) || 0) + (t.getMinutes() / 60) * hw(t.getHours());
    },
    [model, geometry, hw],
  );

  // Auto-scroll ke jam sekarang sekali.
  useEffect(() => {
    if (loading || autoScrolledRef.current || !model.inRange) return;
    const el = scrollRef.current;
    if (!el) return;
    autoScrolledRef.current = true;
    const target = (geometry.hourX.get(model.nowH) || 0) - CW * 2;
    el.scrollLeft = Math.max(0, Math.min(target, el.scrollWidth - el.clientWidth));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, model.inRange, geometry.hoursW]);

  const toggleHour = (h: number) =>
    setExpandedHours((prev) => {
      const next = new Set(prev);
      if (next.has(h)) next.delete(h);
      else next.add(h);
      return next;
    });

  const onEmptyCell = (hour: number) => {
    if (hour < new Date().getHours()) {
      toast.info(`Jam ${two(hour)}:00 sudah lewat`);
      return;
    }
    if (!canCreateBookings) return;
    router.push("/admin/bookings/new");
  };

  const jumpToRoomList = (roomName: string) =>
    router.push(
      `/admin/bookings?resource=${encodeURIComponent(roomName)}&range=today`,
    );

  if (loadError) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-3 px-3 pb-24 pt-4 font-plus-jakarta md:px-4">
        <div className="flex items-center gap-2.5">
          <BookingsViewToggle active="occupancy" />
        </div>
        <AdminSurfaceError
          title="Gagal memuat okupansi"
          description="Peta okupansi belum berhasil dimuat. Coba lagi untuk menghitung status room per jam."
          action={
            <Button onClick={() => void fetchAll()} variant="outline" className="rounded-xl">
              Coba lagi
            </Button>
          }
        />
      </div>
    );
  }

  const suffix = model.inRange ? " sekarang" : "";
  const dash = model.inRange ? false : true;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-3 px-3 pb-24 pt-4 font-plus-jakarta md:px-4">
      {/* Toggle List | Okupansi | Kalender + Baru (paritas mobile) */}
      <div className="flex items-center gap-2.5">
        <BookingsViewToggle active="occupancy" />
        <Button
          onClick={() => canCreateBookings && router.push("/admin/bookings/new")}
          disabled={!canCreateBookings}
          className="h-10 rounded-xl bg-[var(--bookinaja-600)] px-4 text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
        >
          <Plus className="mr-1.5 h-4 w-4" /> Baru
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <RealtimePill connected={realtimeConnected} status={realtimeStatus} />
      </div>

      {loading ? (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-20 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-80 w-full rounded-2xl" />
        </div>
      ) : rooms.length === 0 ? (
        <AdminSurfaceEmpty
          title="Belum ada room"
          description="Tambahkan resource/room terlebih dahulu agar peta okupansi bisa ditampilkan."
          action={
            <Button
              onClick={() => router.push("/admin/resources")}
              className="rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
            >
              Kelola room
            </Button>
          }
        />
      ) : (
        <>
          {/* Ringkasan: ikut jam sekarang. */}
          <div className="grid grid-cols-3 gap-3">
            <SummaryCard
              label={`Kosong${suffix}`}
              value={dash ? "–" : `${model.free}`}
              className="bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
            />
            <SummaryCard
              label="Terisi"
              value={dash ? "–" : `${model.occ}`}
              className="bg-slate-100 text-slate-900 dark:bg-white/5 dark:text-white"
            />
            <SummaryCard
              label="Okupansi"
              value={dash ? "–" : `${model.rate}%`}
              className="bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[var(--bookinaja-500)]/15 dark:text-[var(--bookinaja-300)]"
            />
          </div>

          <Card className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-950">
            {/* Legenda */}
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <Legend className="bg-slate-100 dark:bg-slate-800" label="Kosong" />
              <Legend className="bg-emerald-50 dark:bg-emerald-500/20" label="Lunas" />
              <Legend className="bg-amber-50 dark:bg-amber-500/20" label="DP" />
              <Legend className="bg-red-50 dark:bg-red-500/20" label="Verifikasi" />
              <Legend
                className="bg-[var(--bookinaja-50)] dark:bg-[var(--bookinaja-500)]/20"
                label="Pending"
              />
              {model.inRange ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-[3px] rounded bg-[var(--bookinaja-500)]" />
                  <span className="text-xs font-semibold text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-300)]">
                    Sekarang
                  </span>
                </span>
              ) : null}
            </div>

            {/* Grid: kolom kiri beku + badan jam yang di-scroll horizontal. */}
            <div className="flex">
              <div className="shrink-0" style={{ width: LW }}>
                <div style={{ height: HEAD_H }} />
                {model.cats.map((c) => (
                  <div key={c}>
                    {model.grouped ? (
                      <div
                        className="flex items-end truncate pb-1 text-[10px] uppercase tracking-wide text-slate-400"
                        style={{ height: GROUP_H }}
                      >
                        {c}
                      </div>
                    ) : null}
                    {model.byCat.get(c)!.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center"
                        style={{ height: CELL_H + ROW_GAP }}
                      >
                        <button
                          type="button"
                          onClick={() => jumpToRoomList(r.name)}
                          className="truncate pr-1.5 text-left text-xs font-bold text-[var(--bookinaja-600)] hover:underline dark:text-[var(--bookinaja-300)]"
                        >
                          {r.name}
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              <div ref={scrollRef} className="min-w-0 flex-1 overflow-x-auto">
                <div className="relative" style={{ width: geometry.hoursW }}>
                  {/* Band latar jam yang di-expand. */}
                  {model.hourList.map((h) =>
                    expandedHours.has(h) ? (
                      <div
                        key={`band-${h}`}
                        className="absolute rounded-xl border border-[var(--bookinaja-500)]/15 bg-[var(--bookinaja-500)]/5"
                        style={{
                          left: geometry.hourX.get(h),
                          top: 0,
                          width: hw(h),
                          height: HEAD_H + geometry.bodyH,
                        }}
                      />
                    ) : null,
                  )}

                  {/* Header jam (tap → expand/collapse). */}
                  <div className="relative flex" style={{ height: HEAD_H }}>
                    {model.hourList.map((h) => {
                      const exp = expandedHours.has(h);
                      const isNow = h === model.nowH;
                      return (
                        <button
                          key={`head-${h}`}
                          type="button"
                          onClick={() => toggleHour(h)}
                          className="flex flex-col items-center justify-center"
                          style={{ width: hw(h), height: HEAD_H }}
                        >
                          {exp ? (
                            <>
                              <span className="rounded-md bg-[var(--bookinaja-50)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--bookinaja-600)] dark:bg-[var(--bookinaja-500)]/20 dark:text-[var(--bookinaja-300)]">
                                {two(h)}:00
                              </span>
                              <div className="mt-1 flex w-full">
                                {Array.from({ length: 60 / SUB_MIN }).map((_, k) => (
                                  <span
                                    key={k}
                                    className="flex-1 text-center text-[9px] font-semibold text-slate-400"
                                  >
                                    {two(k * SUB_MIN)}
                                  </span>
                                ))}
                              </div>
                            </>
                          ) : (
                            <>
                              <span
                                className={cn(
                                  "text-xs",
                                  isNow
                                    ? "font-extrabold text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]"
                                    : "text-slate-400",
                                )}
                              >
                                {two(h)}
                              </span>
                              <span
                                className={cn(
                                  "mt-1 h-1 w-1 rounded-full",
                                  model.bookedHours.has(h)
                                    ? "bg-[var(--bookinaja-500)]"
                                    : "bg-transparent",
                                )}
                              />
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Baris grid per grup+room. */}
                  {model.cats.map((c) => (
                    <div key={`rows-${c}`}>
                      {model.grouped ? <div style={{ height: GROUP_H }} /> : null}
                      {model.byCat.get(c)!.map((r) => {
                        const roomBookings = model.todays.filter(
                          (t) => t.b.resource_name.trim() === r.name.trim(),
                        );
                        return (
                          <div
                            key={r.id}
                            className="relative"
                            style={{ width: geometry.hoursW, height: CELL_H + ROW_GAP }}
                          >
                            {/* Sel latar per-jam (kosong/lewat). */}
                            {model.hourList.map((h) => (
                              <button
                                key={`cell-${r.id}-${h}`}
                                type="button"
                                onClick={() => onEmptyCell(h)}
                                className={cn(
                                  "absolute rounded-md",
                                  h < model.nowH
                                    ? "bg-slate-200/70 dark:bg-slate-800"
                                    : "bg-slate-100 dark:bg-slate-800/60",
                                )}
                                style={{
                                  left: (geometry.hourX.get(h) || 0) + 3,
                                  top: 0,
                                  width: hw(h) - 6,
                                  height: CELL_H,
                                }}
                              />
                            ))}
                            {/* Blok booking per-menit. */}
                            {roomBookings.map(({ b, start, end }) => {
                              const left = xAt(start);
                              const right = xAt(end);
                              const span = right - left;
                              if (span < 3) return null;
                              const tone = toneFor(b);
                              const w = Math.max(16, span - 4);
                              return (
                                <button
                                  key={b.id}
                                  type="button"
                                  onClick={() => router.push(`/admin/bookings/${b.id}`)}
                                  className={cn(
                                    "absolute flex items-center overflow-hidden rounded-md border-l-[2.5px] px-1.5 text-left",
                                    tone.bg,
                                    tone.border,
                                  )}
                                  style={{ left: left + 2, top: 0, width: w, height: CELL_H }}
                                >
                                  {w > 42 ? (
                                    <span
                                      className={cn(
                                        "truncate text-[10px] font-extrabold",
                                        tone.text,
                                      )}
                                    >
                                      {b.customer_name}
                                    </span>
                                  ) : null}
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  ))}

                  {/* Pembatas sub-slot untuk jam yang di-expand. */}
                  {model.hourList.map((h) =>
                    expandedHours.has(h)
                      ? Array.from({ length: 60 / SUB_MIN - 1 }).map((_, k) => (
                          <div
                            key={`div-${h}-${k}`}
                            className="absolute w-px bg-slate-200 dark:bg-slate-700"
                            style={{
                              left:
                                (geometry.hourX.get(h) || 0) +
                                (((k + 1) * SUB_MIN) / 60) * hw(h),
                              top: HEAD_H,
                              height: geometry.bodyH,
                            }}
                          />
                        ))
                      : null,
                  )}

                  {/* Garis "sekarang". */}
                  {model.inRange ? (
                    <div
                      className="absolute w-0.5 bg-[var(--bookinaja-500)]/65"
                      style={{ left: xAt(model.now) - 1, top: HEAD_H - 2, height: geometry.bodyH + 2 }}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className: string;
}) {
  return (
    <div className={cn("rounded-2xl px-3.5 py-3", className)}>
      <div className="truncate text-xs font-semibold opacity-80">{label}</div>
      <div className="mt-0.5 text-2xl font-bold">{value}</div>
    </div>
  );
}

"use client";

// Tile & klasifikasi "Perlu ditindak" bersama — dipakai Beranda dan halaman
// daftar per kategori (/admin/dashboard/perlu-ditindak?kind=…). Paritas
// _LiveRow / _UpcomingRow / _ActionListScreen di dashboard.dart mobile.
import Link from "next/link";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { STALE_SESSION_MIN, liveTime, payPill, relLabel, whenLabel, type PayFields, type PayPill } from "./dashboard-tile";

export type DashSession = PayFields & {
  id: string;
  resource_name?: string;
  customer_name?: string;
  start_time?: string;
  end_time?: string;
};

export type DashBooking = PayFields & {
  id: string;
  customer_name?: string;
  resource_name?: string;
  start_time?: string;
  end_time?: string;
};

export type ActionKind = "pos" | "stale" | "overtime" | "overdue" | "unpaid" | "refund";

export const ACTION_META: Record<ActionKind, { label: string; detail: string }> = {
  pos: { label: "Order kasir terbuka", detail: "Bon berjalan, belum dibayar, atau bukti bayar menunggu dicek." },
  stale: { label: "Belum ditutup", detail: "Sesi sudah lewat lebih dari sehari tapi belum diselesaikan." },
  overtime: { label: "Sesi lewat waktu", detail: "Sudah melewati jam selesai, cek untuk closing." },
  overdue: {
    label: "Lewat jadwal",
    detail: "Belum dimulai padahal jadwal sudah lewat — tandai tidak hadir, mulai, atau batalkan.",
  },
  unpaid: { label: "Belum lunas", detail: "Booking sudah selesai tapi masih ada tagihan." },
  refund: { label: "Perlu refund", detail: "Pelanggan sudah bayar tapi booking tidak berlaku." },
};

const parse = (v?: string) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const remainingMinOf = (s: DashSession, now = Date.now()) => {
  const end = parse(s.end_time);
  return end ? Math.round((end.getTime() - now) / 60000) : null;
};

const byStart = (a: DashBooking, b: DashBooking) =>
  (parse(a.start_time)?.getTime() || 0) - (parse(b.start_time)?.getTime() || 0);

/** Pembagian kategori — RUMUS SAMA dgn DashboardController.load mobile. */
export function classifyActions(sessions: DashSession[], bookings: DashBooking[], now = Date.now()) {
  // /bookings/pos/active juga mengirim booking SELESAI yg belum lunas (agar bisa
  // ditagih dari POS). Itu piutang, bukan sesi berjalan → pisahkan.
  const isRunning = (s: DashSession) => ["active", "ongoing"].includes(String(s.status || "").toLowerCase());
  const unpaid = sessions
    .filter((s) => !isRunning(s))
    .sort((a, b) => (parse(a.start_time)?.getTime() || 0) - (parse(b.start_time)?.getTime() || 0));
  const withMin = sessions.filter(isRunning).map((s) => ({ s, m: remainingMinOf(s, now) }));
  const stale = withMin
    .filter((x) => x.m != null && x.m < -STALE_SESSION_MIN)
    .sort((a, b) => (a.m ?? 0) - (b.m ?? 0))
    .map((x) => x.s);
  const staleIds = new Set(stale.map((s) => s.id));
  const active = withMin
    .filter((x) => !staleIds.has(x.s.id))
    .sort((a, b) => (a.m ?? Number.POSITIVE_INFINITY) - (b.m ?? Number.POSITIVE_INFINITY))
    .map((x) => x.s);
  const overtime = active.filter((s) => (remainingMinOf(s, now) ?? 0) < 0);
  const overdue = bookings
    .filter((b) => {
      const st = String(b.status || "").toLowerCase();
      if (st !== "pending" && st !== "confirmed") return false;
      const end = parse(b.end_time);
      return !!end && end.getTime() < now;
    })
    .sort(byStart);
  const refund = bookings.filter((b) => b.needs_refund).sort(byStart);
  return { active, stale, overtime, overdue, unpaid, refund };
}

const PAY_TONE: Record<PayPill["tone"], string> = {
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/12 dark:text-emerald-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/12 dark:text-amber-300",
  red: "bg-rose-50 text-rose-700 dark:bg-rose-500/12 dark:text-rose-300",
  slate: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
};

export function PayPillBadge({ pay }: { pay: PayPill | null }) {
  if (!pay) return null;
  return (
    <span className={cn("shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold", PAY_TONE[pay.tone])}>
      {pay.label}
    </span>
  );
}

const TILE =
  "group flex items-center gap-3 rounded-xl border border-l-4 border-[var(--admin-line-soft)] bg-[var(--admin-surface-soft)] px-3 py-2.5 transition hover:bg-slate-100 dark:hover:bg-slate-900/60";

/** Tile sesi berjalan: strip status waktu, "Pelanggan · Unit", jam + sisa/lewat, pill bayar. */
export function LiveSessionTile({ session }: { session: DashSession }) {
  const start = parse(session.start_time);
  const end = parse(session.end_time);
  const t = liveTime(remainingMinOf(session));
  const strip = t.tone === "over" ? "border-l-rose-500" : t.tone === "soon" ? "border-l-amber-400" : "border-l-blue-500";
  const timeColor =
    t.tone === "over"
      ? "font-semibold text-rose-600 dark:text-rose-300"
      : t.tone === "soon"
        ? "font-semibold text-amber-600 dark:text-amber-300"
        : "";
  const range = start && end ? `${format(start, "HH:mm")}–${format(end, "HH:mm")}` : end ? `s.d. ${format(end, "HH:mm")}` : "";
  return (
    <Link href={`/admin/bookings/${session.id}`} prefetch={false} className={cn(TILE, strip)}>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold text-slate-950 dark:text-white">
          {session.customer_name || "Guest"}
          <span className="font-normal text-slate-400"> · {session.resource_name || "Tanpa unit"}</span>
        </div>
        <div className="truncate text-xs text-slate-500 dark:text-slate-400">
          {range ? `${range} · ` : ""}
          <span className={timeColor}>{t.label}</span>
        </div>
      </div>
      <PayPillBadge pay={payPill(session)} />
    </Link>
  );
}

/** Tile booking terjadwal: "Hari ini/Besok/Kam, 27 Nov 08:00 · dalam …/… lalu", pill bayar. */
export function BookingTile({ booking, tone = "amber" }: { booking: DashBooking; tone?: "amber" | "rose" }) {
  const start = parse(booking.start_time);
  return (
    <Link
      href={`/admin/bookings/${booking.id}`}
      prefetch={false}
      className={cn(TILE, tone === "rose" ? "border-l-rose-500" : "border-l-amber-400")}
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
}

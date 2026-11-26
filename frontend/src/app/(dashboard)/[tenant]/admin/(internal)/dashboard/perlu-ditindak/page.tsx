"use client";

// Daftar lengkap satu kategori "Perlu ditindak" dari Beranda:
// ?kind=pos|stale|overtime|overdue|refund. Klasifikasi = classifyActions
// (sama dgn kartu Beranda & mobile _ActionListScreen). Tiap baris → detail.
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, RefreshCw } from "lucide-react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { payPill, relLabel, whenLabel } from "../dashboard-tile";
import {
  ACTION_META,
  BookingTile,
  LiveSessionTile,
  PayPillBadge,
  classifyActions,
  type ActionKind,
  type DashBooking,
  type DashSession,
} from "../dashboard-tiles";

type OpenOrder = {
  id: string;
  order_number?: string;
  customer_name?: string;
  table_label?: string;
  status?: string;
  payment_status?: string;
  grand_total?: number;
  paid_amount?: number;
  created_at?: string;
};

const KINDS: ActionKind[] = ["pos", "stale", "overtime", "overdue", "unpaid", "refund"];

const HINT: Record<ActionKind, string> = {
  pos: "Bon berjalan, belum dibayar, atau bukti bayar menunggu dicek.",
  stale: "Sesi lewat lebih dari sehari tapi belum diselesaikan. Buka lalu akhiri / lunasi.",
  overtime: "Sudah melewati jam selesai — akhiri atau perpanjang sesi.",
  overdue: "Belum dimulai padahal jadwal sudah lewat — tandai tidak hadir, mulai, atau batalkan.",
  unpaid: "Sesi sudah selesai tapi tagihan belum lunas — buka lalu catat pelunasan.",
  refund: "Pelanggan sudah bayar tapi booking tidak berlaku — kembalikan dana.",
};

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const asList = <T,>(raw: unknown): T[] =>
  Array.isArray(raw) ? (raw as T[]) : Array.isArray((raw as { items?: T[] })?.items) ? (raw as { items: T[] }).items : [];

export default function PerluDitindakPage() {
  return (
    <Suspense fallback={null}>
      <PerluDitindak />
    </Suspense>
  );
}

function PerluDitindak() {
  const sp = useSearchParams();
  const raw = sp.get("kind") || "";
  const kind: ActionKind = (KINDS as string[]).includes(raw) ? (raw as ActionKind) : "overdue";
  const meta = ACTION_META[kind];

  const [loading, setLoading] = useState(true);
  const [sessions, setSessions] = useState<DashSession[]>([]);
  const [bookings, setBookings] = useState<DashBooking[]>([]);
  const [orders, setOrders] = useState<OpenOrder[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (kind === "pos") {
        const res = await api.get("/sales-orders/open", { params: { limit: 100 } });
        setOrders(asList<OpenOrder>(res.data));
      } else if (kind === "stale" || kind === "overtime" || kind === "unpaid") {
        const res = await api.get("/bookings/pos/active");
        setSessions(asList<DashSession>(res.data));
      } else {
        // Jendela sama dgn Beranda (60 hari ke belakang s.d. 30 hari ke depan).
        const res = await api.get("/bookings", {
          params: { from: ymd(new Date(Date.now() - 60 * 86400000)), to: ymd(new Date(Date.now() + 30 * 86400000)) },
        });
        setBookings(asList<DashBooking>(res.data));
      }
    } catch {
      // Biarkan kosong; header tetap tampil dgn tombol muat ulang.
    } finally {
      setLoading(false);
    }
  }, [kind]);

  useEffect(() => {
    void load();
  }, [load]);

  const c = classifyActions(sessions, bookings);
  const rows: React.ReactNode[] =
    kind === "pos"
      ? orders.map((o) => <OrderTile key={o.id} order={o} />)
      : kind === "stale"
        ? c.stale.map((s) => <LiveSessionTile key={s.id} session={s} />)
        : kind === "overtime"
          ? c.overtime.map((s) => <LiveSessionTile key={s.id} session={s} />)
          : kind === "overdue"
            ? c.overdue.map((b) => <BookingTile key={b.id} booking={b} />)
            : kind === "unpaid"
              ? c.unpaid.map((b) => <BookingTile key={b.id} booking={b} tone="rose" />)
            : c.refund.map((b) => <BookingTile key={b.id} booking={b} tone="rose" />);

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <div className="space-y-1">
        <Link
          href="/admin/dashboard"
          className="-ml-1 inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-sm font-medium text-slate-500 hover:text-slate-800 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Beranda
        </Link>
        <div className="flex items-center justify-between gap-3">
          <h1 className="truncate text-xl font-extrabold tracking-tight text-slate-950 dark:text-white">{meta.label}</h1>
          <Button variant="outline" size="sm" className="rounded-xl" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} />
            Muat ulang
          </Button>
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400">{HINT[kind]}</p>
      </div>

      <div className="flex items-center gap-2 px-1">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{meta.label}</span>
        {!loading ? (
          <span className="rounded-full bg-slate-100 px-1.5 text-[10px] font-bold text-slate-500 dark:bg-white/10">{rows.length}</span>
        ) : null}
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[58px] w-full rounded-xl" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/30 dark:text-slate-400">
          Semua beres — tidak ada yang perlu ditindak di sini.
        </div>
      ) : (
        <div className="space-y-2">{rows}</div>
      )}
    </div>
  );
}

function OrderTile({ order: o }: { order: OpenOrder }) {
  const created = o.created_at ? new Date(o.created_at) : null;
  const valid = created && !Number.isNaN(created.getTime());
  const title = o.customer_name?.trim() || (o.table_label ? `Meja ${o.table_label}` : `Order ${o.order_number || ""}`);
  return (
    <Link
      href={`/admin/kasir/pesanan/${o.id}`}
      prefetch={false}
      className="group flex items-center gap-3 rounded-xl border border-l-4 border-[var(--admin-line-soft)] border-l-blue-500 bg-[var(--admin-surface-soft)] px-3 py-2.5 transition hover:bg-slate-100 dark:hover:bg-slate-900/60"
    >
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold text-slate-950 dark:text-white">
          {title}
          {o.order_number ? <span className="font-normal text-slate-400"> · {o.order_number}</span> : null}
        </div>
        <div className="truncate text-xs text-slate-500 dark:text-slate-400">
          {valid ? `${whenLabel(created!)} · ${relLabel(created!)}` : "-"}
        </div>
      </div>
      <PayPillBadge pay={payPill(o)} />
    </Link>
  );
}

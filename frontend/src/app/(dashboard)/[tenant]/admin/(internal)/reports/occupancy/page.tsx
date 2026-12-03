// Laporan Okupansi — mirror ReportKind.okupansi mobile. Pemakaian resource
// (booking) & meja (POS). Endpoint /reports/utilization →
// { by_resource: {items:[{name,bookings,hours,revenue}]},
//   by_table:   {items:[{label,orders,revenue}]} }.
// Section resource tampil saat bookingEnabled; section meja saat ada POS
// (mirror _OkupansiSection: showResource / showTable).
"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { reportPeriodLabel, type ReportDoc } from "@/lib/report-export";
import { ReportExportButtons } from "../report-export-buttons";
import { useReportPeriod } from "@/lib/report-period";
import { ReportPeriodBar } from "@/components/reports/report-period-bar";
import { ReportHeader, ReportHero } from "../report-shell";

type Row = Record<string, unknown>;

type BookingInsight = {
  summary: {
    total: number; completed: number; active: number; upcoming: number;
    cancelled: number; no_show: number; valid: number; revenue: number;
    avg_value: number; hours_sold: number; avg_duration_hours: number;
    avg_lead_days: number; cancel_rate_pct: number;
  };
  occupancy: {
    open_hours: number; days: number; overall_pct: number; booked_hours: number;
    resources: { name: string; bookings: number; hours: number; revenue: number; pct: number }[];
  };
  heatmap: number[][];
};

const DAY_LABELS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
// Urutan tampil Senin → Minggu.
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-0.5 text-base font-bold text-slate-950 dark:text-white">{value}</div>
      {sub ? <div className="text-[11px] text-slate-500 dark:text-slate-400">{sub}</div> : null}
    </div>
  );
}

function BookingSummaryCard({ data }: { data: BookingInsight }) {
  const s = data.summary;
  const funnel = [
    { label: "Selesai", n: s.completed, cls: "bg-emerald-500" },
    { label: "Berjalan", n: s.active, cls: "bg-sky-500" },
    { label: "Akan datang", n: s.upcoming, cls: "bg-indigo-400" },
    { label: "Batal", n: s.cancelled, cls: "bg-rose-400" },
    { label: "No-show", n: s.no_show, cls: "bg-amber-400" },
  ];
  return (
    <Card className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950">
      <h2 className="text-sm font-semibold text-slate-950 dark:text-white">Ringkasan booking</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Total booking" value={String(s.total)} sub={`${s.valid} terlaksana/terjadwal`} />
        <Stat label="Rata-rata nilai" value={formatIDR(s.avg_value)} sub="per booking" />
        <Stat label="Jam terjual" value={`${s.hours_sold.toLocaleString("id-ID")} jam`} sub={`rata-rata ${s.avg_duration_hours.toLocaleString("id-ID")} jam`} />
        <Stat label="Dipesan" value={`${s.avg_lead_days.toLocaleString("id-ID")} hari`} sub="sebelum main (rata-rata)" />
      </div>
      {s.total > 0 ? (
        <div className="space-y-2">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
            {funnel.map((f) =>
              f.n > 0 ? <div key={f.label} className={f.cls} style={{ width: `${(f.n * 100) / s.total}%` }} /> : null,
            )}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
            {funnel.map((f) => (
              <span key={f.label} className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${f.cls}`} />
                {f.label} <b className="text-slate-900 dark:text-white">{f.n}</b>
              </span>
            ))}
          </div>
          {s.cancel_rate_pct > 0 ? (
            <p className="text-xs text-slate-500">Batal + no-show {s.cancel_rate_pct.toLocaleString("id-ID")}% dari semua booking.</p>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

function OccupancyCard({ data }: { data: BookingInsight }) {
  const o = data.occupancy;
  const rows = [...o.resources].sort((a, b) => b.pct - a.pct || b.hours - a.hours);
  return (
    <Card className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-slate-950">
      <div className="border-b border-slate-100 px-4 py-3 dark:border-white/10">
        <h2 className="text-sm font-semibold text-slate-950 dark:text-white">Tingkat terisi per resource</h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Jam terpakai dibanding jam buka ({o.open_hours.toLocaleString("id-ID")} jam dalam {o.days} hari, per resource).
        </p>
      </div>
      <div className="divide-y divide-slate-100 dark:divide-white/10">
        {rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-slate-500">Belum ada resource.</p>
        ) : (
          rows.map((r) => (
            <div key={r.name} className="px-4 py-3">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate font-medium text-slate-900 dark:text-white">{r.name}</span>
                <span className="shrink-0 font-bold tabular-nums text-slate-950 dark:text-white">{r.pct.toLocaleString("id-ID")}%</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                <div
                  className={r.pct >= 60 ? "h-full bg-emerald-500" : r.pct >= 25 ? "h-full bg-sky-500" : "h-full bg-amber-400"}
                  style={{ width: `${Math.min(r.pct, 100)}%` }}
                />
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {r.bookings} booking · {r.hours.toLocaleString("id-ID")} jam · {formatIDR(r.revenue)}
              </div>
            </div>
          ))
        )}
      </div>
    </Card>
  );
}

function HeatmapCard({ data }: { data: BookingInsight }) {
  const grid = data.heatmap || [];
  let max = 0;
  let minH = 24;
  let maxH = -1;
  grid.forEach((row) =>
    (row || []).forEach((n, h) => {
      if (n > 0) {
        max = Math.max(max, n);
        minH = Math.min(minH, h);
        maxH = Math.max(maxH, h);
      }
    }),
  );
  if (max === 0) return null;
  const hours = Array.from({ length: maxH - minH + 1 }, (_, i) => minH + i);
  let peak = { d: 0, h: 0, n: 0 };
  grid.forEach((row, d) => (row || []).forEach((n, h) => { if (n > peak.n) peak = { d, h, n }; }));
  return (
    <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950">
      <h2 className="text-sm font-semibold text-slate-950 dark:text-white">Jam ramai</h2>
      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
        Jam main yang terisi booking per hari. Paling ramai: {DAY_LABELS[peak.d]} {String(peak.h).padStart(2, "0")}.00.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="border-separate border-spacing-0.5 text-[10px] text-slate-500">
          <thead>
            <tr>
              <th />
              {hours.map((h) => (
                <th key={h} className="w-7 font-medium">{String(h).padStart(2, "0")}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAY_ORDER.map((d) => (
              <tr key={d}>
                <td className="pr-1.5 font-medium">{DAY_LABELS[d]}</td>
                {hours.map((h) => {
                  const n = grid[d]?.[h] || 0;
                  return (
                    <td
                      key={h}
                      title={`${DAY_LABELS[d]} ${String(h).padStart(2, "0")}.00 — ${n} jam terisi`}
                      className="h-6 w-7 rounded bg-slate-100 dark:bg-white/[0.06]"
                      style={n > 0 ? { backgroundColor: `rgba(37, 99, 235, ${0.15 + (0.85 * n) / max})` } : undefined}
                    />
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const formatIDR = (value?: number) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;


function UtilizationTable({
  title,
  description,
  columns,
  rows,
  loading,
}: {
  title: string;
  description: string;
  columns: { key: string; label: string; money?: boolean }[];
  rows: Row[];
  loading: boolean;
}) {
  return (
    <Card className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-slate-950">
      <div className="border-b border-slate-100 px-4 py-3 dark:border-white/10">
        <h2 className="text-sm font-semibold text-slate-950 dark:text-white">{title}</h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{description}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-[0.14em] text-slate-400 dark:bg-white/[0.03]">
            <tr>
              {columns.map((col) => (
                <th key={col.key} className="px-4 py-3 font-semibold">
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/10">
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={columns.length} className="px-4 py-3">
                    <Skeleton className="h-5 w-full" />
                  </td>
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-8 text-center text-slate-500">
                  Belum ada data untuk periode ini.
                </td>
              </tr>
            ) : (
              rows.map((row, i) => (
                <tr key={i} className="text-slate-700 dark:text-slate-200">
                  {columns.map((col) => (
                    <td key={col.key} className="whitespace-nowrap px-4 py-3">
                      {col.money
                        ? formatIDR(Number(row[col.key] || 0))
                        : String(row[col.key] ?? "-")}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default function OccupancyReportPage() {
  const { appMode, kasirEnabled } = useAdminSession();
  const showResource = appMode !== "pos_only";
  const showTable = appMode !== "booking_only" || kasirEnabled;

  const period = useReportPeriod();
  const range = period.range;
  const [byResource, setByResource] = useState<Row[]>([]);
  const [byTable, setByTable] = useState<Row[]>([]);
  const [insight, setInsight] = useState<BookingInsight | null>(null);
  const [loading, setLoading] = useState(true);
  const [, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setRefreshing(true);
      const params = { from: range.from, to: range.to };
      const [res, ins] = await Promise.all([
        api.get("/reports/utilization", { params }),
        showResource
          ? api.get("/reports/booking-insight", { params }).catch(() => null)
          : Promise.resolve(null),
      ]);
      setInsight(ins?.data?.summary ? (ins.data as BookingInsight) : null);
      const data = res.data || {};
      setByResource(Array.isArray(data.by_resource?.items) ? data.by_resource.items : []);
      setByTable(Array.isArray(data.by_table?.items) ? data.by_table.items : []);
    } catch {
      toast.error("Gagal memuat laporan okupansi");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [range.from, range.to, showResource]);

  useEffect(() => {
    void load();
  }, [load]);


  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <ReportHeader
        title="Okupansi"
        actions={
          <ReportExportButtons
            disabled={loading}
            buildDoc={(): ReportDoc => ({
              sectionLabel: "Okupansi",
              periodLabel: reportPeriodLabel(range.from, range.to),
              tables: [
                {
                  title: "Okupansi Resource",
                  columns: [{ label: "Resource" }, { label: "Booking", numeric: true }, { label: "Jam", numeric: true }, { label: "Omzet", numeric: true, money: true }],
                  rows: byResource.map((r) => [String(r.name ?? ""), Number(r.bookings || 0), Number(r.hours || 0), Number(r.revenue || 0)]),
                },
                {
                  title: "Okupansi Meja",
                  columns: [{ label: "Meja" }, { label: "Order", numeric: true }, { label: "Omzet", numeric: true, money: true }],
                  rows: byTable.map((r) => [String(r.label ?? ""), Number(r.orders || 0), Number(r.revenue || 0)]),
                },
              ],
            })}
          />
        }
      />
      <ReportPeriodBar period={period} />
      {/* Hero: total pemakaian (mirror _DetailHero okupansi mobile) */}
      <ReportHero
        caption={showResource && insight ? "Rata-rata terisi" : "Okupansi"}
        value={
          showResource && insight
            ? `${insight.occupancy.overall_pct.toLocaleString("id-ID")}%`
            : showResource
            ? `${byResource.reduce((t, r) => t + Number(r.hours || 0), 0).toLocaleString("id-ID")} jam`
            : `${byTable.reduce((t, r) => t + Number(r.orders || 0), 0)} order`
        }
        sub={
          showResource && insight
            ? `${insight.occupancy.booked_hours.toLocaleString("id-ID")} jam terpakai dari ${(insight.occupancy.open_hours * insight.occupancy.resources.length).toLocaleString("id-ID")} jam buka · ${insight.summary.valid} booking`
            : showResource
            ? `${byResource.reduce((t, r) => t + Number(r.bookings || 0), 0)} booking di ${byResource.length} resource`
            : `${byTable.length} meja terpakai`
        }
        loading={loading}
      />

      {showResource && insight ? (
        <>
          <BookingSummaryCard data={insight} />
          <OccupancyCard data={insight} />
          <HeatmapCard data={insight} />
        </>
      ) : null}

      {showResource && !insight ? (
        <UtilizationTable
          title="Pemakaian resource"
          description="Booking per unit — jumlah booking, total jam, dan pendapatan."
          columns={[
            { key: "name", label: "Resource" },
            { key: "bookings", label: "Booking" },
            { key: "hours", label: "Jam" },
            { key: "revenue", label: "Pendapatan", money: true },
          ]}
          rows={byResource}
          loading={loading}
        />
      ) : null}

      {showTable ? (
        <UtilizationTable
          title="Pemakaian meja"
          description="Pesanan per meja — jumlah pesanan dan pendapatan."
          columns={[
            { key: "label", label: "Meja" },
            { key: "orders", label: "Pesanan" },
            { key: "revenue", label: "Pendapatan", money: true },
          ]}
          rows={byTable}
          loading={loading}
        />
      ) : null}
    </div>
  );
}

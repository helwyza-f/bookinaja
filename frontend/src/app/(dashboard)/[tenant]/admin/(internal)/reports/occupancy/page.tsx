// Laporan Okupansi — mirror ReportKind.okupansi mobile. Pemakaian resource
// (booking) & meja (POS). Endpoint /reports/utilization →
// { by_resource: {items:[{name,bookings,hours,revenue}]},
//   by_table:   {items:[{label,orders,revenue}]} }.
// Section resource tampil saat bookingEnabled; section meja saat ada POS
// (mirror _OkupansiSection: showResource / showTable).
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCcw } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminSession } from "@/components/dashboard/admin-session-context";

type Row = Record<string, unknown>;

const formatIDR = (value?: number) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
function monthRange() {
  const now = new Date();
  return { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoDate(now) };
}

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

  const [range, setRange] = useState(monthRange);
  const [byResource, setByResource] = useState<Row[]>([]);
  const [byTable, setByTable] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setRefreshing(true);
      const res = await api.get("/reports/utilization", {
        params: { from: range.from, to: range.to },
      });
      const data = res.data || {};
      setByResource(Array.isArray(data.by_resource?.items) ? data.by_resource.items : []);
      setByTable(Array.isArray(data.by_table?.items) ? data.by_table.items : []);
    } catch {
      toast.error("Gagal memuat laporan okupansi");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const subtitle = useMemo(() => {
    if (showResource && showTable) return "Pemakaian resource & meja pada periode ini.";
    if (showResource) return "Pemakaian resource pada periode ini.";
    return "Pemakaian meja pada periode ini.";
  }, [showResource, showTable]);

  return (
    <div className="space-y-4 p-4 md:p-6">
      <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-slate-950 md:flex-row md:items-end md:justify-between">
        <div>
          <Button asChild variant="ghost" className="-ml-3 mb-2 gap-2 rounded-xl">
            <Link href="/admin/reports">
              <ArrowLeft className="h-4 w-4" />
              Laporan
            </Link>
          </Button>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
            Laporan
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
            Okupansi
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500 dark:text-slate-400">
            {subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            value={range.from}
            onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
            className="rounded-xl"
          />
          <span className="text-sm text-slate-400">—</span>
          <Input
            type="date"
            value={range.to}
            onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
            className="rounded-xl"
          />
          <Button variant="outline" className="gap-2 rounded-xl" disabled={refreshing} onClick={load}>
            <RefreshCcw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            Muat ulang
          </Button>
        </div>
      </header>

      {showResource ? (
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

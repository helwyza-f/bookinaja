// Laporan Okupansi — mirror ReportKind.okupansi mobile. Pemakaian resource
// (booking) & meja (POS). Endpoint /reports/utilization →
// { by_resource: {items:[{name,bookings,hours,revenue}]},
//   by_table:   {items:[{label,orders,revenue}]} }.
// Section resource tampil saat bookingEnabled; section meja saat ada POS
// (mirror _OkupansiSection: showResource / showTable).
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { reportPeriodLabel, type ReportDoc } from "@/lib/report-export";
import { ReportExportButtons } from "../report-export-buttons";
import { useReportPeriod } from "@/lib/report-period";
import { ReportPeriodBar } from "@/components/reports/report-period-bar";

type Row = Record<string, unknown>;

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
  const [loading, setLoading] = useState(true);
  const [, setRefreshing] = useState(false);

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
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-6">
      <Button asChild variant="ghost" className="-ml-2 gap-2 rounded-xl text-slate-500">
        <Link href="/admin/reports">
          <ArrowLeft className="h-4 w-4" />
          Laporan
        </Link>
      </Button>
      <div className="rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-5 shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold tracking-tight text-white">Okupansi</h1>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-white/70">{subtitle}</p>
          </div>
          <ReportExportButtons
            tone="dark"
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
        </div>
      </div>
      <ReportPeriodBar period={period} />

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

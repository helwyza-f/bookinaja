// Laporan Laba rugi — mirror ReportKind.labarugi mobile. Dihitung dari dua
// ringkasan yang sudah ada: /reports/revenue (omzet & diterima) dan
// /reports/expenses (pengeluaran) untuk periode terpilih. Laba = omzet -
// pengeluaran. Tak perlu endpoint baru.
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
import { cn } from "@/lib/utils";

const formatIDR = (value?: number) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

function monthRange() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  return { from: isoDate(start), to: isoDate(now) };
}

export default function ProfitLossReportPage() {
  const [range, setRange] = useState(monthRange);
  const [revenue, setRevenue] = useState({ total: 0, paid: 0 });
  const [expense, setExpense] = useState({ total: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setRefreshing(true);
      const params = { from: range.from, to: range.to, page: 1, page_size: 1 };
      const [rev, exp] = await Promise.all([
        api.get("/reports/revenue", { params }),
        api.get("/reports/expenses", { params }),
      ]);
      const rs = rev.data?.summary || {};
      const es = exp.data?.summary || {};
      setRevenue({ total: Number(rs.total || 0), paid: Number(rs.paid || 0) });
      setExpense({ total: Number(es.total || 0) });
    } catch {
      toast.error("Gagal memuat laporan laba rugi");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const profit = useMemo(() => revenue.total - expense.total, [revenue.total, expense.total]);
  const margin = useMemo(
    () => (revenue.total > 0 ? Math.round((profit / revenue.total) * 100) : 0),
    [profit, revenue.total],
  );
  const positive = profit >= 0;

  const stats = [
    { label: "Pendapatan (omzet)", value: formatIDR(revenue.total) },
    { label: "Sudah diterima", value: formatIDR(revenue.paid) },
    { label: "Pengeluaran", value: formatIDR(expense.total) },
  ];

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
            Laba rugi
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500 dark:text-slate-400">
            Ringkasan omzet dikurangi pengeluaran untuk periode terpilih.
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

      <Card
        className={cn(
          "rounded-2xl border p-5 shadow-sm",
          positive
            ? "border-emerald-200 bg-emerald-50 dark:border-emerald-500/20 dark:bg-emerald-500/10"
            : "border-rose-200 bg-rose-50 dark:border-rose-500/20 dark:bg-rose-500/10",
        )}
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
          {positive ? "Laba" : "Rugi"} periode ini
        </p>
        {loading ? (
          <Skeleton className="mt-3 h-9 w-56" />
        ) : (
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <p
              className={cn(
                "text-3xl font-semibold",
                positive
                  ? "text-emerald-700 dark:text-emerald-300"
                  : "text-rose-700 dark:text-rose-300",
              )}
            >
              {formatIDR(profit)}
            </p>
            <p className="pb-1 text-sm text-slate-600 dark:text-slate-300">margin {margin}%</p>
          </div>
        )}
      </Card>

      <section className="grid gap-3 md:grid-cols-3">
        {stats.map((stat) => (
          <Card
            key={stat.label}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
              {stat.label}
            </p>
            {loading ? (
              <Skeleton className="mt-3 h-7 w-32" />
            ) : (
              <p className="mt-3 text-2xl font-semibold text-slate-950 dark:text-white">
                {stat.value}
              </p>
            )}
          </Card>
        ))}
      </section>

      <p className="px-1 text-xs text-slate-400">
        Laba dihitung berbasis omzet (akrual). Untuk basis kas, bandingkan
        &quot;Sudah diterima&quot; dengan pengeluaran.
      </p>
    </div>
  );
}

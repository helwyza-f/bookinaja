// Laporan Piutang (umur piutang) — mirror ReportKind.piutang mobile. Agregat
// posisi SAAT INI (bukan per periode): jumlah nota & total sisa per bucket umur
// 0-7 / 8-30 / >30 hari. Endpoint /reports/aging → { items: [{bucket, count,
// amount}] }.
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCcw } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

type AgingRow = { bucket?: string; count?: number; amount?: number };

const BUCKETS: { key: string; label: string; hint: string }[] = [
  { key: "0_7", label: "0–7 hari", hint: "Baru / masih wajar" },
  { key: "8_30", label: "8–30 hari", hint: "Perlu ditagih" },
  { key: "30_plus", label: ">30 hari", hint: "Berisiko macet" },
];

const formatIDR = (value?: number) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

export default function ReceivablesReportPage() {
  const [rows, setRows] = useState<AgingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setRefreshing(true);
      const res = await api.get("/reports/aging");
      const items = Array.isArray(res.data?.items) ? (res.data.items as AgingRow[]) : [];
      setRows(items);
    } catch {
      toast.error("Gagal memuat laporan piutang");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const byBucket = useMemo(() => {
    const map = new Map<string, AgingRow>();
    for (const row of rows) map.set(String(row.bucket || ""), row);
    return map;
  }, [rows]);

  const totals = useMemo(() => {
    const count = rows.reduce((sum, row) => sum + Number(row.count || 0), 0);
    const amount = rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    return { count, amount };
  }, [rows]);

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
            Piutang (belum lunas)
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500 dark:text-slate-400">
            Umur sisa tagihan saat ini, dikelompokkan per rentang hari sejak nota
            dibuat. Semakin tua, semakin berisiko.
          </p>
        </div>
        <Button variant="outline" className="gap-2 rounded-xl" disabled={refreshing} onClick={load}>
          <RefreshCcw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
          Muat ulang
        </Button>
      </header>

      <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
          Total piutang
        </p>
        {loading ? (
          <Skeleton className="mt-3 h-8 w-48" />
        ) : (
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <p className="text-3xl font-semibold text-slate-950 dark:text-white">
              {formatIDR(totals.amount)}
            </p>
            <p className="pb-1 text-sm text-slate-500 dark:text-slate-400">
              {totals.count} nota belum lunas
            </p>
          </div>
        )}
      </Card>

      <section className="grid gap-3 md:grid-cols-3">
        {BUCKETS.map((bucket) => {
          const row = byBucket.get(bucket.key);
          const amount = Number(row?.amount || 0);
          const count = Number(row?.count || 0);
          return (
            <Card
              key={bucket.key}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-slate-950 dark:text-white">
                  {bucket.label}
                </p>
                <span className="text-[11px] text-slate-400">{count} nota</span>
              </div>
              {loading ? (
                <Skeleton className="mt-3 h-7 w-28" />
              ) : (
                <p className="mt-2 text-2xl font-semibold text-slate-950 dark:text-white">
                  {formatIDR(amount)}
                </p>
              )}
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{bucket.hint}</p>
            </Card>
          );
        })}
      </section>
    </div>
  );
}

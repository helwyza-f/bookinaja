// Laporan Piutang (umur piutang) - mirror ReportKind.piutang mobile. Agregat
// posisi SAAT INI (bukan per periode): jumlah nota & total sisa per bucket umur
// 0-7 / 8-30 / >30 hari. Endpoint /reports/aging → { items: [{bucket, count,
// amount}] }. Daftar per pelanggan (+ tagih via WA) dari /reports/receivables-customers.
// Klik pelanggan → receivables/customer (drill: semua nota belum lunasnya,
// bisa difilter & diurutkan).
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";
import api from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { reportAsOfLabel, reportDateCell, type ReportDoc } from "@/lib/report-export";
import { ReportExportButtons } from "../report-export-buttons";
import { ReportAsOf, ReportHeader, ReportHero, ReportSection } from "../report-shell";

type AgingRow = { bucket?: string; count?: number; amount?: number };
type CustomerDebt = {
  customer_id?: string;
  customer?: string;
  phone?: string;
  count?: number;
  amount?: number;
  dp_amount?: number;
  oldest?: string;
};

function daysSince(iso?: string): number {
  const t = new Date(String(iso || "")).getTime();
  return Number.isNaN(t) ? 0 : Math.max(0, Math.floor((Date.now() - t) / 86_400_000));
}

const BUCKETS: { key: string; label: string; dot: string }[] = [
  { key: "0_7", label: "0–7 hari", dot: "bg-emerald-500" },
  { key: "8_30", label: "8–30 hari", dot: "bg-amber-500" },
  { key: "30_plus", label: ">30 hari", dot: "bg-rose-500" },
];

const formatIDR = (value?: number) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

export default function ReceivablesReportPage() {
  const [rows, setRows] = useState<AgingRow[]>([]);
  const [debts, setDebts] = useState<CustomerDebt[]>([]);
  const [loading, setLoading] = useState(true);
  const [, setRefreshing] = useState(false);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"size" | "age">("size");
  const [overdue, setOverdue] = useState(false);

  const load = useCallback(async () => {
    try {
      setRefreshing(true);
      const [res, cust] = await Promise.all([
        api.get("/reports/aging"),
        api.get("/reports/receivables-customers").catch(() => ({ data: { items: [] } })),
      ]);
      const items = Array.isArray(res.data?.items) ? (res.data.items as AgingRow[]) : [];
      setRows(items);
      setDebts(Array.isArray(cust.data?.items) ? (cust.data.items as CustomerDebt[]) : []);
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

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = debts.filter(
      (d) =>
        (!needle || String(d.customer || "").toLowerCase().includes(needle) || String(d.phone || "").includes(needle)) &&
        (!overdue || daysSince(d.oldest) > 30),
    );
    const t = (d: CustomerDebt) => new Date(String(d.oldest || "")).getTime() || Infinity;
    return list.sort((a, b) => (sort === "age" ? t(a) - t(b) : Number(b.amount || 0) - Number(a.amount || 0)));
  }, [debts, q, sort, overdue]);

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <ReportHeader
        title="Piutang"
        actions={<ReportExportButtons disabled={loading} buildDoc={() => receivablesDoc(byBucket, debts)} />}
      />
      <ReportAsOf />
      <ReportHero
        caption="Total piutang"
        value={formatIDR(totals.amount)}
        sub={`${totals.count} nota belum lunas${
          debts.some((d) => Number(d.dp_amount || 0) > 0)
            ? ` · DP belum dilunasi ${formatIDR(debts.reduce((s, d) => s + Number(d.dp_amount || 0), 0))}`
            : ""
        }`}
        loading={loading}
      />

      <ReportSection label="Umur piutang">
        {/* Satu kartu: bar proporsi + 3 baris (= mobile). */}
        <Card className="rounded-2xl border border-slate-200 bg-white px-4 pb-1.5 pt-4 shadow-sm dark:border-white/10 dark:bg-slate-950">
          {loading ? (
            <Skeleton className="h-28 w-full" />
          ) : (
            <>
              <div className="flex h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                {BUCKETS.map((b) => {
                  const amt = Number(byBucket.get(b.key)?.amount || 0);
                  return amt > 0 && totals.amount > 0 ? (
                    <div key={b.key} className={b.dot} style={{ width: `${(amt / totals.amount) * 100}%` }} />
                  ) : null;
                })}
              </div>
              <div className="mt-2">
                {BUCKETS.map((b) => {
                  const row = byBucket.get(b.key);
                  const amount = Number(row?.amount || 0);
                  return (
                    <div key={b.key} className="flex items-center gap-2 py-2 text-sm">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${b.dot}`} />
                      <span className="text-slate-700 dark:text-slate-200">{b.label}</span>
                      <span className="text-xs text-slate-400">· {Number(row?.count || 0)} nota</span>
                      <span className={`ml-auto font-semibold ${amount === 0 ? "text-slate-400" : "text-slate-900 dark:text-white"}`}>
                        {formatIDR(amount)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Card>
      </ReportSection>

      {/* Per pelanggan - cari + urut Terbesar/Terlama (= mobile). Tagih WA di detail. */}
      {!loading && debts.length > 0 ? (
        <ReportSection label="Per pelanggan" count={debts.length}>
          <div className="mb-2 flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama / nomor…" className="h-10 rounded-xl pl-9" />
            </div>
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Urutkan & filter"
                  className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
                    sort === "age" || overdue
                      ? "border-blue-600 bg-blue-50 text-blue-600 dark:bg-blue-500/10"
                      : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950"
                  }`}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  {(sort === "age" || overdue) ? <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-blue-600 ring-2 ring-white dark:ring-slate-950" /> : null}
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-56 p-1.5">
                {[
                  { head: "Urutkan", opts: [["Sisa terbesar", sort === "size", () => setSort("size")], ["Nota terlama", sort === "age", () => setSort("age")]] },
                  { head: "Tampilkan", opts: [["Semua pelanggan", !overdue, () => setOverdue(false)], ["Lewat 30 hari", overdue, () => setOverdue(true)]] },
                ].map((g) => (
                  <div key={g.head} className="py-1">
                    <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{g.head}</p>
                    {g.opts.map(([label, on, act]) => (
                      <button
                        key={label as string}
                        type="button"
                        onClick={act as () => void}
                        className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-sm transition ${on ? "bg-blue-50 font-semibold text-blue-600 dark:bg-blue-500/10 dark:text-blue-300" : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/5"}`}
                      >
                        {label as string}
                        {on ? <Check className="h-4 w-4 text-blue-600" /> : null}
                      </button>
                    ))}
                  </div>
                ))}
              </PopoverContent>
            </Popover>
          </div>
          {shown.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">Tidak ada yang cocok</p>
          ) : (
            <Card className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 shadow-sm dark:divide-white/10 dark:border-white/10 dark:bg-slate-950">
              {shown.map((d, i) => {
                const amount = Number(d.amount || 0);
                const dp = Number(d.dp_amount || 0);
                const age = daysSince(d.oldest);
                return (
                  <Link
                    key={d.customer_id || i}
                    href={`/admin/reports/receivables/customer?id=${encodeURIComponent(d.customer_id || "")}&name=${encodeURIComponent(d.customer || "")}`}
                    prefetch={false}
                    className="-mx-4 flex items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{d.customer || "-"}</p>
                      <p className="text-xs text-slate-500">
                        {d.count} nota · {age === 0 ? "hari ini" : `${age} hari`}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={`text-sm font-bold ${age > 30 ? "text-rose-600" : "text-slate-900 dark:text-white"}`}>{formatIDR(amount)}</p>
                      {dp > 0 ? <p className="text-xs text-slate-500">DP {formatIDR(dp)}</p> : null}
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />
                  </Link>
                );
              })}
            </Card>
          )}
        </ReportSection>
      ) : null}

    </div>
  );
}

// Dokumen export Piutang - posisi saat ini (bukan per periode); tabel sama dgn
// export mobile: umur piutang & per pelanggan (rincian nota ada di drill pelanggan).
async function receivablesDoc(byBucket: Map<string, AgingRow>, debts: CustomerDebt[]): Promise<ReportDoc> {
  const money = { numeric: true, money: true };
  return {
    sectionLabel: "Piutang",
    periodLabel: reportAsOfLabel(),
    tables: [
      {
        title: "Umur Piutang",
        columns: [{ label: "Umur" }, { label: "Nota", numeric: true }, { label: "Sisa", ...money }],
        rows: BUCKETS.map((b) => [b.label, Number(byBucket.get(b.key)?.count || 0), Number(byBucket.get(b.key)?.amount || 0)]),
      },
      {
        title: "Per Pelanggan",
        columns: [
          { label: "Pelanggan" }, { label: "Telepon" }, { label: "Nota", numeric: true },
          { label: "Sisa", ...money }, { label: "Sisa DP", ...money }, { label: "Nota tertua" },
        ],
        rows: debts.map((d) => [d.customer || "-", d.phone || "", Number(d.count || 0), Number(d.amount || 0), Number(d.dp_amount || 0), reportDateCell(d.oldest)]),
      },
    ],
  };
}

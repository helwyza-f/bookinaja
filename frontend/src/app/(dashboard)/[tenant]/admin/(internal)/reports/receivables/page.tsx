// Laporan Piutang (umur piutang) — mirror ReportKind.piutang mobile. Agregat
// posisi SAAT INI (bukan per periode): jumlah nota & total sisa per bucket umur
// 0-7 / 8-30 / >30 hari. Endpoint /reports/aging → { items: [{bucket, count,
// amount}] }. Daftar per pelanggan (+ tagih via WA) dari /reports/receivables-customers.
// Klik pelanggan → receivables/customer (drill: semua nota belum lunasnya,
// bisa difilter & diurutkan).
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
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

// 08xx / +62xx / 62xx → 62xx (format wa.me). "" bila tak valid.
function waNumber(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("0")) d = `62${d.slice(1)}`;
  else if (d.startsWith("8")) d = `62${d}`;
  return d.length >= 10 ? d : "";
}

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

      {/* Per pelanggan — urut sisa terbesar, dengan tombol tagih via WA. */}
      {!loading && debts.length > 0 ? (
        <ReportSection label="Per pelanggan" count={debts.length}>
          <Card className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 shadow-sm dark:divide-white/10 dark:border-white/10 dark:bg-slate-950">
            {debts.map((d, i) => {
              const amount = Number(d.amount || 0);
              const age = daysSince(d.oldest);
              const wa = waNumber(String(d.phone || ""));
              const msg = `Halo ${d.customer || ""}, kami ingin mengingatkan sisa tagihan Anda sebesar ${formatIDR(amount)}${Number(d.count || 0) > 1 ? ` (${d.count} nota)` : ""}. Terima kasih.`;
              return (
                <div key={d.customer_id || i} className="flex items-center gap-2">
                  <Link
                    href={`/admin/reports/receivables/customer?id=${encodeURIComponent(d.customer_id || "")}&name=${encodeURIComponent(d.customer || "")}`}
                    prefetch={false}
                    className="-ml-4 flex min-w-0 flex-1 items-center justify-between gap-3 py-3 pl-4 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{d.customer || "-"}</p>
                      <p className="text-xs text-slate-500">
                        {d.count} nota · {age === 0 ? "hari ini" : `tertua ${age} hari`}
                        {Number(d.dp_amount || 0) > 0 ? ` · sisa DP ${formatIDR(Number(d.dp_amount))}` : ""}
                        {d.phone ? ` · ${d.phone}` : ""}
                      </p>
                    </div>
                    <span className={age > 30 ? "shrink-0 text-sm font-bold text-rose-600" : "shrink-0 text-sm font-bold text-slate-900 dark:text-white"}>
                      {formatIDR(amount)}
                    </span>
                  </Link>
                  {wa ? (
                    <Button asChild size="sm" variant="outline" className="h-8 shrink-0 gap-1.5 rounded-lg border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/30 dark:text-emerald-300">
                      <a href={`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer">
                        <MessageCircle className="h-3.5 w-3.5" />
                        Tagih
                      </a>
                    </Button>
                  ) : null}
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />
                </div>
              );
            })}
          </Card>
        </ReportSection>
      ) : null}

    </div>
  );
}

// Dokumen export Piutang — posisi saat ini (bukan per periode); tabel sama dgn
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

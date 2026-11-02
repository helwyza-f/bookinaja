// Laporan Piutang (umur piutang) — mirror ReportKind.piutang mobile. Agregat
// posisi SAAT INI (bukan per periode): jumlah nota & total sisa per bucket umur
// 0-7 / 8-30 / >30 hari. Endpoint /reports/aging → { items: [{bucket, count,
// amount}] }. Daftar per pelanggan (+ tagih via WA) dari /reports/receivables-customers.
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { reportAsOfLabel, reportDateCell, reportPayLabel, type ReportDoc } from "@/lib/report-export";
import { ReportExportButtons } from "../report-export-buttons";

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

const BUCKETS: { key: string; label: string; hint: string }[] = [
  { key: "0_7", label: "0–7 hari", hint: "Baru / masih wajar" },
  { key: "8_30", label: "8–30 hari", hint: "Perlu ditagih" },
  { key: "30_plus", label: ">30 hari", hint: "Berisiko macet" },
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
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-6">
      <Button asChild variant="ghost" className="-ml-2 gap-2 rounded-xl text-slate-500">
        <Link href="/admin/reports">
          <ArrowLeft className="h-4 w-4" />
          Laporan
        </Link>
      </Button>

      {/* Hero gradient biru brand dengan total piutang sebagai angka utama */}
      <div className="rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-5 shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-xl font-extrabold tracking-tight text-white">Piutang (belum lunas)</h1>
          <ReportExportButtons tone="dark" disabled={loading} buildDoc={() => receivablesDoc(byBucket, debts)} />
        </div>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-white/70">
          Umur sisa tagihan saat ini, dikelompokkan per rentang hari sejak nota dibuat.
          Semakin tua, semakin berisiko.
        </p>
        {loading ? (
          <Skeleton className="mt-4 h-9 w-48 bg-white/20" />
        ) : (
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <p className="text-3xl font-extrabold text-white">{formatIDR(totals.amount)}</p>
            <p className="pb-1 text-sm text-white/70">{totals.count} nota belum lunas</p>
            {debts.some((d) => Number(d.dp_amount || 0) > 0) ? (
              <p className="pb-1 text-sm text-white/70">
                · DP belum dilunasi {formatIDR(debts.reduce((s, d) => s + Number(d.dp_amount || 0), 0))}
              </p>
            ) : null}
          </div>
        )}
      </div>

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

      {/* Per pelanggan — urut sisa terbesar, dengan tombol tagih via WA. */}
      {!loading && debts.length > 0 ? (
        <section className="space-y-2">
          <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
            Per pelanggan
          </h2>
          <Card className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 shadow-sm dark:divide-white/10 dark:border-white/10 dark:bg-slate-950">
            {debts.map((d, i) => {
              const amount = Number(d.amount || 0);
              const age = daysSince(d.oldest);
              const wa = waNumber(String(d.phone || ""));
              const msg = `Halo ${d.customer || ""}, kami ingin mengingatkan sisa tagihan Anda sebesar ${formatIDR(amount)}${Number(d.count || 0) > 1 ? ` (${d.count} nota)` : ""}. Terima kasih.`;
              return (
                <div key={d.customer_id || i} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{d.customer || "-"}</p>
                    <p className="text-xs text-slate-500">
                      {d.count} nota · tertua {age} hari
                      {Number(d.dp_amount || 0) > 0 ? ` · sisa DP ${formatIDR(Number(d.dp_amount))}` : ""}
                      {d.phone ? ` · ${d.phone}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={age > 30 ? "text-sm font-bold text-rose-600" : "text-sm font-bold text-slate-900 dark:text-white"}>
                      {formatIDR(amount)}
                    </span>
                    {wa ? (
                      <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 rounded-lg border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/30 dark:text-emerald-300">
                        <a href={`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer">
                          <MessageCircle className="h-3.5 w-3.5" />
                          Tagih
                        </a>
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </Card>
        </section>
      ) : null}
    </div>
  );
}

// Dokumen export Piutang — posisi saat ini (bukan per periode); tabel sama dgn
// export mobile: umur piutang, per pelanggan, daftar nota belum lunas.
async function receivablesDoc(byBucket: Map<string, AgingRow>, debts: CustomerDebt[]): Promise<ReportDoc> {
  const money = { numeric: true, money: true };
  const unpaid: Record<string, unknown>[] = [];
  for (let page = 1; page <= 20; page++) {
    const res = await api.get("/reports/revenue", { params: { page, page_size: 500 } });
    const items = (Array.isArray(res.data?.items) ? res.data.items : []) as Record<string, unknown>[];
    unpaid.push(...items.filter((r) => Number(r.sisa || 0) > 0));
    if (items.length < 500) break;
  }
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
      {
        title: "Nota Belum Lunas",
        columns: [
          { label: "Tanggal" }, { label: "Kanal" }, { label: "Ref" }, { label: "Pelanggan" }, { label: "Status" },
          { label: "Total", ...money }, { label: "Dibayar", ...money }, { label: "Sisa", ...money },
        ],
        rows: unpaid.map((r) => [
          reportDateCell(r.tanggal), String(r.tipe) === "pos" ? "Kasir" : "Booking", String(r.ref ?? ""), String(r.customer ?? ""),
          reportPayLabel(r.status_bayar), Number(r.total || 0), Number(r.paid || 0), Number(r.sisa || 0),
        ]),
      },
    ],
  };
}

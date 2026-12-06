"use client";

// Laporan Uang Masuk - paritas ReportKind.cashIn mobile. Semua pembayaran yang
// benar-benar DITERIMA, per TANGGAL BAYAR (beda dgn Laporan Penjualan yang per
// tanggal jadwal). DP hari ini utk booking minggu depan masuk di sini hari ini.
// Sumber: /reports/cash-in → { items, total, summary: { total, entries,
// booking_total, pos_total, future_total, by_method[] } }.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import api from "@/lib/api";
import { ReportChannelFilter, useReportChannel } from "@/components/reports/report-channel";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { reportDateCell, reportPeriodLabel, type ReportDoc } from "@/lib/report-export";
import { useReportPeriod } from "@/lib/report-period";
import { ReportPeriodBar } from "@/components/reports/report-period-bar";
import { ReportExportButtons } from "../report-export-buttons";
import { ReportHeader, ReportHero, ReportSection } from "../report-shell";

const formatIDR = (value?: number) => `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;
const num = (v: unknown): number => Number(v || 0);

type Method = { code: string; label: string; amount: number; count: number };
type Row = {
  id: string;
  entityId: string;
  isPos: boolean;
  ref: string;
  customer: string;
  method: string;
  amount: number;
  date: string;
  schedule: string;
  scope: string;
};
type Summary = { total: number; entries: number; booking: number; pos: number; future: number };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]} · ${two(d.getHours())}:${two(d.getMinutes())}`;
}
function fmtDay(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
function cashInScopeLabel(scope: string, isPos: boolean): string {
  if (isPos) return "Kasir";
  return scope === "deposit" ? "DP booking" : "Pelunasan booking";
}

export default function CashInReportPage() {
  const period = useReportPeriod();
  const range = period.range;
  const [loading, setLoading] = useState(true);
  // Kanal (Semua/Booking/Kasir). Terfilter ke satu kanal → kartu pemecah
  // booking/kasir disembunyikan (backend sudah memfilter datanya).
  const ch = useReportChannel();
  const cashierOnly = ch.channel !== "all";
  const [summary, setSummary] = useState<Summary>({ total: 0, entries: 0, booking: 0, pos: 0, future: 0 });
  const [methods, setMethods] = useState<Method[]>([]);
  const [rows, setRows] = useState<Row[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/reports/cash-in", {
        params: { from: range.from, to: range.to, page: 1, page_size: 200, ...ch.params },
      });
      const s = res.data?.summary || {};
      setSummary({
        total: num(s.total),
        entries: num(s.entries),
        booking: num(s.booking_total),
        pos: num(s.pos_total),
        future: num(s.future_total),
      });
      setMethods(
        (Array.isArray(s.by_method) ? s.by_method : []).map((m: Record<string, unknown>) => ({
          code: String(m.code ?? ""),
          label: String(m.label ?? m.code ?? "-"),
          amount: num(m.amount),
          count: num(m.count),
        })),
      );
      setRows(
        (Array.isArray(res.data?.items) ? res.data.items : []).map((r: Record<string, unknown>) => ({
          id: String(r.id ?? ""),
          entityId: String(r.entity_id ?? ""),
          isPos: String(r.tipe ?? "") === "pos",
          ref: String(r.ref ?? ""),
          customer: String(r.customer ?? ""),
          method: String(r.payment_method_label ?? r.payment_method ?? ""),
          amount: num(r.amount),
          date: String(r.tanggal ?? ""),
          schedule: String(r.jadwal ?? ""),
          scope: String(r.keterangan ?? ""),
        })),
      );
    } catch {
      setMethods([]);
      setRows([]);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, ch.channel]);

  useEffect(() => {
    void load();
  }, [load]);

  const maxM = methods.reduce((m, x) => Math.max(m, x.amount), 0);
  const periodLabel = reportPeriodLabel(range.from, range.to);

  const buildDoc = async (): Promise<ReportDoc> => {
    const all: Record<string, unknown>[] = [];
    for (let page = 1; page <= 20; page++) {
      const res = await api.get("/reports/cash-in", { params: { from: range.from, to: range.to, page, page_size: 500, ...ch.params } });
      const items = (Array.isArray(res.data?.items) ? res.data.items : []) as Record<string, unknown>[];
      all.push(...items);
      if (items.length < 500) break;
    }
    const money = { numeric: true, money: true };
    return {
      sectionLabel: "Uang Masuk",
      periodLabel,
      filenameBase: `laporan-uang-masuk-${range.from}`,
      tables: [
        {
          title: "Ringkasan",
          columns: [{ label: "Metrik" }, { label: "Nilai", ...money }],
          rows: [
            ["Total uang masuk", summary.total],
            ["Dari booking", summary.booking],
            ["Dari kasir", summary.pos],
            ["Untuk jadwal setelah periode", summary.future],
          ],
        },
        {
          title: "Per Metode Bayar",
          columns: [{ label: "Metode" }, { label: "Transaksi", numeric: true }, { label: "Jumlah", ...money }],
          rows: methods.map((m) => [m.label, m.count, m.amount]),
        },
        {
          title: "Rincian Pembayaran",
          columns: [
            { label: "Waktu bayar" }, { label: "Jenis" }, { label: "Ref" }, { label: "Pelanggan" },
            { label: "Metode" }, { label: "Jadwal" }, { label: "Jumlah", ...money },
          ],
          rows: all.map((r) => {
            const isPos = String(r.tipe ?? "") === "pos";
            return [
              reportDateCell(r.tanggal),
              cashInScopeLabel(String(r.keterangan ?? ""), isPos),
              String(r.ref ?? ""),
              String(r.customer ?? ""),
              String(r.payment_method_label ?? r.payment_method ?? ""),
              r.jadwal ? reportDateCell(r.jadwal) : "",
              num(r.amount),
            ];
          }),
        },
      ],
    };
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <ReportHeader
        title={ch.label ? `Uang Masuk ${ch.label}` : "Uang Masuk"}
        actions={<ReportExportButtons buildDoc={buildDoc} disabled={loading || rows.length === 0} />}
      />
      <ReportPeriodBar period={period} />
      {ch.selectable && <ReportChannelFilter channel={ch.channel} onChange={ch.setChannel} />}
      <ReportHero
        caption="Uang masuk"
        value={formatIDR(summary.total)}
        sub={`${summary.entries} pembayaran diterima · per tanggal bayar`}
        loading={loading}
      />

      {!cashierOnly && (
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Dari booking", value: summary.booking },
          { label: "Dari kasir", value: summary.pos },
          { label: "Utk jadwal mendatang", value: summary.future },
        ].map((t) => (
          <Card key={t.label} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-slate-950">
            <p className="text-[11px] font-semibold text-slate-500">{t.label}</p>
            {loading ? (
              <Skeleton className="mt-2 h-5 w-20" />
            ) : (
              <p className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">{formatIDR(t.value)}</p>
            )}
          </Card>
        ))}
      </div>
      )}
      <p className="px-1 text-xs text-slate-400">
        {ch.channel === "pos"
          ? "Pembayaran order kasir, dihitung saat uang diterima."
          : "Dihitung saat uang diterima. DP hari ini untuk booking minggu depan tercatat hari ini - beda dengan Laporan Penjualan yang mengikuti tanggal jadwal."}
      </p>

      {loading ? (
        <Card className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-slate-950">
          <Skeleton className="h-16 w-full" />
        </Card>
      ) : rows.length === 0 ? (
        <Card className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center text-xs text-slate-400 dark:border-white/10 dark:bg-white/5">
          Belum ada uang masuk pada periode ini.
        </Card>
      ) : (
        <>
          <ReportSection label="Per metode bayar" count={methods.length}>
            <Card className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 dark:divide-white/10 dark:border-white/10 dark:bg-slate-950">
              {methods.map((m) => (
                <div key={m.code} className="py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-slate-900 dark:text-white">{m.label}</div>
                      <div className="text-xs text-slate-400">{m.count} pembayaran</div>
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white">{formatIDR(m.amount)}</div>
                  </div>
                  <div className="mt-2 h-[5px] w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-[var(--bookinaja-600)]"
                      style={{ width: `${maxM > 0 ? Math.min(100, (m.amount / maxM) * 100) : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </Card>
          </ReportSection>

          <ReportSection label="Rincian pembayaran" count={summary.entries}>
            <Card className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 dark:divide-white/10 dark:border-white/10 dark:bg-slate-950">
              {rows.map((r) => {
                const href = r.isPos ? `/admin/kasir/pesanan/${r.entityId}` : `/admin/bookings/${r.entityId}`;
                return (
                  <Link key={r.id} href={href} prefetch={false} className="flex items-center gap-3 py-3 hover:opacity-80">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {r.customer && r.customer !== "-" ? r.customer : r.isPos ? `Order ${r.ref}` : "Booking"}
                      </div>
                      <div className="text-xs text-slate-400">
                        {fmtDateTime(r.date)} · {cashInScopeLabel(r.scope, r.isPos)} · {r.method}
                      </div>
                      {r.schedule ? (
                        <div className="text-xs text-slate-400">Jadwal {fmtDay(r.schedule)}</div>
                      ) : null}
                    </div>
                    <div className="text-sm font-extrabold text-emerald-600">+ {formatIDR(r.amount)}</div>
                  </Link>
                );
              })}
            </Card>
            {summary.entries > rows.length ? (
              <p className="px-1 text-xs text-slate-400">
                Menampilkan {rows.length} terbaru dari {summary.entries}. Unduh Excel untuk semua.
              </p>
            ) : null}
          </ReportSection>
        </>
      )}
    </div>
  );
}

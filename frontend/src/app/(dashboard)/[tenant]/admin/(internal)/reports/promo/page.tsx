"use client";

// Laporan Promo & Voucher — paritas reports_screen.dart (_PromoReportSection):
// hero potongan promo + transaksi berpromo, Pemakaian Promo per kode (bar +
// drill by promo_id), dan daftar Transaksi Berpromo. Sumber: /reports/revenue
// (summary + rows discount=promo) & /reports/promo-usage.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Tag } from "lucide-react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { reportPeriodLabel, type ReportDoc } from "@/lib/report-export";
import { ReportExportButtons } from "../report-export-buttons";
import { useReportPeriod } from "@/lib/report-period";
import { ReportPeriodBar } from "@/components/reports/report-period-bar";

const formatIDR = (value?: number) => `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;
const num = (v: unknown): number => Number(v || 0);
const items = (res: unknown): Record<string, unknown>[] => {
  const data = (res as { data?: unknown })?.data ?? res;
  const list = (data as { items?: unknown })?.items;
  return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
};
const rows = (res: unknown): Record<string, unknown>[] => {
  const data = (res as { data?: unknown })?.data ?? res;
  const list = (data as { rows?: unknown; items?: unknown })?.rows ?? (data as { items?: unknown })?.items;
  return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
};

type PromoUsage = { id: string; code: string; name: string; orders: number; discountTotal: number; netTotal: number };
type Txn = {
  id: string;
  isPos: boolean;
  customer: string;
  date: string;
  total: number;
  paymentStatus: string;
  promoLabel: string;
  promoDiscount: number;
};

function fmtDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const mon = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"][d.getMonth()];
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getDate()} ${mon} · ${two(d.getHours())}:${two(d.getMinutes())}`;
}

export default function PromoReportPage() {
  // Periode bersama semua laporan (mirror ReportsController mobile).
  const period = useReportPeriod();
  const range = period.range;
  const [loading, setLoading] = useState(true);
  const [promoDiscount, setPromoDiscount] = useState(0);
  const [promoOrders, setPromoOrders] = useState(0);
  const [usage, setUsage] = useState<PromoUsage[]>([]);
  const [txns, setTxns] = useState<Txn[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rangeParams = { from: range.from, to: range.to };
      const rev = await api.get("/reports/revenue", { params: { ...rangeParams, page: 1, page_size: 1 } });
      const rs = rev.data?.summary || {};
      const orders = num(rs.promo_orders);
      setPromoDiscount(num(rs.promo_discount));
      setPromoOrders(orders);
      if (orders > 0) {
        const [pu, tx] = await Promise.all([
          api.get("/reports/promo-usage", { params: rangeParams }),
          api.get("/reports/revenue", { params: { ...rangeParams, discount: "promo", page: 1, page_size: 100 } }),
        ]);
        setUsage(
          items(pu.data).map((e) => ({
            id: String(e.id ?? ""),
            code: String(e.code ?? ""),
            name: String(e.name ?? ""),
            orders: num(e.orders),
            discountTotal: num(e.discount_total),
            netTotal: num(e.net_total),
          })),
        );
        setTxns(
          rows(tx.data).map((r) => ({
            id: String(r.id ?? r.order_id ?? r.booking_id ?? ""),
            isPos: String(r.tipe ?? "") === "pos",
            customer: String(r.customer ?? ""),
            date: String(r.tanggal ?? ""),
            total: num(r.total),
            paymentStatus: String(r.status_bayar ?? ""),
            promoLabel: String(r.promo_name ?? "") || String(r.promo_code ?? ""),
            promoDiscount: num(r.promo_discount),
          })),
        );
      } else {
        setUsage([]);
        setTxns([]);
      }
    } catch {
      setUsage([]);
      setTxns([]);
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const maxD = usage.reduce((m, p) => Math.max(m, p.discountTotal), 0);
  const drillHref = (p: PromoUsage) =>
    `/admin/reports/transactions?promo_id=${encodeURIComponent(p.id)}&promo_label=${encodeURIComponent(p.name)}&from=${range.from}&to=${range.to}`;

  const periodLabel = reportPeriodLabel(range.from, range.to);
  const buildDoc = (): ReportDoc => ({
    sectionLabel: "Promo & Voucher",
    periodLabel,
    filenameBase: `laporan-promo-${range.from}`,
    tables: [
      {
        title: "Ringkasan Promo",
        columns: [{ label: "Metrik" }, { label: "Nilai", numeric: true }],
        rows: [
          ["Total potongan promo", formatIDR(promoDiscount)],
          ["Transaksi berpromo", String(promoOrders)],
          ["Jumlah promo terpakai", String(usage.length)],
        ],
      },
      {
        title: "Pemakaian Promo per Kode",
        columns: [
          { label: "Kode" },
          { label: "Nama" },
          { label: "Transaksi", numeric: true },
          { label: "Potongan", numeric: true, money: true },
          { label: "Omzet bersih", numeric: true, money: true },
        ],
        rows: usage.map((p) => [p.code, p.name, p.orders, p.discountTotal, p.netTotal]),
      },
    ],
  });

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <Button asChild variant="ghost" className="-ml-2 gap-2 rounded-xl text-slate-500">
        <Link href="/admin/reports">
          <ArrowLeft className="h-4 w-4" />
          Laporan
        </Link>
      </Button>

      <header className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white">Promo &amp; Voucher</h1>
          <ReportExportButtons buildDoc={buildDoc} disabled={loading || usage.length === 0} />
        </div>
        <ReportPeriodBar period={period} />
      </header>

      {/* Hero potongan promo */}
      <div className="rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-5 shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
        <div className="flex items-center gap-2">
          <Tag className="h-4 w-4 text-white/70" />
          <span className="text-xs font-medium text-white/70">Potongan promo</span>
        </div>
        {loading ? (
          <Skeleton className="mt-3 h-9 w-56 bg-white/20" />
        ) : (
          <>
            <p className="mt-2 text-3xl font-extrabold text-white">{formatIDR(promoDiscount)}</p>
            <p className="mt-1 text-xs text-white/70">{promoOrders} transaksi berpromo periode ini</p>
          </>
        )}
      </div>

      {loading ? (
        <Card className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-slate-950">
          <Skeleton className="h-16 w-full" />
        </Card>
      ) : usage.length === 0 ? (
        <Card className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center text-xs text-slate-400 dark:border-white/10 dark:bg-white/5">
          Belum ada pemakaian promo pada periode ini.
        </Card>
      ) : (
        <>
          {/* PEMAKAIAN PROMO */}
          <section className="space-y-2">
            <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
              Pemakaian promo · {usage.length}
            </p>
            <Card className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 dark:divide-white/10 dark:border-white/10 dark:bg-slate-950">
              {usage.map((p, i) => (
                <Link key={`${p.id || p.code}-${i}`} href={drillHref(p)} className="block py-3 hover:opacity-80">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-slate-900 dark:text-white">{p.name}</div>
                      <div className="text-xs text-slate-400">Kode {p.code} · {p.orders} transaksi</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-extrabold text-emerald-600">− {formatIDR(p.discountTotal)}</div>
                      <div className="text-xs text-slate-400">omzet {formatIDR(p.netTotal)}</div>
                    </div>
                  </div>
                  <div className="mt-2 h-[5px] w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-emerald-500"
                      style={{ width: `${maxD > 0 ? Math.min(100, (p.discountTotal / maxD) * 100) : 0}%` }}
                    />
                  </div>
                </Link>
              ))}
            </Card>
          </section>

          {/* TRANSAKSI BERPROMO */}
          {txns.length > 0 && (
            <section className="space-y-2">
              <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                Transaksi berpromo · {txns.length}
              </p>
              <Card className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 dark:divide-white/10 dark:border-white/10 dark:bg-slate-950">
                {txns.slice(0, 15).map((t, i) => (
                  <div key={`${t.id}-${i}`} className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {t.customer && t.customer !== "-" ? t.customer : t.isPos ? "Order kasir" : "Booking"}
                      </div>
                      <div className="text-xs text-slate-400">{fmtDate(t.date)}</div>
                      {t.promoDiscount > 0 && (
                        <div className="text-xs font-semibold text-emerald-600">
                          Promo {t.promoLabel} · −{formatIDR(t.promoDiscount)}
                        </div>
                      )}
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white">{formatIDR(t.total)}</div>
                  </div>
                ))}
              </Card>
              {txns.length > 15 && (
                <Link
                  href={`/admin/reports/transactions?promo=&from=${range.from}&to=${range.to}`}
                  className="inline-block px-1 text-xs font-semibold text-[var(--bookinaja-600)] hover:underline"
                >
                  Lihat semua {txns.length} transaksi →
                </Link>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

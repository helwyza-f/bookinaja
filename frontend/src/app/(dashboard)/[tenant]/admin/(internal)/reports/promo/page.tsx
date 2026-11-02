"use client";

// Laporan Promo & Voucher — paritas reports_screen.dart (_PromoReportSection):
// hero potongan promo + transaksi berpromo, Pemakaian Promo per kode (bar +
// drill by promo_id), dan daftar Transaksi Berpromo. Sumber: /reports/revenue
// (summary + rows discount=promo) & /reports/promo-usage.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, FileText, Sheet as SheetIcon, Tag } from "lucide-react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { exportSectionsPdf, exportSectionsXlsx, type ReportDoc } from "@/lib/report-export";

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

const isoDate = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
type PresetKey = "today" | "yesterday" | "week" | "days30" | "month" | "custom";
const PRESETS: { key: PresetKey; label: string }[] = [
  { key: "today", label: "Hari ini" },
  { key: "yesterday", label: "Kemarin" },
  { key: "week", label: "7 hari" },
  { key: "days30", label: "30 hari" },
  { key: "month", label: "Bulan ini" },
];
function rangeForPreset(key: PresetKey): { from: string; to: string } {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const minus = (days: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - days);
  switch (key) {
    case "today":
      return { from: isoDate(today), to: isoDate(today) };
    case "yesterday":
      return { from: isoDate(minus(1)), to: isoDate(minus(1)) };
    case "week":
      return { from: isoDate(minus(6)), to: isoDate(today) };
    case "days30":
      return { from: isoDate(minus(29)), to: isoDate(today) };
    case "month":
    default:
      return { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoDate(today) };
  }
}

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
  const [preset, setPreset] = useState<PresetKey>("month");
  const [range, setRange] = useState(() => rangeForPreset("month"));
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

  const selectPreset = (key: PresetKey) => {
    setPreset(key);
    setRange(rangeForPreset(key));
  };

  const maxD = usage.reduce((m, p) => Math.max(m, p.discountTotal), 0);
  const drillHref = (p: PromoUsage) =>
    `/admin/reports/transactions?promo_id=${encodeURIComponent(p.id)}&promo_label=${encodeURIComponent(p.name)}&from=${range.from}&to=${range.to}`;

  const periodLabel = range.from === range.to ? range.from : `${range.from} – ${range.to}`;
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
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || usage.length === 0}
              onClick={() => exportSectionsPdf(buildDoc())}
              className="h-8 gap-1.5 rounded-lg text-xs"
            >
              <FileText className="h-3.5 w-3.5" /> PDF
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || usage.length === 0}
              onClick={() => exportSectionsXlsx(buildDoc())}
              className="h-8 gap-1.5 rounded-lg text-xs"
            >
              <SheetIcon className="h-3.5 w-3.5" /> Excel
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => selectPreset(p.key)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
                preset === p.key
                  ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-white/10 dark:text-white"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
            <CalendarDays className="h-3.5 w-3.5" />
            Rentang
          </div>
          <Input
            type="date"
            value={range.from}
            onChange={(e) => {
              setPreset("custom");
              setRange((r) => ({ ...r, from: e.target.value }));
            }}
            className="h-9 w-auto rounded-lg text-xs"
          />
          <span className="text-sm text-slate-400">—</span>
          <Input
            type="date"
            value={range.to}
            onChange={(e) => {
              setPreset("custom");
              setRange((r) => ({ ...r, to: e.target.value }));
            }}
            className="h-9 w-auto rounded-lg text-xs"
          />
        </div>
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

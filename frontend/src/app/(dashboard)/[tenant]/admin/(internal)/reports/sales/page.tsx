"use client";

// Ringkasan Penjualan — paritas reports_screen.dart (_SalesSection + _RingkasanHeader
// + _BreakdownSection + _TerlarisSection). Satu layar: hero laba + KPI, tren harian,
// omzet per kanal, penerimaan per metode, omzet per kasir, jam ramai, dan Terlaris
// (Produk + Layanan). Sumber: /reports/revenue, /reports/sales-insight,
// /reports/sales-breakdown, /reports/resource-mix.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  FileText,
  Hourglass,
  ReceiptText,
  Sheet as SheetIcon,
  TrendingUp,
  Wallet,
} from "lucide-react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { exportSectionsPdf, exportSectionsXlsx, type ReportDoc } from "@/lib/report-export";

const formatIDR = (value?: number) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

const isoDate = (d: Date) => {
  const tzOffset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - tzOffset).toISOString().slice(0, 10);
};

// Preset periode — paritas _PeriodHeader mobile (today/yesterday/7d/30d/bulan ini).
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
  const minus = (days: number) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - days);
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

// Periode pembanding — paritas ReportRange.previousPeriod: rentang sepanjang span
// hari yang sama, berakhir sehari sebelum `from`.
function previousPeriod(from: string, to: string): { from: string; to: string } {
  const f = new Date(`${from}T00:00:00`);
  const t = new Date(`${to}T00:00:00`);
  const span = Math.round((t.getTime() - f.getTime()) / 86400000) + 1;
  const prevTo = new Date(f.getTime() - 86400000);
  const prevFrom = new Date(f.getTime() - span * 86400000);
  return { from: isoDate(prevFrom), to: isoDate(prevTo) };
}

// deltaPct — paritas ReportBundle.deltaPct (null bila pembanding 0).
function deltaPct(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
}

// Fallback label metode bila backend tak mengirim label — paritas _methodLabel mobile.
function methodLabel(code: string): string {
  switch (code.toLowerCase()) {
    case "cash":
    case "tunai":
      return "Tunai";
    case "transfer":
    case "bank_transfer":
      return "Transfer";
    case "qris":
      return "QRIS";
    case "ewallet":
    case "e-wallet":
      return "E-wallet";
    case "":
    case "lainnya":
      return "Lainnya";
    default:
      return code.charAt(0).toUpperCase() + code.slice(1);
  }
}

type Summary = {
  total: number;
  paid: number;
  outstanding: number;
  entries: number;
  bookingTotal: number;
  posTotal: number;
  grossTotal: number;
  promoDiscount: number;
  rewardDiscount: number;
  pointsDiscount: number;
  otherDiscount: number;
  ruleAdjust: number;
  promoOrders: number;
};
type PromoUsage = { id: string; code: string; name: string; orders: number; discountTotal: number };
type SeriesPoint = { day: string; revenue: number };
type MethodLine = { label: string; amount: number };
type ProductLine = { name: string; qty: number; revenue: number; category: string };
type Breakdown = { byStaff: { label: string; revenue: number }[]; byHour: { hour: number; revenue: number }[] };

const EMPTY_SUMMARY: Summary = {
  total: 0,
  paid: 0,
  outstanding: 0,
  entries: 0,
  bookingTotal: 0,
  posTotal: 0,
  grossTotal: 0,
  promoDiscount: 0,
  rewardDiscount: 0,
  pointsDiscount: 0,
  otherDiscount: 0,
  ruleAdjust: 0,
  promoOrders: 0,
};

function num(v: unknown): number {
  return Number(v || 0);
}
function items(res: unknown): Record<string, unknown>[] {
  const data = (res as { data?: unknown })?.data ?? res;
  const list = (data as { items?: unknown })?.items;
  return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
}

export default function SalesInsightPage() {
  const { appMode } = useAdminSession();
  const bookingEnabled = appMode !== "pos_only";
  const posActive = appMode !== "booking_only";

  const [preset, setPreset] = useState<PresetKey>("month");
  const [range, setRange] = useState(() => rangeForPreset("month"));
  const [loading, setLoading] = useState(true);

  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [prev, setPrev] = useState<Summary | null>(null);
  const [expenseTotal, setExpenseTotal] = useState(0);
  const [series, setSeries] = useState<SeriesPoint[]>([]);
  const [methods, setMethods] = useState<MethodLine[]>([]);
  const [products, setProducts] = useState<ProductLine[]>([]);
  const [resources, setResources] = useState<ProductLine[]>([]);
  const [breakdown, setBreakdown] = useState<Breakdown>({ byStaff: [], byHour: [] });
  const [promoUsage, setPromoUsage] = useState<PromoUsage[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = previousPeriod(range.from, range.to);
      const revParams = {
        from: range.from,
        to: range.to,
        page: 1,
        page_size: 1,
        prev_from: p.from,
        prev_to: p.to,
      };
      const rangeParams = { from: range.from, to: range.to };
      const [rev, exp, insight, brk, resMix] = await Promise.all([
        api.get("/reports/revenue", { params: revParams }),
        api.get("/reports/expenses", { params: { from: range.from, to: range.to, page: 1, page_size: 1 } }),
        api.get("/reports/sales-insight", { params: { ...rangeParams, bucket: "day" } }),
        api.get("/reports/sales-breakdown", { params: rangeParams }),
        api.get("/reports/resource-mix", { params: rangeParams }),
      ]);

      const rs = rev.data?.summary || {};
      setSummary({
        total: num(rs.total),
        paid: num(rs.paid),
        outstanding: num(rs.outstanding),
        entries: num(rs.entries),
        bookingTotal: num(rs.booking_total),
        posTotal: num(rs.pos_total),
        grossTotal: num(rs.gross_total),
        promoDiscount: num(rs.promo_discount),
        rewardDiscount: num(rs.reward_discount),
        pointsDiscount: num(rs.points_discount),
        otherDiscount: num(rs.other_discount),
        ruleAdjust: num(rs.rule_adjust),
        promoOrders: num(rs.promo_orders),
      });
      const ps = rs.prev_summary;
      setPrev(
        ps
          ? {
              total: num(ps.total),
              paid: num(ps.paid),
              outstanding: num(ps.outstanding),
              entries: num(ps.entries),
              bookingTotal: num(ps.booking_total),
              posTotal: num(ps.pos_total),
              grossTotal: num(ps.gross_total),
              promoDiscount: num(ps.promo_discount),
              rewardDiscount: num(ps.reward_discount),
              pointsDiscount: num(ps.points_discount),
              otherDiscount: num(ps.other_discount),
              ruleAdjust: num(ps.rule_adjust),
              promoOrders: num(ps.promo_orders),
            }
          : null,
      );
      setExpenseTotal(num(exp.data?.summary?.total));
      // Pemakaian promo per kode — hanya bila ada transaksi berpromo (best-effort).
      if (num(rs.promo_orders) > 0) {
        try {
          const pu = await api.get("/reports/promo-usage", { params: rangeParams });
          setPromoUsage(
            items(pu.data).map((e) => ({
              id: String(e.id ?? ""),
              code: String(e.code ?? ""),
              name: String(e.name ?? ""),
              orders: num(e.orders),
              discountTotal: num(e.discount_total),
            })),
          );
        } catch {
          setPromoUsage([]);
        }
      } else {
        setPromoUsage([]);
      }

      const ins = insight.data || {};
      setSeries(
        items(ins.series).map((e) => ({ day: String(e.day ?? ""), revenue: num(e.revenue) })),
      );
      setMethods(
        items(ins.payment_breakdown).map((e) => {
          const code = String(e.method ?? e.method_code ?? "");
          const raw = String(e.label ?? "").trim();
          const label = raw && raw.toLowerCase() !== code.toLowerCase() ? raw : methodLabel(code);
          return { label, amount: num(e.amount) };
        }),
      );
      setProducts(
        items(ins.product_mix).map((e) => ({
          name: String(e.name ?? ""),
          qty: num(e.qty),
          revenue: num(e.revenue),
          category: String(e.category ?? ""),
        })),
      );

      const b = brk.data || {};
      setBreakdown({
        byStaff: items(b.by_staff).map((e) => ({ label: String(e.kasir ?? ""), revenue: num(e.revenue) })),
        byHour: items(b.by_hour).map((e) => ({ hour: Number(e.hour ?? 0), revenue: num(e.revenue) })),
      });

      setResources(
        items(resMix).map((e) => ({
          name: String(e.name ?? ""),
          qty: num(e.qty),
          revenue: num(e.revenue),
          category: String(e.category ?? ""),
        })),
      );
    } catch {
      // Diamkan: tiap section punya empty-state sendiri.
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  // Laba kotor = diterima − biaya (paritas report.dart: laba = diterima − biaya).
  const laba = useMemo(() => summary.paid - expenseTotal, [summary.paid, expenseTotal]);
  const labaPositive = laba >= 0;
  // Biaya periode lalu tak diminta (hemat 1 request) → delta laba diaproksimasi
  // dari pergerakan "Diterima".
  const labaDelta = prev ? deltaPct(summary.paid, prev.paid) : null;

  const selectPreset = (key: PresetKey) => {
    setPreset(key);
    setRange(rangeForPreset(key));
  };

  const showChannels = bookingEnabled && posActive;
  const channelTotal = summary.bookingTotal + summary.posTotal;
  const staff = breakdown.byStaff.filter((s) => s.label && s.label !== "—" && s.revenue > 0);
  const staffTotal = staff.reduce((s, e) => s + e.revenue, 0);
  const hours = breakdown.byHour.filter((h) => h.revenue > 0).sort((a, b) => a.hour - b.hour);
  const maxHour = hours.reduce((m, h) => Math.max(m, h.revenue), 0);
  const totalReceived = methods.reduce((s, m) => s + m.amount, 0);
  const maxSeries = series.reduce((m, p) => Math.max(m, p.revenue), 0);

  const kpis: { label: string; value: string; icon: typeof TrendingUp; color: string; delta: number | null }[] = [
    { label: "Omzet", value: formatIDR(summary.total), icon: TrendingUp, color: "text-[var(--bookinaja-600)]", delta: prev ? deltaPct(summary.total, prev.total) : null },
    { label: "Diterima", value: formatIDR(summary.paid), icon: CheckCircle2, color: "text-emerald-600", delta: prev ? deltaPct(summary.paid, prev.paid) : null },
    { label: "Piutang", value: formatIDR(summary.outstanding), icon: Hourglass, color: "text-[var(--bookinaja-600)]", delta: prev ? deltaPct(summary.outstanding, prev.outstanding) : null },
    { label: "Transaksi", value: String(summary.entries), icon: ReceiptText, color: "text-slate-700 dark:text-slate-200", delta: prev ? deltaPct(summary.entries, prev.entries) : null },
  ];

  const periodLabel = range.from === range.to ? range.from : `${range.from} – ${range.to}`;
  const buildDoc = (): ReportDoc => {
    const avg = summary.entries > 0 ? Math.round(summary.total / summary.entries) : 0;
    const discounts = summary.promoDiscount + summary.rewardDiscount + summary.pointsDiscount + summary.otherDiscount;
    const hasRecon = summary.grossTotal > 0 && (discounts > 0 || summary.ruleAdjust !== 0);
    const tables: ReportDoc["tables"] = [
      {
        title: "Ringkasan",
        columns: [{ label: "Metrik" }, { label: "Nilai", numeric: true }],
        rows: [
          ["Omzet bersih", formatIDR(summary.total)],
          ["Diterima", formatIDR(summary.paid)],
          ["Jumlah transaksi", String(summary.entries)],
          ["Rata-rata per nota", formatIDR(avg)],
          ...(showChannels
            ? [
                ["Omzet Booking", formatIDR(summary.bookingTotal)],
                ["Omzet Kasir", formatIDR(summary.posTotal)],
              ]
            : []),
        ],
      },
    ];
    if (hasRecon) {
      const r: (string | number | null)[][] = [["Penjualan kotor (sebelum diskon)", summary.grossTotal]];
      if (summary.promoDiscount > 0) r.push(["Diskon promo", -summary.promoDiscount]);
      if (summary.rewardDiscount > 0) r.push(["Diskon reward membership", -summary.rewardDiscount]);
      if (summary.pointsDiscount > 0) r.push(["Tukar poin loyalti", -summary.pointsDiscount]);
      if (summary.otherDiscount > 0) r.push(["Potongan lainnya", -summary.otherDiscount]);
      if (summary.ruleAdjust !== 0)
        r.push([summary.ruleAdjust < 0 ? "Aturan harga (happy hour)" : "Aturan harga (peak)", summary.ruleAdjust]);
      r.push(["Omzet bersih", summary.total]);
      tables.push({ title: "Rincian Omzet", columns: [{ label: "Pos" }, { label: "Nilai", numeric: true, money: true }], rows: r });
    }
    if (promoUsage.length)
      tables.push({
        title: "Pemakaian Promo",
        columns: [{ label: "Kode" }, { label: "Nama" }, { label: "Transaksi", numeric: true }, { label: "Potongan", numeric: true, money: true }],
        rows: promoUsage.map((p) => [p.code, p.name, p.orders, p.discountTotal]),
      });
    if (methods.length)
      tables.push({
        title: "Penerimaan per Metode",
        columns: [{ label: "Metode" }, { label: "Jumlah", numeric: true, money: true }],
        rows: methods.map((m) => [m.label, m.amount]),
      });
    if (products.length)
      tables.push({
        title: "Produk Terlaris (omzet sebelum diskon)",
        columns: [{ label: "Produk" }, { label: "Kategori" }, { label: "Qty", numeric: true }, { label: "Omzet", numeric: true, money: true }],
        rows: [...products].sort((a, b) => b.qty - a.qty).map((p) => [p.name, p.category, p.qty, p.revenue]),
      });
    if (resources.length)
      tables.push({
        title: "Layanan Terbooking",
        columns: [{ label: "Layanan" }, { label: "Booking", numeric: true }, { label: "Omzet", numeric: true, money: true }],
        rows: [...resources].sort((a, b) => b.qty - a.qty).map((p) => [p.name, p.qty, p.revenue]),
      });
    if (series.length > 1)
      tables.push({
        title: "Tren Harian",
        columns: [{ label: "Tanggal" }, { label: "Omzet", numeric: true, money: true }],
        rows: series.map((s) => [s.day, s.revenue]),
      });
    return { sectionLabel: "Penjualan", periodLabel, filenameBase: `laporan-penjualan-${range.from}`, tables };
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <Button asChild variant="ghost" className="-ml-2 gap-2 rounded-xl text-slate-500">
        <Link href="/admin/reports">
          <ArrowLeft className="h-4 w-4" />
          Laporan
        </Link>
      </Button>

      {/* Judul + export + pemilih periode */}
      <header className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white">
            Laporan Penjualan
          </h1>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => exportSectionsPdf(buildDoc())}
              className="h-8 gap-1.5 rounded-lg text-xs"
            >
              <FileText className="h-3.5 w-3.5" /> PDF
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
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

      {/* Hero Laba (paritas _labaHero) */}
      <div className="rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-5 shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-white/70" />
          <span className="text-xs font-medium text-white/70">
            {labaPositive ? "Laba kotor" : "Rugi"}
          </span>
          {labaDelta != null && (
            <span className="ml-auto rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold text-white">
              {labaDelta >= 0 ? "▲" : "▼"} {Math.abs(labaDelta).toFixed(0)}%
            </span>
          )}
        </div>
        {loading ? (
          <Skeleton className="mt-3 h-9 w-56 bg-white/20" />
        ) : (
          <>
            <p className="mt-2 text-3xl font-extrabold text-white">{formatIDR(laba)}</p>
            <p className="mt-1 text-xs text-white/70">
              Diterima {formatIDR(summary.paid)} − Biaya {formatIDR(expenseTotal)}
            </p>
          </>
        )}
      </div>

      {/* KPI grid (paritas _RingkasanHeader) */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card
              key={kpi.label}
              className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-white/10 dark:bg-slate-950"
            >
              <div className="flex items-center gap-1.5">
                <Icon className={cn("h-4 w-4", kpi.color)} />
                <p className="truncate text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {kpi.label}
                </p>
              </div>
              {loading ? (
                <Skeleton className="mt-2.5 h-6 w-20" />
              ) : (
                <div className="mt-2 flex items-center gap-1.5">
                  <p className="text-lg font-bold text-slate-950 dark:text-white">{kpi.value}</p>
                  {kpi.delta != null && (
                    <span
                      className={cn(
                        "text-[11px] font-semibold",
                        kpi.delta >= 0 ? "text-emerald-600" : "text-rose-600",
                      )}
                    >
                      {kpi.delta >= 0 ? "▲" : "▼"}
                      {Math.abs(kpi.delta).toFixed(0)}%
                    </span>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </section>

      {loading ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : (
        <>
          {/* TREN HARIAN */}
          {series.length > 1 && (
            <Section label="Tren harian">
              <ColumnChart
                bars={series.map((p) => ({ value: p.revenue, label: p.day.slice(-2) }))}
                max={maxSeries}
                showLabels={series.length <= 14}
                color="bg-[var(--bookinaja-500)]/85"
              />
            </Section>
          )}

          {/* OMZET PER KANAL */}
          {showChannels && channelTotal > 0 && (
            <Section label="Omzet per kanal">
              <Card className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-slate-950">
                <BarRow label="Booking" value={summary.bookingTotal} total={channelTotal} color="bg-[var(--bookinaja-500)]" />
                <BarRow label="Kasir" value={summary.posTotal} total={channelTotal} color="bg-amber-500" />
              </Card>
            </Section>
          )}

          {/* RINCIAN OMZET — kotor → potongan (promo expandable) → bersih */}
          <RincianSection summary={summary} promoUsage={promoUsage} range={range} />

          {/* PENERIMAAN PER METODE */}
          <Section label="Penerimaan per metode">
            {methods.length === 0 ? (
              <Empty>Belum ada penerimaan pada periode ini.</Empty>
            ) : (
              <Card className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-slate-950">
                {methods.map((m, i) => (
                  <BarRow key={`${m.label}-${i}`} label={m.label} value={m.amount} total={totalReceived} color="bg-emerald-500" />
                ))}
              </Card>
            )}
          </Section>

          {/* OMZET PER KASIR */}
          {staff.length > 0 && (
            <Section label="Omzet per kasir">
              <Card className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-slate-950">
                {staff.map((e, i) => (
                  <BarRow key={`${e.label}-${i}`} label={e.label} value={e.revenue} total={staffTotal} color="bg-[var(--bookinaja-500)]" />
                ))}
              </Card>
            </Section>
          )}

          {/* JAM RAMAI */}
          {hours.length > 0 && (
            <Section label="Jam ramai">
              <Card className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-slate-950">
                <ColumnChart
                  bars={hours.map((h) => ({ value: h.revenue, label: String(h.hour) }))}
                  max={maxHour}
                  showLabels
                  color="bg-amber-500/90"
                />
              </Card>
            </Section>
          )}

          {/* TERLARIS */}
          <TerlarisSection
            products={products}
            resources={resources}
            showProduk={posActive}
            showLayanan={bookingEnabled}
          />
        </>
      )}
    </div>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
        {label}
      </p>
      {children}
    </section>
  );
}

function ReconRow({
  label,
  hint,
  value,
  minus,
  bold,
}: {
  label: string;
  hint?: string;
  value: number;
  minus?: boolean;
  bold?: boolean;
}) {
  const neg = minus || value < 0;
  return (
    <div className="flex items-start gap-3 py-1.5">
      <div className="min-w-0 flex-1">
        <div className={cn("text-sm text-slate-700 dark:text-slate-200", bold && "font-bold text-slate-900 dark:text-white")}>
          {label}
        </div>
        {hint ? <div className="text-xs text-slate-400">{hint}</div> : null}
      </div>
      <div
        className={cn(
          "shrink-0 text-sm font-extrabold",
          neg && value !== 0 ? "text-emerald-600" : "text-slate-900 dark:text-white",
        )}
      >
        {neg && value !== 0 ? "− " : ""}
        {formatIDR(Math.abs(value))}
      </div>
    </div>
  );
}

// Rincian omzet: kotor → potongan → bersih. Baris "Diskon promo" bisa dibuka
// untuk rincian per kode (inline, cap 5 → laporan Promo). Omzet bersih = angka
// hero → ditampilkan baris total biasa, tak menduakan. Paritas _SalesBreakdownCard.
function RincianSection({
  summary,
  promoUsage,
  range,
}: {
  summary: {
    grossTotal: number;
    promoDiscount: number;
    promoOrders: number;
    rewardDiscount: number;
    pointsDiscount: number;
    otherDiscount: number;
    ruleAdjust: number;
    total: number;
  };
  promoUsage: PromoUsage[];
  range: { from: string; to: string };
}) {
  const [open, setOpen] = useState(false);
  const discounts = summary.promoDiscount + summary.rewardDiscount + summary.pointsDiscount + summary.otherDiscount;
  if (!(summary.grossTotal > 0 && (discounts > 0 || summary.ruleAdjust !== 0))) return null;
  const shown = promoUsage.slice(0, 5);
  const rest = promoUsage.length - shown.length;
  return (
    <Section label="Rincian omzet">
      <Card className="space-y-1 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-slate-950">
        <p className="pb-2 text-xs text-slate-400">Dari penjualan kotor ke omzet bersih</p>
        <ReconRow label="Penjualan kotor" hint="Qty × harga item, sebelum diskon" value={summary.grossTotal} />
        {summary.promoDiscount > 0 && (
          <>
            <button type="button" onClick={() => setOpen((o) => !o)} className="w-full text-left">
              <ReconRow
                label={`Diskon promo ${open ? "▴" : "▾"}`}
                hint={`${summary.promoOrders} transaksi · ketuk untuk rincian`}
                value={summary.promoDiscount}
                minus
              />
            </button>
            {open && promoUsage.length > 0 && (
              <div className="space-y-0.5 pl-3">
                {shown.map((p, i) => (
                  <Link
                    key={`${p.id || p.code}-${i}`}
                    href={`/admin/reports/transactions?promo_id=${encodeURIComponent(p.id)}&promo_label=${encodeURIComponent(p.name)}&from=${range.from}&to=${range.to}`}
                    className="block hover:opacity-80"
                  >
                    <ReconRow label={`${p.name} · ${p.orders} transaksi`} value={p.discountTotal} minus />
                  </Link>
                ))}
                {rest > 0 && (
                  <Link
                    href={`/admin/reports/promo?from=${range.from}&to=${range.to}`}
                    className="inline-block pt-1 text-xs font-semibold text-[var(--bookinaja-600)] hover:underline"
                  >
                    +{rest} promo lainnya →
                  </Link>
                )}
              </div>
            )}
          </>
        )}
        {summary.rewardDiscount > 0 && <ReconRow label="Diskon reward membership" value={summary.rewardDiscount} minus />}
        {summary.pointsDiscount > 0 && <ReconRow label="Tukar poin loyalti" value={summary.pointsDiscount} minus />}
        {summary.otherDiscount > 0 && <ReconRow label="Potongan lainnya" value={summary.otherDiscount} minus />}
        {summary.ruleAdjust !== 0 && (
          <ReconRow
            label={summary.ruleAdjust < 0 ? "Aturan harga (happy hour)" : "Aturan harga (peak)"}
            value={summary.ruleAdjust}
          />
        )}
        <div className="my-1 border-t border-slate-100 dark:border-white/10" />
        <ReconRow label="Omzet bersih" value={summary.total} bold />
      </Card>
    </Section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <Card className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center text-xs text-slate-400 dark:border-white/10 dark:bg-white/5">
      {children}
    </Card>
  );
}

// Baris label + bar proporsional + nilai + persen (paritas _barRow mobile).
function BarRow({ label, value, total, color }: { label: string; value: number; total: number; color: string }) {
  const frac = total > 0 ? Math.min(1, Math.max(0, value / total)) : 0;
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div>
      <div className="flex items-center gap-2">
        <span className="flex-1 truncate text-sm font-semibold text-slate-700 dark:text-slate-200">{label}</span>
        <span className="text-sm font-extrabold text-slate-950 dark:text-white">
          {`Rp ${new Intl.NumberFormat("id-ID").format(value)}`}
        </span>
        <span className="text-xs text-slate-400">{pct}%</span>
      </div>
      <div className="mt-1.5 h-[7px] w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
        <div className={cn("h-full rounded-full", color)} style={{ width: `${frac * 100}%` }} />
      </div>
    </div>
  );
}

// Bar chart kolom sederhana (tren harian / jam ramai) — paritas _TrendChart/_HourlyChart.
function ColumnChart({
  bars,
  max,
  showLabels,
  color,
}: {
  bars: { value: number; label: string }[];
  max: number;
  showLabels: boolean;
  color: string;
}) {
  if (bars.length === 0) return <Empty>Belum ada transaksi pada periode ini.</Empty>;
  return (
    <Card className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-slate-950">
      <div className="flex h-[120px] items-end gap-[3px]">
        {bars.map((b, i) => {
          const h = max > 0 ? Math.min(96, Math.max(2, (b.value / max) * 96)) : 2;
          return (
            <div key={i} className="flex flex-1 flex-col items-center justify-end gap-1" title={`Rp ${new Intl.NumberFormat("id-ID").format(b.value)}`}>
              <div className={cn("w-full rounded-t", color)} style={{ height: `${h}px` }} />
              {showLabels && <span className="text-[9px] text-slate-400">{b.label}</span>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// Terlaris: tab Produk/Layanan + toggle Qty/Omzet + ranking top 50 (paritas _TerlarisSection).
function TerlarisSection({
  products,
  resources,
  showProduk,
  showLayanan,
}: {
  products: ProductLine[];
  resources: ProductLine[];
  showProduk: boolean;
  showLayanan: boolean;
}) {
  const both = showProduk && showLayanan;
  const [tab, setTab] = useState<0 | 1>(showProduk ? 0 : 1);
  const active = both ? tab : showProduk ? 0 : 1;

  const list = active === 0 ? products : resources;
  const unit = active === 0 ? "pcs" : "booking";
  // "Terlaris" = jumlah terjual terbanyak; omzet jadi pemecah seri. Qty & omzet
  // ditampilkan sekaligus (tanpa toggle) — paritas mobile.
  const sorted = [...list]
    .sort((a, b) => (b.qty !== a.qty ? b.qty - a.qty : b.revenue - a.revenue))
    .slice(0, 50);

  return (
    <section className="space-y-2">
      {both && (
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/10">
          {["Produk", "Layanan"].map((label, i) => (
            <button
              key={label}
              type="button"
              onClick={() => setTab(i as 0 | 1)}
              className={cn(
                "flex-1 rounded-lg py-1.5 text-sm font-bold transition",
                active === i
                  ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white"
                  : "text-slate-500",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="px-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
          {active === 0 ? "Produk terlaris" : "Layanan terlaris"}
        </p>
        <p className="text-xs text-slate-400">Jumlah terjual &amp; omzet (sebelum diskon)</p>
      </div>
      {sorted.length === 0 ? (
        <Empty>{active === 0 ? "Belum ada produk terjual pada periode ini." : "Belum ada booking layanan pada periode ini."}</Empty>
      ) : (
        <Card className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 dark:divide-white/10 dark:border-white/10 dark:bg-slate-950">
          {sorted.map((p, i) => (
            <div key={`${p.name}-${i}`} className="flex items-center gap-3 py-3">
              <span className="w-5 text-sm font-extrabold text-slate-400">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{p.name}</p>
                {p.category && p.category !== "lainnya" && p.category !== "layanan" && (
                  <p className="text-xs text-slate-400">{p.category}</p>
                )}
              </div>
              <div className="text-right">
                <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {p.qty} <span className="text-xs font-normal text-slate-400">{unit}</span>
                </div>
                <div className="text-xs text-slate-400">Rp {new Intl.NumberFormat("id-ID").format(p.revenue)}</div>
              </div>
            </div>
          ))}
        </Card>
      )}
    </section>
  );
}

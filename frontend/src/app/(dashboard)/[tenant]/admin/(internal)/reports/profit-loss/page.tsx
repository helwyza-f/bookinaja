// Laporan Laba rugi — mirror ReportKind.labarugi mobile. Satu endpoint
// /reports/profit-loss (basis omzet/akrual):
//   Penjualan kotor − Diskon = Penjualan bersih
//   − HPP (ledger stok, snapshot harga pokok) = Laba kotor
//   − Biaya operasional − Susut stok = Laba bersih
// + biaya per kategori & tren 6 bulan.
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { reportPeriodLabel, type ReportDoc } from "@/lib/report-export";
import { ReportExportButtons } from "../report-export-buttons";

const formatIDR = (value?: number) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Math.round(Number(value || 0)))}`;

const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function monthRange() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  return { from: isoDate(start), to: isoDate(now) };
}

type TrendPoint = {
  month: string;
  net_sales: number;
  cogs: number;
  expenses: number;
  net_profit: number;
};

type PL = {
  gross_sales: number;
  discounts: number;
  net_sales: number;
  received: number;
  outstanding: number;
  cogs: number;
  gross_profit: number;
  expenses: number;
  shrinkage: number;
  net_profit: number;
  inventory_enabled: boolean;
  items_without_cost: number;
  expense_by_category: { category: string; amount: number }[];
  trend: TrendPoint[];
};

const num = (v: unknown) => Number(v || 0);

function parsePL(d: Record<string, unknown>): PL {
  const arr = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return {
    gross_sales: num(d.gross_sales),
    discounts: num(d.discounts),
    net_sales: num(d.net_sales),
    received: num(d.received),
    outstanding: num(d.outstanding),
    cogs: num(d.cogs),
    gross_profit: num(d.gross_profit),
    expenses: num(d.expenses),
    shrinkage: num(d.shrinkage),
    net_profit: num(d.net_profit),
    inventory_enabled: Boolean(d.inventory_enabled),
    items_without_cost: num(d.items_without_cost),
    expense_by_category: arr(d.expense_by_category).map((c) => ({
      category: String(c.category || "Lainnya"),
      amount: num(c.amount),
    })),
    trend: arr(d.trend).map((t) => ({
      month: String(t.month || ""),
      net_sales: num(t.net_sales),
      cogs: num(t.cogs),
      expenses: num(t.expenses),
      net_profit: num(t.net_profit),
    })),
  };
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const monthLabel = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1] || ym;

export default function ProfitLossReportPage() {
  const [range, setRange] = useState(monthRange);
  const [data, setData] = useState<PL | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await api.get("/reports/profit-loss", { params: { from: range.from, to: range.to } });
      setData(parsePL(res.data || {}));
    } catch {
      toast.error("Gagal memuat laporan laba rugi");
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const d = data;
  const positive = (d?.net_profit ?? 0) >= 0;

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
            <h1 className="text-xl font-extrabold tracking-tight text-white">Laba rugi</h1>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-white/70">
              Penjualan bersih dikurangi harga pokok (HPP), biaya operasional, dan susut stok.
            </p>
          </div>
          <ReportExportButtons tone="dark" disabled={loading || !d} buildDoc={() => plDoc(d!, range.from, range.to)} />
        </div>
        {loading || !d ? (
          <Skeleton className="mt-4 h-9 w-56 bg-white/20" />
        ) : (
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <p className={cn("text-3xl font-extrabold", positive ? "text-white" : "text-rose-200")}>
              {positive ? "" : "−"}
              {formatIDR(Math.abs(d.net_profit))}
            </p>
            <p className="pb-1 text-sm text-white/70">
              {positive ? "laba" : "rugi"} bersih · margin {pct(d.net_profit, d.net_sales)}%
            </p>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="date"
          value={range.from}
          onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
          className="h-9 w-auto rounded-lg text-xs"
        />
        <span className="text-sm text-slate-400">—</span>
        <Input
          type="date"
          value={range.to}
          onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
          className="h-9 w-auto rounded-lg text-xs"
        />
      </div>

      {loading || !d ? (
        <Skeleton className="h-80 w-full rounded-2xl" />
      ) : (
        <>
          {!d.inventory_enabled ? (
            <Notice>
              Modul stok belum aktif, jadi HPP belum dihitung. Laba kotor = penjualan bersih. Aktifkan stok &
              isi harga beli agar margin akurat.
            </Notice>
          ) : d.items_without_cost > 0 ? (
            <Notice>
              {d.items_without_cost} item terjual belum punya harga beli — HPP-nya dihitung Rp 0. Lengkapi harga beli
              di menu Stok.
            </Notice>
          ) : null}

          <div className="grid gap-4 md:grid-cols-[1.3fr_1fr]">
            {/* Rincian laba-rugi */}
            <Card className="rounded-2xl border border-slate-200 bg-white px-5 py-2 shadow-sm dark:border-white/10 dark:bg-slate-950">
              <Line label="Penjualan kotor" value={d.gross_sales} />
              <Line label="Diskon & potongan" value={-d.discounts} muted />
              <Line label="Penjualan bersih" value={d.net_sales} strong />
              <Line label="Harga pokok penjualan (HPP)" value={-d.cogs} muted />
              <Line
                label="Laba kotor"
                value={d.gross_profit}
                strong
                hint={`margin ${pct(d.gross_profit, d.net_sales)}%`}
              />
              <Line label="Biaya operasional" value={-d.expenses} muted />
              {d.shrinkage !== 0 ? <Line label="Susut stok (terbuang/selisih opname)" value={-d.shrinkage} muted /> : null}
              <Line
                label={positive ? "Laba bersih" : "Rugi bersih"}
                value={d.net_profit}
                strong
                tone={positive ? "good" : "bad"}
                hint={`margin ${pct(d.net_profit, d.net_sales)}%`}
                last
              />
            </Card>

            <div className="space-y-4">
              {/* Kas vs piutang */}
              <Card className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950">
                <Mini label="Sudah diterima" value={formatIDR(d.received)} />
                <Mini label="Piutang" value={formatIDR(d.outstanding)} />
              </Card>

              {/* Biaya per kategori */}
              {d.expense_by_category.length > 0 ? (
                <Card className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                    Biaya per kategori
                  </p>
                  {d.expense_by_category.map((c) => (
                    <div key={c.category} className="space-y-1">
                      <div className="flex justify-between gap-2 text-sm">
                        <span className="truncate text-slate-700 dark:text-slate-200">{c.category}</span>
                        <span className="shrink-0 font-semibold text-slate-900 dark:text-white">
                          {formatIDR(c.amount)}
                          <span className="ml-1 text-xs font-normal text-slate-400">
                            {pct(c.amount, d.net_sales)}% omzet
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                        <div
                          className="h-full rounded-full bg-rose-500"
                          style={{ width: `${pct(c.amount, d.expenses)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </Card>
              ) : null}
            </div>
          </div>

          {/* Tren 6 bulan */}
          {d.trend.length > 0 ? <TrendCard trend={d.trend} /> : null}
        </>
      )}
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

function Line({
  label,
  value,
  strong,
  muted,
  hint,
  tone,
  last,
}: {
  label: string;
  value: number;
  strong?: boolean;
  muted?: boolean;
  hint?: string;
  tone?: "good" | "bad";
  last?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 py-3",
        !last && "border-b border-slate-100 dark:border-white/5",
        strong && !last && "bg-slate-50/60 dark:bg-white/[0.02]",
      )}
    >
      <div className="min-w-0">
        <p className={cn("text-sm", strong ? "font-bold text-slate-900 dark:text-white" : "text-slate-600 dark:text-slate-300", muted && "pl-3")}>
          {label}
        </p>
        {hint ? <p className="text-[11px] text-slate-400">{hint}</p> : null}
      </div>
      <p
        className={cn(
          "shrink-0 text-sm tabular-nums",
          strong ? "font-extrabold" : "font-semibold",
          tone === "good" && "text-emerald-600 dark:text-emerald-400",
          tone === "bad" && "text-rose-600 dark:text-rose-400",
          !tone && (value < 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white"),
        )}
      >
        {value < 0 ? "− " : ""}
        {formatIDR(Math.abs(value))}
      </p>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">{label}</p>
      <p className="mt-1 truncate text-base font-bold text-slate-900 dark:text-white">{value}</p>
    </div>
  );
}

// Tren 6 bulan: batang penjualan bersih + titik laba bersih per bulan.
function TrendCard({ trend }: { trend: TrendPoint[] }) {
  const max = Math.max(...trend.map((t) => Math.max(t.net_sales, Math.abs(t.net_profit))), 1);
  return (
    <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">Tren 6 bulan</p>
        <div className="flex gap-3 text-[11px] text-slate-500">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-[var(--bookinaja-500)]" /> Penjualan bersih
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-emerald-500" /> Laba bersih
          </span>
        </div>
      </div>
      <div className="flex h-40 items-end gap-3">
        {trend.map((t) => (
          <div
            key={t.month}
            className="flex flex-1 flex-col items-center gap-1"
            title={`${monthLabel(t.month)} · penjualan ${formatIDR(t.net_sales)} · HPP ${formatIDR(t.cogs)} · biaya ${formatIDR(t.expenses)} · laba ${formatIDR(t.net_profit)}`}
          >
            <div className="flex h-32 w-full items-end justify-center gap-1">
              <div
                className="w-1/2 max-w-[28px] rounded-t bg-[var(--bookinaja-500)]"
                style={{ height: `${Math.max(2, (t.net_sales / max) * 128)}px` }}
              />
              <div
                className={cn("w-1/2 max-w-[28px] rounded-t", t.net_profit >= 0 ? "bg-emerald-500" : "bg-rose-500")}
                style={{ height: `${Math.max(2, (Math.abs(t.net_profit) / max) * 128)}px` }}
              />
            </div>
            <span className="text-[10px] text-slate-400">{monthLabel(t.month)}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

// Dokumen export Laba-Rugi — tabel & urutan sama dgn export mobile.
function plDoc(d: PL, from: string, to: string): ReportDoc {
  const money = { numeric: true, money: true };
  return {
    sectionLabel: "Laba & Rugi",
    periodLabel: reportPeriodLabel(from, to),
    tables: [
      {
        title: "Laba & Rugi",
        columns: [{ label: "Pos" }, { label: "Nilai", ...money }],
        rows: [
          ["Penjualan kotor", d.gross_sales],
          ["Diskon & potongan", -d.discounts],
          ["Penjualan bersih", d.net_sales],
          ["HPP", -d.cogs],
          ["Laba kotor", d.gross_profit],
          ["Biaya operasional", -d.expenses],
          ["Susut stok", -d.shrinkage],
          ["Laba bersih", d.net_profit],
          ["Sudah diterima", d.received],
          ["Piutang (belum diterima)", d.outstanding],
        ],
      },
      {
        title: "Biaya per Kategori",
        columns: [{ label: "Kategori" }, { label: "Jumlah", ...money }],
        rows: d.expense_by_category.map((c) => [c.category, c.amount]),
      },
      {
        title: "Tren 6 Bulan",
        columns: [
          { label: "Bulan" }, { label: "Penjualan bersih", ...money }, { label: "HPP", ...money },
          { label: "Biaya", ...money }, { label: "Laba bersih", ...money },
        ],
        rows: d.trend.map((t) => [t.month, t.net_sales, t.cogs, t.expenses, t.net_profit]),
      },
    ],
  };
}

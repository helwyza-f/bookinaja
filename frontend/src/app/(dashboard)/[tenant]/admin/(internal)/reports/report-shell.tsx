"use client";

// Kerangka bersama SEMUA laporan web - mirror struktur reports_screen.dart mobile:
//   1. ReportHeader : ← Laporan · judul · aksi (export, dsb.)
//   2. periode      : ReportPeriodBar (rentang) atau ReportAsOf (posisi kini)
//   3. ReportHero   : SATU angka utama + baris konteks + Δ vs periode lalu
//   4. ReportSection: label huruf besar (+ jumlah) lalu isi (kartu/daftar)
// Isi tiap laporan tetap kontekstual; yang seragam adalah urutan & bentuknya.
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, CalendarDays, TrendingDown, TrendingUp } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function ReportPage({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">{children}</div>;
}

export function ReportHeader({
  title,
  actions,
  backHref = "/admin/reports",
  backLabel = "Laporan",
}: {
  title: string;
  actions?: ReactNode;
  /** Drill-down (mis. detail pelanggan Piutang) kembali ke laporan induknya. */
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="space-y-1">
      <Link
        href={backHref}
        className="-ml-1 inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-sm font-medium text-slate-500 hover:text-slate-800 dark:hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        {backLabel}
      </Link>
      <div className="flex items-center justify-between gap-3">
        <h1 className="truncate text-xl font-extrabold tracking-tight text-slate-950 dark:text-white">{title}</h1>
        {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
      </div>
    </div>
  );
}

/** Pengganti bar periode untuk laporan posisi-kini (Piutang, Stok). */
export function ReportAsOf() {
  const d = new Date();
  const label = d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
  return (
    <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-sm font-extrabold text-slate-900 dark:border-white/10 dark:bg-white/[0.03] dark:text-white">
      <CalendarDays className="h-4 w-4 text-slate-400" />
      Per {label}
      <span className="ml-auto text-xs font-medium text-slate-400">Posisi saat ini</span>
    </div>
  );
}

export function ReportHero({
  caption,
  value,
  sub,
  delta,
  loading,
}: {
  caption: string;
  value: string;
  sub?: string;
  /** Persen perubahan vs periode sebelumnya (null = tak ditampilkan). */
  delta?: number | null;
  loading?: boolean;
}) {
  const up = (delta ?? 0) >= 0;
  return (
    <div className="rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-5 text-white shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold text-white/75">{caption}</span>
        {delta != null && Number.isFinite(delta) ? (
          <span
            className={cn(
              "ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold",
              up ? "bg-emerald-400/20 text-emerald-200" : "bg-rose-400/20 text-rose-200",
            )}
          >
            {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {up ? "+" : ""}
            {delta.toFixed(0)}%
          </span>
        ) : null}
      </div>
      {loading ? (
        <Skeleton className="mt-2 h-9 w-44 bg-white/20" />
      ) : (
        <div className="mt-1 text-[32px] font-black leading-tight tracking-tight">{value}</div>
      )}
      {sub ? <div className="mt-1 text-xs text-white/75">{sub}</div> : null}
    </div>
  );
}

export function ReportSection({
  label,
  count,
  action,
  children,
}: {
  label: string;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2 px-1">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</span>
        {count != null ? (
          <span className="rounded-full bg-slate-100 px-1.5 text-[10px] font-bold text-slate-500 dark:bg-white/10">{count}</span>
        ) : null}
        {action ? <span className="ml-auto">{action}</span> : null}
      </div>
      {children}
    </section>
  );
}

export function ReportCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]", className)}>
      {children}
    </div>
  );
}

/** Δ% vs periode sebelumnya - sama dgn ReportBundle.deltaPct mobile (null bila tak bermakna). */
export function deltaPct(cur: number, prev: number): number | null {
  if (!prev) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

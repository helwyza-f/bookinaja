"use client";

import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { TenantHealthStatus } from "@/lib/platform-admin";
import { cn } from "@/lib/utils";

export const HEALTH_META: Record<
  TenantHealthStatus,
  { label: string; hint: string; className: string }
> = {
  sticky: {
    label: "Sticky",
    hint: "Aktif ≥60% hari dalam 14 hari & ≥5 transaksi/minggu",
    className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
  },
  aktif: {
    label: "Aktif",
    hint: "Ada transaksi 7 hari terakhir, belum rutin",
    className: "bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30",
  },
  menurun: {
    label: "Menurun",
    hint: "Transaksi minggu ini < separuh minggu lalu",
    className: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
  },
  pasif: {
    label: "Pasif",
    hint: "Transaksi terakhir 7–14 hari lalu",
    className: "bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30",
  },
  tidur: {
    label: "Tidur",
    hint: "Tak ada transaksi > 14 hari",
    className: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30",
  },
  belum_pakai: {
    label: "Belum pakai",
    hint: "Belum pernah ada transaksi",
    className: "bg-muted text-muted-foreground border-border",
  },
};

export const HEALTH_ORDER: TenantHealthStatus[] = ["sticky", "aktif", "menurun", "pasif", "tidur", "belum_pakai"];

export function HealthBadge({ status }: { status: TenantHealthStatus }) {
  const meta = HEALTH_META[status] ?? HEALTH_META.belum_pakai;
  return (
    <span
      title={meta.hint}
      className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium", meta.className)}
    >
      {meta.label}
    </span>
  );
}

export function Trend({ now, prev }: { now: number; prev: number }) {
  if (now === prev) return <Minus className="h-3.5 w-3.5 text-muted-foreground" />;
  const up = now > prev;
  const pct = prev > 0 ? Math.round(((now - prev) / prev) * 100) : null;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs", up ? "text-emerald-600" : "text-rose-600")}>
      <Icon className="h-3.5 w-3.5" />
      {pct === null ? "baru" : `${pct > 0 ? "+" : ""}${pct}%`}
    </span>
  );
}


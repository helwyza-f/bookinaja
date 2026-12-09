"use client";

// Daftar aktivitas customer (Aktif & Riwayat) - gaya minimalis: satu kartu
// berisi baris-baris bergaris tipis, seluruh baris bisa diklik, status sebagai
// titik warna + teks (bukan badge tebal).

import Link from "next/link";
import { CalendarCheck, ChevronRight, ShoppingBag, UtensilsCrossed } from "lucide-react";
import {
  type CustomerPortalItem,
  formatPortalDate,
  formatPortalTime,
  getBookingStatusMeta,
  getOrderKindMeta,
  getOrderStatusMeta,
} from "@/lib/customer-portal";
import { cn } from "@/lib/utils";

export type ActivityEntry = { kind: "booking" | "order"; item: CustomerPortalItem };

/** Warna titik status diambil dari kelas bg-<warna>-* milik meta status. */
function toneOf(className: string) {
  const m = className.match(/bg-(emerald|blue|amber|red|rose|orange|violet|slate|sky)-/);
  const tone = m?.[1] || "slate";
  const dot: Record<string, string> = {
    emerald: "bg-emerald-500",
    blue: "bg-blue-500",
    sky: "bg-sky-500",
    amber: "bg-amber-500",
    orange: "bg-orange-500",
    red: "bg-red-500",
    rose: "bg-rose-500",
    violet: "bg-violet-500",
    slate: "bg-slate-400",
  };
  return dot[tone] || dot.slate;
}

function rupiah(n?: number) {
  return `Rp${Number(n || 0).toLocaleString("id-ID")}`;
}

export function sortEntries(entries: ActivityEntry[], dir: "asc" | "desc") {
  return [...entries].sort((a, b) => {
    const ta = new Date(a.item.date || 0).getTime();
    const tb = new Date(b.item.date || 0).getTime();
    return dir === "asc" ? ta - tb : tb - ta;
  });
}

export function ActivityList({ entries, withYear = false }: { entries: ActivityEntry[]; withYear?: boolean }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white dark:border-white/10 dark:bg-[#0b0f19]">
      <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
        {entries.map((e) => (
          <li key={`${e.kind}-${e.item.id}`}>
            <ActivityRow entry={e} withYear={withYear} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ActivityRow({ entry, withYear }: { entry: ActivityEntry; withYear: boolean }) {
  const { kind, item } = entry;
  const isOrder = kind === "order";
  const status = isOrder
    ? getOrderStatusMeta(item.status, item.payment_status, item.balance_due)
    : getBookingStatusMeta(item.status);
  const kindMeta = isOrder ? getOrderKindMeta(item) : null;
  const Icon = !isOrder ? CalendarCheck : kindMeta?.variant === "dinein" ? UtensilsCrossed : ShoppingBag;
  const href = isOrder ? `/user/me/orders/${item.id}` : `/user/me/bookings/${item.id}`;
  const when = `${formatPortalDate(item.date, withYear)}${isOrder ? "" : ` · ${formatPortalTime(item.date)}`}`;

  return (
    <Link
      href={href}
      className="group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03]"
    >
      <div
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
          isOrder
            ? "bg-orange-50 text-orange-600 dark:bg-orange-500/10 dark:text-orange-300"
            : "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300",
        )}
      >
        <Icon className="h-[18px] w-[18px]" />
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
          {item.resource || (isOrder ? "Order" : "Booking")}
        </p>
        <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
          {item.tenant_name || "Bisnis"} · {when}
        </p>
      </div>

      <div className="shrink-0 text-right">
        <p className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
          {rupiah(item.grand_total)}
        </p>
        <p className="mt-0.5 flex items-center justify-end gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span className={cn("h-1.5 w-1.5 rounded-full", toneOf(status.className))} />
          {status.label}
        </p>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 dark:text-slate-600" />
    </Link>
  );
}

export function ActivitySkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white dark:border-white/10 dark:bg-[#0b0f19]">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5 last:border-0 dark:border-white/[0.06]">
          <div className="h-10 w-10 animate-pulse rounded-xl bg-slate-100 dark:bg-white/5" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-white/5" />
            <div className="h-2.5 w-1/3 animate-pulse rounded bg-slate-100 dark:bg-white/5" />
          </div>
          <div className="h-3 w-16 animate-pulse rounded bg-slate-100 dark:bg-white/5" />
        </div>
      ))}
    </div>
  );
}

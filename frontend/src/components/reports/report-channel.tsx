"use client";

// Kanal laporan penjualan (Semua / Booking / Kasir). Izin menentukan kanal yang
// boleh dilihat: reports.finance = semua; reports.booking / reports.cashier = per
// kanal (keduanya = bebas pilih). Mode workspace ikut menyaring (pos_only tanpa
// booking, booking_only tanpa kasir). Backend tetap mengunci kanal bila staf
// hanya punya satu izin - filter di sini hanya UX. Pilihan diingat per tab.

import { useSyncExternalStore } from "react";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { hasPermission } from "@/lib/admin-access";
import { cn } from "@/lib/utils";

export type ReportChannel = "all" | "booking" | "pos";

const STORAGE_KEY = "bk.reportChannel";

// Store kecil di atas sessionStorage → semua komponen laporan sinkron.
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
function readStored(): ReportChannel {
  try {
    const v = sessionStorage.getItem(STORAGE_KEY);
    return v === "booking" || v === "pos" ? v : "all";
  } catch {
    return "all";
  }
}

export function useReportChannel() {
  const { user, appMode } = useAdminSession();
  const full = hasPermission(user, "reports.finance");
  const canBooking = appMode !== "pos_only" && (full || hasPermission(user, "reports.booking"));
  const canPos = appMode !== "booking_only" && (full || hasPermission(user, "reports.cashier"));
  const selectable = canBooking && canPos;
  const locked: ReportChannel | null = selectable ? null : canPos ? "pos" : canBooking ? "booking" : null;

  const picked = useSyncExternalStore(subscribe, readStored, () => "all" as ReportChannel);
  const setChannel = (c: ReportChannel) => {
    try {
      sessionStorage.setItem(STORAGE_KEY, c);
    } catch {
      /* abaikan */
    }
    listeners.forEach((l) => l());
  };

  const channel: ReportChannel = locked ?? picked;
  return {
    channel,
    setChannel,
    selectable,
    full,
    /** Param query untuk endpoint /reports/* ({} = semua kanal). */
    params: channel === "all" ? {} : { source: channel },
    showBooking: canBooking && channel !== "pos",
    showPos: canPos && channel !== "booking",
    /** Akhiran judul saat terkunci/terfilter: "Kasir" / "Booking" / "". */
    label: channel === "pos" ? "Kasir" : channel === "booking" ? "Booking" : "",
  };
}

export function ReportChannelFilter({
  channel,
  onChange,
}: {
  channel: ReportChannel;
  onChange: (c: ReportChannel) => void;
}) {
  const items: { key: ReportChannel; label: string }[] = [
    { key: "all", label: "Semua" },
    { key: "booking", label: "Booking" },
    { key: "pos", label: "Kasir" },
  ];
  return (
    <div className="grid h-10 grid-cols-3 rounded-xl bg-slate-100 p-1 dark:bg-white/5" role="tablist" aria-label="Kanal">
      {items.map((it) => {
        const on = channel === it.key;
        return (
          <button
            key={it.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(it.key)}
            className={cn(
              "rounded-lg text-sm font-semibold transition",
              on ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white" : "text-slate-500 hover:text-slate-700",
            )}
          >
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

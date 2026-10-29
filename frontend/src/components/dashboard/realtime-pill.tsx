"use client";

import { cn } from "@/lib/utils";
import type { RealtimeStatus } from "@/lib/realtime/use-realtime";

// Indikator status realtime ala mobile (_RealtimeDot, dashboard.dart): titik
// kecil tanpa teks — hijau (dengan glow) = aktif, kuning = menyambung ulang,
// abu = belum aktif. Label hanya di tooltip (title), bukan teks yang tampil.
export function RealtimePill({
  connected,
  status,
  className,
}: {
  connected: boolean;
  status?: RealtimeStatus;
  className?: string;
}) {
  const isReconnecting = status === "reconnecting" || status === "connecting";
  const label = connected
    ? "Realtime aktif"
    : isReconnecting
      ? "Menyambung ulang…"
      : "Realtime belum aktif";

  return (
    <span
      title={label}
      aria-label={label}
      role="status"
      className={cn("inline-flex items-center justify-center p-2", className)}
    >
      <span
        className={cn(
          "h-2.5 w-2.5 rounded-full",
          connected
            ? "bg-emerald-500 shadow-[0_0_5px_1px_rgba(16,185,129,0.5)]"
            : isReconnecting
              ? "bg-amber-500"
              : "bg-slate-300 dark:bg-slate-600",
        )}
      />
    </span>
  );
}

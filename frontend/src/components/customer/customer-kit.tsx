"use client";

// Design-kit sisi customer web — mirror langsung palet & primitive app mobile
// (theme.dart: BK.* + BKCard + Pill) supaya detail booking/order di web terasa
// SAMA & konsisten dengan mobile. Palet: accent #2F6BFF, live #12B76A,
// pend #F5A524, crit #F04438, makan #F5730A, ink #0D1526/#475069/#8A93A8,
// bg #EEF1F6, line #E2E6EE. Dark mode diturunkan (mobile light-only).

import { cn } from "@/lib/utils";

export function rupiah(value?: number | null) {
  return `Rp${Number(value || 0).toLocaleString("id-ID")}`;
}

/** Kartu putih membulat + border tipis (BKCard). */
export function BkCard({
  children,
  className,
  tone = "default",
}: {
  children: React.ReactNode;
  className?: string;
  /** Aksen kartu opsional (mis. highlight makan/aksen). */
  tone?: "default" | "accent" | "makan";
}) {
  const toneClass =
    tone === "accent"
      ? "border-[#2F6BFF]/40 bg-[#E7EFFF]/60 dark:border-[#2F6BFF]/30 dark:bg-[#2F6BFF]/10"
      : tone === "makan"
        ? "border-[#F5730A]/40 bg-[#FDEEDD]/60 dark:border-[#F5730A]/30 dark:bg-[#F5730A]/10"
        : "border-[#E2E6EE] bg-white dark:border-white/10 dark:bg-[#0b0f19]";
  return (
    <div className={cn("rounded-[1.2rem] border p-4", toneClass, className)}>{children}</div>
  );
}

export type PillTone = "live" | "pend" | "crit" | "acc" | "mut" | "makan";

const PILL_STYLES: Record<PillTone, string> = {
  live: "bg-[#E7F7EF] text-[#0f9a5b] dark:bg-[#12B76A]/15 dark:text-[#5be3a6]",
  pend: "bg-[#FEF3DA] text-[#b7791f] dark:bg-[#F5A524]/15 dark:text-[#f5c46b]",
  crit: "bg-[#FDECEA] text-[#e23b30] dark:bg-[#F04438]/15 dark:text-[#f79a92]",
  acc: "bg-[#E7EFFF] text-[#2F6BFF] dark:bg-[#2F6BFF]/15 dark:text-[#8fb3ff]",
  mut: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300",
  makan: "bg-[#FDEEDD] text-[#F5730A] dark:bg-[#F5730A]/15 dark:text-[#f7a866]",
};

/** Pill status kecil (Pill.live/pend/crit/acc/mut). */
export function StatusPill({
  label,
  tone,
  dot = false,
  className,
}: {
  label: string;
  tone: PillTone;
  /** Titik "live" berdenyut (dipakai untuk status berjalan). */
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold",
        PILL_STYLES[tone],
        className,
      )}
    >
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
      {label}
    </span>
  );
}

/** Judul seksi dalam kartu: ikon + label kecil tebal (ink2). */
export function SectionTitle({
  icon: Icon,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-1.5 text-[#475069] dark:text-slate-300">
      <Icon className="h-4 w-4" />
      <span className="text-xs font-bold">{children}</span>
    </div>
  );
}

/** Baris key–value (label kiri, nilai kanan) — mirror _row mobile. */
export function KVRow({
  label,
  value,
  strong = false,
  danger = false,
}: {
  label: string;
  value: React.ReactNode;
  strong?: boolean;
  danger?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-2 py-1.5">
      <span className="text-[13px] text-[#475069] dark:text-slate-400">{label}</span>
      <span
        className={cn(
          "text-right tabular-nums",
          strong ? "text-[15px] font-extrabold" : "text-[13.5px] font-semibold",
          danger
            ? "text-[#e23b30] dark:text-[#f79a92]"
            : "text-[#0D1526] dark:text-white",
        )}
      >
        {value}
      </span>
    </div>
  );
}

/** Ink text helpers untuk judul/isi konsisten dgn mobile. */
export const ink = "text-[#0D1526] dark:text-white";
export const ink2 = "text-[#475069] dark:text-slate-300";
export const ink3 = "text-[#8A93A8] dark:text-slate-500";

/** Empty state seragam: kartu dashed + pesan (opsional aksi), pakai token kit. */
export function EmptyState({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-[1.2rem] border border-dashed border-[#E2E6EE] bg-white px-4 py-7 text-center dark:border-white/10 dark:bg-[#0b0f19]">
      <p className={cn("text-[13px] leading-6", ink2)}>{title}</p>
      {action ? <div className="mt-3 flex justify-center">{action}</div> : null}
    </div>
  );
}

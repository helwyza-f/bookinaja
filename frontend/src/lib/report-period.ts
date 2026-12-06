"use client";

// Periode laporan - mirror state/report_period.dart mobile (preset, label,
// geser prev/next dgn span sama). Satu rentang dipakai bersama SEMUA laporan
// (seperti ReportsController mobile): disimpan di sessionStorage sehingga
// pindah dari hub ke detail tetap membawa periode yang sama.
import { useCallback, useEffect, useState } from "react";

export type ReportPreset = "today" | "yesterday" | "week" | "days30" | "month" | "custom";
export type ReportRange = { from: string; to: string; preset: ReportPreset };

export const REPORT_PRESETS: { key: Exclude<ReportPreset, "custom">; label: string }[] = [
  { key: "today", label: "Hari ini" },
  { key: "yesterday", label: "Kemarin" },
  { key: "week", label: "7 hari" },
  { key: "days30", label: "30 hari" },
  { key: "month", label: "Bulan ini" },
];

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const STORAGE_KEY = "bk.reportRange";

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
const today = () => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const isValid = (s?: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export function rangeForPreset(p: ReportPreset): ReportRange {
  const t = today();
  switch (p) {
    case "yesterday":
      return { from: iso(addDays(t, -1)), to: iso(addDays(t, -1)), preset: p };
    case "week":
      return { from: iso(addDays(t, -6)), to: iso(t), preset: p };
    case "days30":
      return { from: iso(addDays(t, -29)), to: iso(t), preset: p };
    case "month":
      return { from: iso(new Date(t.getFullYear(), t.getMonth(), 1)), to: iso(t), preset: p };
    default:
      return { from: iso(t), to: iso(t), preset: p === "custom" ? "custom" : "today" };
  }
}

export function customRange(from: string, to: string): ReportRange {
  return from <= to ? { from, to, preset: "custom" } : { from: to, to: from, preset: "custom" };
}

export const spanDays = (r: { from: string; to: string }) =>
  Math.round((parse(r.to).getTime() - parse(r.from).getTime()) / 86_400_000) + 1;

/** Label absolut ("2 Nov 2026", "1–7 Nov 2026", …) - sama dgn exportLabel mobile. */
export function rangeExportLabel(r: { from: string; to: string }): string {
  const a = parse(r.from);
  const b = parse(r.to);
  if (r.from === r.to) return `${a.getDate()} ${MONTHS[a.getMonth() + 1]} ${a.getFullYear()}`;
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth())
    return `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth() + 1]} ${b.getFullYear()}`;
  if (a.getFullYear() === b.getFullYear())
    return `${a.getDate()} ${MONTHS[a.getMonth() + 1]} – ${b.getDate()} ${MONTHS[b.getMonth() + 1]} ${b.getFullYear()}`;
  return `${a.getDate()} ${MONTHS[a.getMonth() + 1]} ${a.getFullYear()} – ${b.getDate()} ${MONTHS[b.getMonth() + 1]} ${b.getFullYear()}`;
}

/** Label tampilan: "Hari ini" / "Kemarin" / tanggal absolut (mirror label mobile). */
export function rangeLabel(r: ReportRange): string {
  if (r.preset === "today") return "Hari ini";
  if (r.preset === "yesterday") return "Kemarin";
  return rangeExportLabel(r);
}

export function prevRange(r: ReportRange): ReportRange {
  const span = spanDays(r);
  return { from: iso(addDays(parse(r.from), -span)), to: iso(addDays(parse(r.to), -span)), preset: "custom" };
}

/** null bila sudah mentok hari ini (tak boleh ke masa depan). */
export function nextRange(r: ReportRange): ReportRange | null {
  // Boleh ke masa depan (omzet booking dicatat di tanggal main/event), batas 1 tahun.
  const t = addDays(today(), 365);
  if (parse(r.to) >= t) return null;
  const span = spanDays(r);
  let nf = addDays(parse(r.from), span);
  let nt = addDays(parse(r.to), span);
  if (nt > t) nt = t;
  if (nf > nt) nf = nt;
  return { from: iso(nf), to: iso(nt), preset: "custom" };
}

function readStored(): ReportRange | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as ReportRange;
    if (!isValid(v.from) || !isValid(v.to)) return null;
    // Preset relatif dihitung ulang (mis. "Hari ini" kemarin ≠ hari ini).
    return v.preset === "custom" ? v : rangeForPreset(v.preset);
  } catch {
    return null;
  }
}

/**
 * Periode laporan bersama. [initial] (mis. from/to dari URL drill-down) menang
 * atas periode tersimpan. Default "Hari ini" - sama dgn mobile.
 */
export function useReportPeriod(initial?: { from?: string; to?: string }) {
  const [range, setRangeState] = useState<ReportRange>(() =>
    isValid(initial?.from) && isValid(initial?.to)
      ? customRange(initial!.from!, initial!.to!)
      : rangeForPreset("today"),
  );

  // Baca periode tersimpan setelah mount (hindari mismatch hidrasi SSR).
  useEffect(() => {
    if (isValid(initial?.from) && isValid(initial?.to)) return;
    const stored = readStored();
    if (stored) setRangeState(stored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setRange = useCallback((r: ReportRange) => {
    setRangeState(r);
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(r));
    } catch {
      // storage diblok → periode tetap jalan per halaman
    }
  }, []);

  const next = nextRange(range);
  return {
    range,
    setRange,
    setPreset: (p: Exclude<ReportPreset, "custom">) => setRange(rangeForPreset(p)),
    setCustom: (from: string, to: string) => setRange(customRange(from, to)),
    goPrev: () => setRange(prevRange(range)),
    goNext: next ? () => setRange(next) : undefined,
  };
}

export type ReportPeriodState = ReturnType<typeof useReportPeriod>;

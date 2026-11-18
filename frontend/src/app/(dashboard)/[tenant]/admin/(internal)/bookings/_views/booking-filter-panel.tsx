"use client";

// Panel Filter daftar booking — paritas _BookingFilterPanel mobile.
// Layar ≥768px: dialog di tengah; layar sempit (HP/potret): bottom sheet.
// Perubahan langsung berlaku; footer Reset + "Tampilkan N booking".

import { useEffect, useState, type ReactNode } from "react";
import {
  CalendarDays,
  CalendarRange,
  Check,
  Clock,
  History,
  CalendarCheck,
  MapPin,
  ArrowUpDown,
  CalendarPlus,
} from "lucide-react";
import type { DateRange } from "react-day-picker";
import { addDays, endOfDay, startOfDay } from "date-fns";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

export type RangePreset = "today" | "7days" | "custom";
export type SortMode = "schedule" | "created";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const DAYS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

/**
 * Label rentang tanggal (inklusif) — sama dgn bookingRangeLabel mobile:
 * 1 hari → "Rab, 18 Nov"; bulan sama → "18–24 Nov"; beda → "28 Nov – 4 Des".
 */
export function bookingRangeLabel(r?: { from: Date; to: Date }): string {
  if (!r) return "Pilih tanggal";
  const s = r.from;
  const e = r.to;
  const thisYear = new Date().getFullYear();
  const y = (d: Date) => (d.getFullYear() !== thisYear ? ` ${d.getFullYear()}` : "");
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(s, e)) return `${DAYS[s.getDay()]}, ${s.getDate()} ${MONTHS[s.getMonth()]}${y(s)}`;
  if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth())
    return `${s.getDate()}–${e.getDate()} ${MONTHS[e.getMonth()]}${y(e)}`;
  return `${s.getDate()} ${MONTHS[s.getMonth()]}${s.getFullYear() !== e.getFullYear() ? y(s) : ""} – ${e.getDate()} ${MONTHS[e.getMonth()]}${y(e)}`;
}

/** Rentang preset (sama dgn logika daftar): 7 hari = maju utk jadwal, mundur utk terbaru dibuat. */
export function presetRange(p: "today" | "7days", sort: SortMode) {
  const now = new Date();
  if (p === "today") return { from: startOfDay(now), to: endOfDay(now) };
  return sort === "created"
    ? { from: startOfDay(addDays(now, -6)), to: endOfDay(now) }
    : { from: startOfDay(now), to: endOfDay(addDays(now, 6)) };
}

function useWide() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

function SectionLabel({ icon: Icon, children }: { icon: typeof Clock; children: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
      <Icon className="h-3.5 w-3.5" />
      {children}
    </div>
  );
}

function OptionCard({
  on,
  icon: Icon,
  title,
  sub,
  onClick,
}: {
  on: boolean;
  icon: typeof Clock;
  title: string;
  sub: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-w-0 flex-1 flex-col items-start rounded-[14px] border px-3 py-2.5 text-left transition",
        on
          ? "border-[1.5px] border-[var(--bookinaja-600)] bg-[var(--bookinaja-50)] dark:bg-white/10"
          : "border-slate-200 bg-white hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950 dark:hover:bg-white/5",
      )}
    >
      <Icon className={cn("h-[18px] w-[18px]", on ? "text-[var(--bookinaja-600)]" : "text-slate-400")} />
      <span
        className={cn(
          "mt-1.5 w-full truncate text-[13px] font-bold",
          on ? "text-[var(--bookinaja-600)] dark:text-white" : "text-slate-900 dark:text-white",
        )}
      >
        {title}
      </span>
      <span className="mt-0.5 w-full truncate text-[11.5px] text-slate-400">{sub}</span>
    </button>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold transition",
        on
          ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)] text-white"
          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950 dark:text-slate-300",
      )}
    >
      {on ? <Check className="h-3.5 w-3.5" /> : null}
      {children}
    </button>
  );
}

export function BookingFilterPanel({
  open,
  onOpenChange,
  rangePreset,
  setRangePreset,
  customRange,
  setCustomRange,
  sortMode,
  setSortMode,
  filterResource,
  setFilterResource,
  resources,
  activeRange,
  activeFilters,
  count,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  rangePreset: RangePreset;
  setRangePreset: (v: RangePreset) => void;
  customRange: DateRange | undefined;
  setCustomRange: (v: DateRange | undefined) => void;
  sortMode: SortMode;
  setSortMode: (v: SortMode) => void;
  filterResource: string;
  setFilterResource: (v: string) => void;
  resources: string[];
  activeRange?: { from: Date; to: Date };
  activeFilters: number;
  count: number;
}) {
  const wide = useWide();
  const custom = rangePreset === "custom";

  const reset = () => {
    setRangePreset("today");
    setFilterResource("all");
    setSortMode("schedule");
    setCustomRange(undefined);
  };

  const header = (
    <div className="flex items-start justify-between gap-3 px-5 pb-1.5 pt-4">
      <div className="min-w-0">
        {wide ? (
          <DialogTitle className="text-base font-extrabold text-slate-900 dark:text-white">Filter booking</DialogTitle>
        ) : (
          <SheetTitle className="text-base font-extrabold text-slate-900 dark:text-white">Filter booking</SheetTitle>
        )}
        <p className="mt-0.5 text-xs text-slate-400">Menampilkan {bookingRangeLabel(activeRange)}</p>
      </div>
    </div>
  );

  const body = (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-3 pt-2">
      <SectionLabel icon={CalendarDays}>Waktu</SectionLabel>
      <div className="flex gap-2">
        <OptionCard
          on={rangePreset === "today"}
          icon={CalendarCheck}
          title="Hari ini"
          sub={bookingRangeLabel(presetRange("today", sortMode))}
          onClick={() => setRangePreset("today")}
        />
        <OptionCard
          on={rangePreset === "7days"}
          icon={CalendarRange}
          title="7 hari"
          sub={bookingRangeLabel(presetRange("7days", sortMode))}
          onClick={() => setRangePreset("7days")}
        />
        <OptionCard
          on={custom}
          icon={CalendarPlus}
          title="Custom"
          sub={customRange?.from ? bookingRangeLabel(activeRange) : "Pilih tanggal"}
          onClick={() => setRangePreset("custom")}
        />
      </div>
      {custom ? (
        <>
          <div className="mt-2.5 rounded-[14px] border border-slate-200 bg-white p-1 dark:border-white/10 dark:bg-slate-950">
            <Calendar
              mode="range"
              selected={customRange}
              onSelect={setCustomRange}
              defaultMonth={customRange?.from}
              numberOfMonths={1}
              weekStartsOn={1}
              className="w-full [--cell-size:2.4rem]"
            />
          </div>
          <p className="mt-1 text-[11.5px] text-slate-400">
            {!customRange?.from
              ? "Ketuk tanggal awal lalu tanggal akhir."
              : !customRange.to
                ? "Ketuk tanggal akhir (atau biarkan untuk 1 hari)."
                : `Rentang: ${bookingRangeLabel(activeRange)}`}
          </p>
        </>
      ) : null}

      <div className="mt-5">
        <SectionLabel icon={ArrowUpDown}>Urutkan</SectionLabel>
        <div className="flex gap-2">
          <OptionCard
            on={sortMode === "schedule"}
            icon={Clock}
            title="Jadwal"
            sub="Urut jam main"
            onClick={() => setSortMode("schedule")}
          />
          <OptionCard
            on={sortMode === "created"}
            icon={History}
            title="Terbaru dibuat"
            sub="Booking baru di atas"
            onClick={() => setSortMode("created")}
          />
        </div>
      </div>

      {resources.length > 0 ? (
        <div className="mt-5">
          <SectionLabel icon={MapPin}>Resource</SectionLabel>
          <div className="flex flex-wrap gap-2">
            <Chip on={filterResource === "all"} onClick={() => setFilterResource("all")}>
              Semua
            </Chip>
            {resources.map((r) => (
              <Chip key={r} on={filterResource === r} onClick={() => setFilterResource(r)}>
                {r}
              </Chip>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );

  const footer = (
    <div className="flex gap-2.5 border-t border-slate-200 bg-white px-5 py-3 dark:border-white/10 dark:bg-slate-950">
      <Button variant="outline" className="h-11 rounded-[14px]" disabled={activeFilters === 0} onClick={reset}>
        Reset
      </Button>
      <Button
        className="h-11 flex-1 rounded-[14px] bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
        onClick={() => onOpenChange(false)}
      >
        Tampilkan {count} booking
      </Button>
    </div>
  );

  if (wide) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[88vh] flex-col gap-0 overflow-hidden rounded-[20px] bg-slate-50 p-0 sm:max-w-[520px] dark:bg-slate-900">
          {header}
          {body}
          {footer}
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="flex max-h-[88vh] flex-col gap-0 rounded-t-[20px] bg-slate-50 p-0 dark:bg-slate-900"
      >
        <div className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-slate-200 dark:bg-white/15" />
        {header}
        {body}
        <div className="pb-[env(safe-area-inset-bottom)]">{footer}</div>
      </SheetContent>
    </Sheet>
  );
}

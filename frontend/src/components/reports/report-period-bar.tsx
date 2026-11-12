"use client";

// Bar periode laporan — mirror _PeriodHeader mobile: pil label (buka pemilih
// preset + rentang khusus) + panah mundur/maju dengan span yang sama.
import { useState } from "react";
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import type { DateRange } from "react-day-picker";
import { id as idLocale } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { REPORT_PRESETS, rangeExportLabel, rangeLabel, type ReportPeriodState } from "@/lib/report-period";

const toIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromIso = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

const navBtn =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-200 dark:hover:bg-white/5";

export function ReportPeriodBar({ period, className }: { period: ReportPeriodState; className?: string }) {
  const { range } = period;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>(undefined);

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) setDraft({ from: fromIso(range.from), to: fromIso(range.to) });
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-left text-sm font-extrabold text-slate-900 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.03] dark:text-white dark:hover:bg-white/5"
          >
            <CalendarDays className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="truncate">{rangeLabel(range)}</span>
            <ChevronDown className="ml-auto h-4 w-4 shrink-0 text-slate-400" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(calc(100vw-2rem),460px)] rounded-2xl p-0">
          <div className="flex flex-col sm:flex-row">
            {/* Preset cepat */}
            <div className="flex gap-1 overflow-x-auto border-b border-slate-100 p-2 sm:w-40 sm:flex-col sm:border-b-0 sm:border-r dark:border-white/10">
              {REPORT_PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    period.setPreset(p.key);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition",
                    range.preset === p.key
                      ? "bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-white/10 dark:text-white"
                      : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/5",
                  )}
                >
                  {p.label}
                  {range.preset === p.key ? <Check className="hidden h-4 w-4 sm:block" /> : null}
                </button>
              ))}
            </div>

            {/* Rentang khusus — kalender custom (bukan input native) */}
            <div className="w-full p-3 sm:w-[300px]">
              <div className="mb-1 px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Rentang khusus
              </div>
              <Calendar
                mode="range"
                locale={idLocale}
                weekStartsOn={1}
                numberOfMonths={1}
                defaultMonth={draft?.from}
                selected={draft}
                onSelect={setDraft}
                disabled={{ after: new Date(new Date().setFullYear(new Date().getFullYear() + 1)) }}
                className="mx-auto w-full max-w-[280px] p-0 [--cell-size:2.25rem]"
              />
              <div className="mt-3 flex items-center gap-2">
                <div className="min-w-0 flex-1 truncate rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:bg-white/5 dark:text-slate-200">
                  {draft?.from
                    ? rangeExportLabel({ from: toIso(draft.from), to: toIso(draft.to ?? draft.from) })
                    : "Pilih tanggal awal & akhir"}
                </div>
                <Button
                  size="sm"
                  className="rounded-lg"
                  disabled={!draft?.from}
                  onClick={() => {
                    if (!draft?.from) return;
                    period.setCustom(toIso(draft.from), toIso(draft.to ?? draft.from));
                    setOpen(false);
                  }}
                >
                  Terapkan
                </Button>
              </div>
            </div>
          </div>
        </PopoverContent>
      </Popover>
      <button type="button" aria-label="Periode sebelumnya" onClick={period.goPrev} className={navBtn}>
        <ChevronLeft className="h-4 w-4" />
      </button>
      <button
        type="button"
        aria-label="Periode berikutnya"
        disabled={!period.goNext}
        onClick={period.goNext}
        className={navBtn}
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

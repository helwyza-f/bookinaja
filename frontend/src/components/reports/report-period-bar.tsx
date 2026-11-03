"use client";

// Bar periode laporan — mirror _PeriodHeader mobile: pil label (buka pemilih
// preset + rentang khusus) + panah mundur/maju dengan span yang sama.
import { useState } from "react";
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { REPORT_PRESETS, rangeLabel, type ReportPeriodState } from "@/lib/report-period";

const navBtn =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-200 dark:hover:bg-white/5";

export function ReportPeriodBar({ period, className }: { period: ReportPeriodState; className?: string }) {
  const { range } = period;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ from: range.from, to: range.to });

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) setDraft({ from: range.from, to: range.to });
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
        <PopoverContent align="start" className="w-72 rounded-2xl p-2">
          {REPORT_PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => {
                period.setPreset(p.key);
                setOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-white/5"
            >
              {p.label}
              {range.preset === p.key ? <Check className="h-4 w-4 text-[var(--bookinaja-600)]" /> : null}
            </button>
          ))}
          <div className="mt-1 border-t border-slate-100 px-3 pb-1 pt-3 dark:border-white/10">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-500">
              Rentang khusus
              {range.preset === "custom" ? <Check className="h-4 w-4 text-[var(--bookinaja-600)]" /> : null}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="date"
                value={draft.from}
                onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
                className="h-9 rounded-lg text-xs"
              />
              <Input
                type="date"
                value={draft.to}
                onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
                className="h-9 rounded-lg text-xs"
              />
            </div>
            <Button
              size="sm"
              className="mt-2 w-full rounded-lg"
              disabled={!draft.from || !draft.to}
              onClick={() => {
                period.setCustom(draft.from, draft.to);
                setOpen(false);
              }}
            >
              Terapkan
            </Button>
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

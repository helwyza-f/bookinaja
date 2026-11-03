"use client";

// Pemilih jam custom (pengganti <input type="time"> native) — gaya sama dgn
// showBkTimePicker mobile: tampilan jam besar, grid jam 00–23 lalu grid menit
// (kelipatan 5). Selalu 24 jam. Nilai "HH:MM" (string kosong = belum diisi).
import { useState } from "react";
import { Clock3 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const two = (n: number) => String(n).padStart(2, "0");
const parse = (v: string) => {
  const [h, m] = (v || "").split(":").map(Number);
  return { h: Number.isFinite(h) ? h : 9, m: Number.isFinite(m) ? m : 0 };
};

export function TimePickerField({
  value,
  onChange,
  placeholder = "Pilih jam",
  className,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [h, setH] = useState(0);
  const [m, setM] = useState(0);
  const [minuteStep, setMinuteStep] = useState(false);

  const minutes = (() => {
    const l = Array.from({ length: 12 }, (_, i) => i * 5);
    const init = parse(value).m;
    if (value && !l.includes(init)) l.push(init);
    return l.sort((a, b) => a - b);
  })();

  const seg = (on: boolean) =>
    cn(
      "rounded-xl px-3 py-0.5 text-[44px] font-black leading-tight tabular-nums transition",
      on ? "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300" : "text-slate-900 dark:text-white",
    );
  const cell = (on: boolean) =>
    cn(
      "h-9 rounded-[10px] text-sm font-bold tabular-nums transition",
      on ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-900 hover:bg-slate-200 dark:bg-white/5 dark:text-white dark:hover:bg-white/10",
    );

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          const p = parse(value);
          setH(p.h);
          setM(p.m);
          setMinuteStep(false);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            "flex h-10 w-full items-center gap-2 rounded-md border border-input bg-background px-3 text-left text-sm font-semibold tabular-nums disabled:opacity-50",
            className,
          )}
        >
          <Clock3 className="h-4 w-4 shrink-0 text-slate-400" />
          <span className={cn(!value && "font-normal text-slate-400")}>{value || placeholder}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[300px] rounded-2xl p-4">
        <div className="flex items-center justify-center">
          <button type="button" className={seg(!minuteStep)} onClick={() => setMinuteStep(false)}>
            {two(h)}
          </button>
          <span className="text-[44px] font-black text-slate-300">:</span>
          <button type="button" className={seg(minuteStep)} onClick={() => setMinuteStep(true)}>
            {two(m)}
          </button>
        </div>
        <p className="mt-1 text-center text-xs text-slate-400">{minuteStep ? "Pilih menit" : "Pilih jam"}</p>
        <div className="mt-3 grid grid-cols-6 gap-2">
          {minuteStep
            ? minutes.map((x) => (
                <button key={x} type="button" className={cell(x === m)} onClick={() => setM(x)}>
                  {two(x)}
                </button>
              ))
            : Array.from({ length: 24 }, (_, x) => (
                <button
                  key={x}
                  type="button"
                  className={cell(x === h)}
                  onClick={() => {
                    setH(x);
                    setMinuteStep(true); // lanjut pilih menit
                  }}
                >
                  {two(x)}
                </button>
              ))}
        </div>
        <Button
          className="mt-4 h-11 w-full rounded-xl font-bold"
          onClick={() => {
            onChange(`${two(h)}:${two(m)}`);
            setOpen(false);
          }}
        >
          Pilih {two(h)}:{two(m)}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

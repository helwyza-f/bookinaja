"use client";

// Dialog input jumlah item — biar user bisa KETIK qty (mis. 50/100) tanpa klik
// "+" berkali-kali. Konsisten dengan sheet input qty di mobile
// (lib/ui/qty_input_sheet.dart): field angka besar + stepper + preset cepat.
import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const PRESETS = [6, 12, 24, 50, 100];

export function QtyInputDialog({
  open,
  name,
  current,
  max = 9999,
  onClose,
  onSubmit,
}: {
  open: boolean;
  name: string;
  current: number;
  max?: number;
  onClose: () => void;
  onSubmit: (qty: number) => void;
}) {
  const [val, setVal] = useState(String(current));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setVal(String(current));
    const t = setTimeout(() => inputRef.current?.select(), 60);
    return () => clearTimeout(t);
  }, [open, current]);

  const qty = Math.max(0, Math.min(max, parseInt(val.replace(/\D/g, "") || "0", 10)));
  const set = (v: number) => setVal(String(Math.max(0, Math.min(max, v))));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-xs overflow-hidden">
        <DialogTitle className="min-w-0 text-lg font-semibold tracking-tight text-slate-950 dark:text-white">
          Atur jumlah
        </DialogTitle>
        <p className="-mt-2 truncate text-sm text-slate-400">{name}</p>

        <div className="mt-1 flex w-full min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => set(qty - 1)}
            aria-label="Kurangi"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 transition hover:bg-blue-100 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/15"
          >
            <Minus className="h-5 w-5" strokeWidth={3} />
          </button>
          <input
            ref={inputRef}
            value={val}
            onChange={(e) => setVal(e.target.value.replace(/\D/g, "").slice(0, 5))}
            onKeyDown={(e) => {
              if (e.key === "Enter") onSubmit(qty);
            }}
            inputMode="numeric"
            size={1}
            className="h-14 w-full min-w-0 flex-1 rounded-xl bg-slate-100 text-center text-3xl font-extrabold tabular-nums text-slate-950 outline-none focus:ring-4 focus:ring-blue-600/10 dark:bg-white/5 dark:text-white"
          />
          <button
            type="button"
            onClick={() => set(qty + 1)}
            aria-label="Tambah"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 transition hover:bg-blue-100 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/15"
          >
            <Plus className="h-5 w-5" strokeWidth={3} />
          </button>
        </div>

        <div className="mt-3 flex w-full min-w-0 flex-wrap gap-2">
          {PRESETS.map((p) => {
            const active = qty === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => set(p)}
                className={cn(
                  "rounded-full border px-4 py-1.5 text-sm font-semibold transition",
                  active
                    ? "border-transparent bg-blue-600 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-200 dark:hover:bg-white/5",
                )}
              >
                {p}
              </button>
            );
          })}
        </div>

        <Button
          type="button"
          onClick={() => onSubmit(qty)}
          className={cn(
            "mt-4 h-12 w-full rounded-xl text-sm font-bold text-white",
            qty <= 0
              ? "bg-rose-600 hover:bg-rose-700"
              : "bg-blue-600 hover:bg-blue-700",
          )}
        >
          {qty <= 0 ? "Hapus item" : `Simpan · ${qty}`}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

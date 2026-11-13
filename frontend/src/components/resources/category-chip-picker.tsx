"use client";

// Pilih kategori resource via chip (gaya kategori menu): kategori yang sudah
// dipakai resource lain + "Baru". Klik chip aktif = lepas. Nilai UPPERCASE.

import { useMemo, useState } from "react";
import { Check, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function CategoryChipPicker({
  value,
  onChange,
  options,
  placeholder = "MISAL: RUANGAN / LAPANGAN",
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  placeholder?: string;
}) {
  const [adhoc, setAdhoc] = useState<string[]>([]);
  const [draft, setDraft] = useState<string | null>(null);
  const cur = value.trim().toUpperCase();
  const opts = useMemo(() => {
    const set = new Set([...options.map((o) => o.trim().toUpperCase()), ...adhoc].filter(Boolean));
    if (cur) set.add(cur);
    return [...set].sort();
  }, [options, adhoc, cur]);

  const commit = () => {
    const v = (draft || "").trim().toUpperCase();
    if (v) {
      setAdhoc((p) => (p.includes(v) ? p : [...p, v]));
      onChange(v);
    }
    setDraft(null);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {opts.map((c) => {
        const on = cur === c;
        return (
          <button
            key={c}
            type="button"
            onClick={() => onChange(on ? "" : c)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-bold tracking-wide transition",
              on
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-white/15 dark:bg-slate-900/50 dark:text-slate-200",
            )}
          >
            {on && <Check className="h-3.5 w-3.5" />}
            {c}
          </button>
        );
      })}
      {draft === null ? (
        <button
          type="button"
          onClick={() => setDraft("")}
          className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-600 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-300"
        >
          <Plus className="h-3.5 w-3.5" /> Baru
        </button>
      ) : (
        <div className="flex items-center gap-2">
          <Input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value.toUpperCase())}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setDraft(null);
              }
            }}
            placeholder={placeholder}
            className="h-9 w-56 rounded-lg text-xs font-semibold"
          />
          <Button type="button" size="sm" className="h-9" onClick={commit}>
            Tambah
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setDraft(null)}>
            Batal
          </Button>
        </div>
      )}
      {opts.length === 0 && draft === null && (
        <span className="text-xs text-slate-500">Belum ada kategori. Klik Baru untuk membuat yang pertama, atau lewati dulu.</span>
      )}
    </div>
  );
}

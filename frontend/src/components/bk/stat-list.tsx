import { cn } from "@/lib/utils";

export type StatListRow = {
  label: string;
  value: string;
  /** kelas warna titik, mis. "bg-rose-500" */
  dot?: string;
  sub?: string;
  /** kelas warna nilai, mis. "text-amber-600" */
  valueClass?: string;
};

/** Paritas StatListCard mobile: pengganti "3 kotak sejajar" — satu kartu
 *  bergaris, label kiri & nilai kanan (tak terpotong di layar sempit). */
export function StatList({ rows, className }: { rows: StatListRow[]; className?: string }) {
  return (
    <div
      className={cn(
        "divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4 dark:divide-white/5 dark:border-white/10 dark:bg-[#0f0f17]",
        className,
      )}
    >
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-3 py-3">
          {r.dot ? <span className={cn("h-2 w-2 shrink-0 rounded-full", r.dot)} /> : null}
          <div className="min-w-0 flex-1">
            <p className="text-sm text-slate-900 dark:text-white">{r.label}</p>
            {r.sub ? <p className="text-xs text-slate-400">{r.sub}</p> : null}
          </div>
          <p className={cn("shrink-0 text-sm font-semibold tabular-nums text-slate-900 dark:text-white", r.valueClass)}>
            {r.value}
          </p>
        </div>
      ))}
    </div>
  );
}

// Hero Lifetime Deal — mirror _LifetimeHero mobile: gradasi hero brand
// (biru → navy) + aksen emas, ikon ∞, dan ringkasan benefit.
import Link from "next/link";
import { Award, CheckCircle2, Infinity as InfinityIcon } from "lucide-react";
import { cn } from "@/lib/utils";

function fmtDue(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });
}

const PERKS = ["Semua fitur Pro", "Tanpa perpanjangan", "Update gratis"];

export function LifetimeHero({
  href,
  cta,
  dueDate,
}: {
  href?: string;
  cta?: string;
  // Terisi = Lifetime dibayar cicil; tampilkan batas pelunasan.
  dueDate?: string | null;
}) {
  const due = fmtDue(dueDate);
  const body = (
    <div
      className={cn(
        "relative overflow-hidden rounded-2xl border border-amber-200/35 p-4 text-white shadow-lg",
        "bg-gradient-to-br from-[var(--bookinaja-600)] to-[#12224A]",
        href ? "transition active:scale-[0.99]" : "",
      )}
    >
      {/* Watermark ∞ besar di pojok — penanda "selamanya". */}
      <InfinityIcon
        aria-hidden
        className="pointer-events-none absolute -bottom-10 -right-4 h-36 w-36 text-amber-200/10"
      />
      <div className="relative">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/60">
            Langganan
          </span>
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-200 to-amber-400 px-2.5 py-0.5 text-[10.5px] font-extrabold tracking-wider text-slate-950">
            <Award className="h-3 w-3" />
            LIFETIME
          </span>
        </div>

        <div className="mt-3 flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-200/15">
            <InfinityIcon className="h-6 w-6 text-amber-200" />
          </div>
          <div className="min-w-0">
            <div className="text-xl font-extrabold leading-tight tracking-tight">Pro Selamanya</div>
            <div className="mt-0.5 text-sm font-semibold text-amber-200">
              Lifetime Deal · sekali bayar
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {PERKS.map((p) => (
            <span
              key={p}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-amber-200" />
              {p}
            </span>
          ))}
        </div>

        {due ? (
          <div className="mt-3 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white/85">
            Pelunasan s/d <span className="text-amber-200">{due}</span>
          </div>
        ) : null}

        {href && cta ? (
          <div className="mt-4 flex items-center justify-center rounded-xl bg-amber-200 px-3.5 py-2.5 text-sm font-bold text-slate-950">
            {cta}
          </div>
        ) : null}
      </div>
    </div>
  );
  return href ? (
    <Link href={href} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

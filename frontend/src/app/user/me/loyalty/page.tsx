"use client";

// Kartu loyalti pelanggan (modul loyalti terpadu) — MIRROR app mobile: dompet
// bertumpuk ringkas (satu kartu per tenant) → ketuk untuk detail (QR + progres +
// riwayat). Poin tampil ringkas "X poin · ≈ Rp…"; stempel tampil grid dots.
// Sumber: GET /user/me/loyalty/cards.

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Gift, Sparkles } from "lucide-react";
import api from "@/lib/api";
import { EmptyState } from "@/components/customer/customer-kit";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type CardView = {
  kind: string;
  tenant_id: string;
  tenant_name: string;
  primary: { value: string; label: string };
  secondary?: string;
  progress?: { current: number; target: number };
  reward_ready: boolean;
  reward_label?: string;
  rp_per_point?: number;
};

export default function LoyaltyCardsPage() {
  const [cards, setCards] = useState<CardView[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await api.get("/user/me/loyalty/cards");
        if (!alive) return;
        setCards(res.data?.items || []);
      } catch {
        /* diam: kartu opsional */
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-3">
        {[0, 1].map((i) => (
          <Skeleton key={i} className="h-24 w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  if (cards.length === 0) {
    return (
      <EmptyState title="Belum ada kartu loyalti. Kartu muncul otomatis saat kamu bertransaksi di bisnis yang punya program loyalti." />
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-slate-500 dark:text-slate-400">
        Kumpulkan reward di bisnis yang punya program loyalti — ketuk kartu untuk
        lihat QR, progres, dan riwayat.
      </p>
      <div className="space-y-2.5">
        {cards.map((c) => (
          <LoyaltyCardRow key={c.tenant_id} card={c} />
        ))}
      </div>
    </div>
  );
}

function LoyaltyCardRow({ card }: { card: CardView }) {
  const isPoints = card.kind === "points";
  const target = Math.max(1, Math.round(card.progress?.target ?? 1));
  const current = Math.min(target, Math.round(card.progress?.current ?? 0));
  const dots = Math.min(target, 20);
  const balance = Number(card.primary?.value) || 0;
  const valueRp = isPoints ? balance * (card.rp_per_point ?? 0) : 0;
  const ready = card.reward_ready;

  return (
    <Link
      href={`/user/me/loyalty/${card.tenant_id}`}
      className={cn(
        "block rounded-2xl border bg-white p-4 transition-colors hover:border-slate-300 dark:bg-white/[0.02] dark:hover:border-white/20",
        ready
          ? "border-emerald-400 dark:border-emerald-500/40"
          : "border-slate-200 dark:border-white/10",
      )}
    >
      <div className="flex items-center gap-2">
        {isPoints && (
          <Sparkles className="h-4 w-4 shrink-0 text-amber-500" />
        )}
        {!isPoints && ready && (
          <Gift className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold text-slate-950 dark:text-white">
            {card.tenant_name || "Kartu Loyalti"}
          </div>
        </div>
        {ready ? (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            <Gift className="h-3.5 w-3.5" />
            Hadiah siap
          </span>
        ) : (
          <ChevronRight className="h-5 w-5 shrink-0 text-slate-300 dark:text-white/30" />
        )}
      </div>

      {isPoints ? (
        <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-900 dark:text-slate-200">
            {balance.toLocaleString("id-ID")} poin
          </span>
          {valueRp > 0
            ? ` · ≈ Rp${valueRp.toLocaleString("id-ID")} buat diskon`
            : " · belanja untuk mulai kumpulkan"}
        </div>
      ) : (
        <>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {Array.from({ length: dots }).map((_, i) => (
              <div
                key={i}
                className={cn(
                  "flex h-6 w-6 items-center justify-center rounded-full border text-[10px]",
                  i < current
                    ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-500)] text-white"
                    : "border-slate-300 text-slate-300 dark:border-white/20",
                )}
              >
                {i < current ? "✓" : i + 1}
              </div>
            ))}
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {current} / {target} {card.primary.label.toLowerCase()}
          </div>
        </>
      )}
    </Link>
  );
}

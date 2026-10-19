"use client";

// Kartu loyalti pelanggan (modul loyalti terpadu). Dompet bertumpuk: satu kartu
// per tenant. Tiap kartu menampilkan QR (card_token) untuk ditunjukkan ke kasir,
// progress stempel, dan status hadiah. Sumber: GET /user/me/loyalty/cards.

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Gift } from "lucide-react";
import api from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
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
  qr_token: string;
  cardholder?: string;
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
          <Skeleton key={i} className="h-48 w-full rounded-2xl" />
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
      {cards.map((c) => (
        <LoyaltyCard key={c.tenant_id} card={c} />
      ))}
    </div>
  );
}

function LoyaltyCard({ card }: { card: CardView }) {
  const target = card.progress?.target ?? 1;
  const current = card.progress?.current ?? 0;
  const dots = Math.min(Math.max(Math.round(target), 1), 20);
  return (
    <Card
      className={cn(
        "overflow-hidden",
        card.reward_ready && "border-emerald-400 dark:border-emerald-500/40",
      )}
    >
      <CardContent className="space-y-4 p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-base font-bold text-slate-950 dark:text-white">
              {card.tenant_name || "Kartu Loyalti"}
            </div>
            <div className="text-sm text-slate-500 dark:text-slate-400">
              {card.primary.value}
              {card.secondary ? ` ${card.secondary}` : ""}{" "}
              {card.primary.label.toLowerCase()}
            </div>
          </div>
          {card.reward_ready && (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <Gift className="h-3.5 w-3.5" />
              Hadiah siap
            </span>
          )}
        </div>

        <div className="flex flex-col items-center gap-3 rounded-2xl bg-slate-50 p-4 dark:bg-white/[0.03]">
          <div className="rounded-xl bg-white p-3">
            <QRCodeSVG value={card.qr_token} size={160} />
          </div>
          <div className="text-center text-xs text-slate-500 dark:text-slate-400">
            Tunjukkan ke kasir untuk tambah stempel / tebus hadiah
          </div>
        </div>

        {card.kind === "stamp" && (
          <div className="flex flex-wrap gap-1.5">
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
        )}

        {card.reward_label && (
          <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm font-semibold text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
            <Gift className="h-4 w-4 shrink-0" />
            Hadiah: {card.reward_label}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

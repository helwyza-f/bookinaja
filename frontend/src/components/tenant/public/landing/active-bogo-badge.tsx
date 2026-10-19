"use client";

import { useEffect, useState } from "react";
import { Gift } from "lucide-react";

import api from "@/lib/api";
import { cn } from "@/lib/utils";

// Badge promo BOGO (beli 1 gratis 1 di jam sama) yang sedang aktif untuk tenant.
// Informasional di landing — detail & harga pastinya muncul di ringkasan booking.
// Sumber: GET /public/bogo-promos?tenant_id=.
type PublicBogo = { buy_qty?: number; get_qty?: number };

export function ActiveBogoBadge({
  tenantId,
  className,
}: {
  tenantId?: string;
  className?: string;
}) {
  const [label, setLabel] = useState<string>("");

  useEffect(() => {
    if (!tenantId) return;
    let alive = true;
    (async () => {
      try {
        const res = await api.get(`/public/bogo-promos?tenant_id=${tenantId}`);
        if (!alive) return;
        const items: PublicBogo[] = Array.isArray(res.data?.items)
          ? res.data.items
          : [];
        if (items.length === 0) return;
        const b = Number(items[0]?.buy_qty ?? 1);
        const g = Number(items[0]?.get_qty ?? 1);
        setLabel(
          b === 1 && g === 1
            ? "Beli 1 gratis 1 di jam sama"
            : `Beli ${b} gratis ${g} di jam sama`,
        );
      } catch {
        /* diam-diam: badge opsional */
      }
    })();
    return () => {
      alive = false;
    };
  }, [tenantId]);

  if (!label) return null;

  return (
    <div
      className={cn(
        "flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-500/20 dark:bg-emerald-500/10",
        className,
      )}
    >
      <Gift className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
      <span className="text-sm font-bold text-emerald-800 dark:text-emerald-200">
        {label}
      </span>
    </div>
  );
}

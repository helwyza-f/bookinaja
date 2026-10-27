"use client";

import { useEffect, useState } from "react";
import { Gift, Info } from "lucide-react";

import api from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  BogoExplainerContent,
  bogoLabel,
  type PublicBogo,
} from "@/components/booking/bogo-explainer";

// Badge promo BOGO (beli 1 gratis 1 di jam sama) yang sedang aktif untuk tenant.
// Informasional di landing — detail & harga pastinya muncul di ringkasan booking.
// Sumber: GET /public/bogo-promos?tenant_id=.
export function ActiveBogoBadge({
  tenantId,
  className,
}: {
  tenantId?: string;
  className?: string;
}) {
  const [promo, setPromo] = useState<PublicBogo | null>(null);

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
        setPromo(items[0]);
      } catch {
        /* diam-diam: badge opsional */
      }
    })();
    return () => {
      alive = false;
    };
  }, [tenantId]);

  if (!promo) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex w-full items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-center transition-colors hover:bg-emerald-100 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/15",
            className,
          )}
        >
          <Gift className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="flex-1 text-center text-sm font-bold text-emerald-800 dark:text-emerald-200">
            {bogoLabel(promo)}
          </span>
          <Info className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-80 text-sm">
        <BogoExplainerContent promo={promo} />
      </PopoverContent>
    </Popover>
  );
}

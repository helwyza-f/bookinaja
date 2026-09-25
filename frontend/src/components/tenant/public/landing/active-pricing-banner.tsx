"use client";

import { useEffect, useState } from "react";

import api from "@/lib/api";
import { cn } from "@/lib/utils";

// Banner pengumuman aturan harga fleksibel (happy hour / jam sibuk) yang sedang
// aktif untuk tenant — dipasang sekali di level landing agar SADAR MODE: muncul
// untuk booking-only, kasir-only, maupun booking+kasir. Rule berlaku ke booking
// (harga baris dasar) dan F&B (subtotal keranjang), jadi bannernya global, bukan
// milik section menu saja. Angka pastinya tetap tampil di ringkasan/keranjang.
//
// Deteksi via /public/pricing/preview dengan subtotal probe — hanya menangkap
// rule scope 'all' (yang berlaku umum). Rule scope per-unit tetap tampil di
// ringkasan booking saat unit dipilih.
export function ActivePricingBanner({
  tenantId,
  primaryColor,
  className,
}: {
  tenantId?: string;
  primaryColor: string;
  className?: string;
}) {
  const [names, setNames] = useState<string[]>([]);
  const [delta, setDelta] = useState(0);

  useEffect(() => {
    if (!tenantId) return;
    let alive = true;
    (async () => {
      try {
        const res = await api.post("/public/pricing/preview", {
          tenant_id: tenantId,
          subtotal: 1_000_000,
        });
        if (!alive) return;
        const rules = Array.isArray(res.data?.applied_pricing_rules)
          ? (res.data.applied_pricing_rules as { name: string }[])
          : [];
        setNames(rules.map((r) => String(r.name || "").trim()).filter(Boolean));
        setDelta(Number(res.data?.pricing_rule_discount || 0));
      } catch {
        /* diam-diam: banner opsional, jangan ganggu tampilan landing */
      }
    })();
    return () => {
      alive = false;
    };
  }, [tenantId]);

  if (names.length === 0) return null;

  const isSurcharge = delta > 0;
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-2xl border px-4 py-3",
        isSurcharge && "border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/5",
        className,
      )}
      style={
        isSurcharge
          ? undefined
          : { borderColor: `${primaryColor}40`, backgroundColor: `${primaryColor}12` }
      }
      role="status"
    >
      <span className="text-lg" aria-hidden>
        {isSurcharge ? "🕒" : "🔥"}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-bold text-slate-900 dark:text-white">
          {names.join(" • ")} aktif
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {isSurcharge
            ? "Harga menyesuaikan jam ini. Rincian saat pesan."
            : "Harga spesial otomatis diterapkan saat pesan."}
        </p>
      </div>
    </div>
  );
}

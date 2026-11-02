"use client";

// Pilih promo di kasir TANPA ketik kode: daftar promo aktif yang memenuhi syarat
// untuk subtotal saat ini (GET /sales-orders/available-promos). Input kode manual
// jadi opsi terakhir. Validasi final tetap di server saat promo dipasang.
// Dipakai di keranjang kasir, detail pesanan, dan hub POS (mirror PosPromoPicker mobile).

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";

type PosPromoOption = {
  id: string;
  code: string;
  name: string;
  discount_type: string;
  discount_value: number;
  discount_amount: number;
  eligible: boolean;
  reason?: string;
};

const rupiah = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

export function PromoPicker({
  subtotal,
  customerId,
  busy,
  blockedReason,
  onApply,
  className,
}: {
  subtotal: number;
  customerId?: string | null;
  busy?: boolean;
  /** Bila terisi (reward/poin sedang dipakai) → daftar dinonaktifkan (promo XOR reward/poin). */
  blockedReason?: string | null;
  onApply: (code: string) => void;
  className?: string;
}) {
  const [items, setItems] = useState<PosPromoOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [manual, setManual] = useState(false);
  const [code, setCode] = useState("");
  const [query, setQuery] = useState(""); // filter cari (muncul saat promo banyak)

  useEffect(() => {
    let cancelled = false;
    api
      .get("/sales-orders/available-promos", {
        params: { subtotal: Math.round(subtotal), ...(customerId ? { customer_id: customerId } : {}) },
      })
      .then((res) => {
        if (cancelled) return;
        const list: PosPromoOption[] = Array.isArray(res.data?.items) ? res.data.items : [];
        setItems(list);
        if (list.length === 0) setManual(true);
      })
      .catch(() => {
        if (!cancelled) setManual(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subtotal, customerId]);

  const blocked = Boolean(blockedReason);
  // Filter cari nama/kode (kunci stabil tetap id saat apply; ini hanya tampilan).
  const q = query.trim().toLowerCase();
  const visible = q
    ? items.filter((o) => o.name.toLowerCase().includes(q) || o.code.toLowerCase().includes(q))
    : items;

  return (
    <div className={cn("space-y-2", className)}>
      {blockedReason ? (
        <div className="rounded-xl bg-slate-100 p-3 text-xs text-slate-600 dark:bg-white/5 dark:text-slate-300">
          {blockedReason}
        </div>
      ) : null}
      {loading ? (
        // Skeleton seukuran baris promo → sheet buka langsung sebesar kontennya
        // & tak "loncat" mengecil setelah data datang (paritas mobile).
        <div className="space-y-2">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-white/10"
            >
              <div className="h-9 w-14 shrink-0 animate-pulse rounded-lg bg-slate-100 dark:bg-white/10" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-3 w-28 animate-pulse rounded bg-slate-100 dark:bg-white/10" />
                <div className="h-2.5 w-20 animate-pulse rounded bg-slate-100 dark:bg-white/10" />
              </div>
              <div className="h-3 w-14 animate-pulse rounded bg-slate-100 dark:bg-white/10" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="text-xs text-slate-400">Belum ada promo aktif untuk transaksi ini.</p>
      ) : (
        <>
          {items.length > 6 ? (
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari promo (nama / kode)"
              className="mb-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-400 dark:border-white/10 dark:bg-white/5"
            />
          ) : null}
          {visible.length === 0 ? (
            <p className="text-xs text-slate-400">Tidak ada promo cocok &ldquo;{query.trim()}&rdquo;.</p>
          ) : null}
          <div className="max-h-[48vh] space-y-2 overflow-y-auto">
            {visible.map((o) => {
          const usable = o.eligible && !blocked && !busy;
          return (
            <button
              key={o.id}
              type="button"
              disabled={!usable}
              onClick={() => onApply(o.code)}
              className={cn(
                "flex w-full items-center gap-3 rounded-xl border border-slate-200 p-3 text-left dark:border-white/10",
                usable ? "hover:border-blue-400" : "opacity-55",
              )}
            >
              <span
                className={cn(
                  "flex h-11 min-w-14 shrink-0 items-center justify-center rounded-lg px-2 text-sm font-black",
                  o.eligible && !blocked
                    ? "bg-blue-50 text-blue-600 dark:bg-blue-500/10"
                    : "bg-slate-100 text-slate-400 dark:bg-white/5",
                )}
              >
                {o.discount_type === "percentage" ? `${o.discount_value}%` : rupiah(o.discount_value)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-slate-900 dark:text-white">{o.name}</span>
                <span className="block text-xs text-slate-400">
                  {o.eligible ? `Kode ${o.code}` : o.reason || "Belum memenuhi syarat"}
                </span>
              </span>
              {o.eligible && o.discount_amount > 0 ? (
                <span className="shrink-0 text-sm font-bold text-emerald-600">−{rupiah(o.discount_amount)}</span>
              ) : null}
            </button>
          );
            })}
          </div>
        </>
      )}
      {!loading && !manual ? (
        <button
          type="button"
          disabled={blocked}
          onClick={() => setManual(true)}
          className="py-1 text-xs font-semibold text-blue-600 disabled:opacity-50"
        >
          Punya kode? Ketik manual
        </button>
      ) : null}
      {manual ? (
        <div className="pt-1">
          <div className="mb-1.5 text-xs text-slate-400">Atau ketik kode promo</div>
          <div className="flex gap-2">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="KODE PROMO"
              disabled={blocked}
              onKeyDown={(e) => {
                if (e.key === "Enter" && code.trim() && !busy && !blocked) onApply(code.trim());
              }}
              className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm uppercase outline-none focus:border-blue-400 dark:border-white/10 dark:bg-white/5"
            />
            <button
              type="button"
              onClick={() => onApply(code.trim())}
              disabled={busy || blocked || !code.trim()}
              className="flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-bold text-slate-700 disabled:opacity-50 dark:border-white/10 dark:text-slate-200"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Terapkan
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

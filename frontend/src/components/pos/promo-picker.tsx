"use client";

// Pilih promo di kasir TANPA ketik kode: daftar promo aktif yang memenuhi syarat
// untuk subtotal saat ini (GET /sales-orders/available-promos). Input kode manual
// jadi opsi terakhir. Validasi final tetap di server saat promo dipasang.
// Dipakai di keranjang kasir, detail pesanan, dan hub POS (mirror PosPromoPicker mobile).

import { useEffect, useState } from "react";
import { Loader2, Plus, Tag } from "lucide-react";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { hasPermission } from "@/lib/admin-access";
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
  const [reloadKey, setReloadKey] = useState(0);
  const { user } = useAdminSession();
  const canCreate = hasPermission(user, ["promos.create"]);

  // Buat promo di tab baru (keranjang kasir tak hilang), lalu muat ulang daftar
  // saat kembali ke tab ini — padanan push PromoFormScreen di mobile.
  useEffect(() => {
    const onFocus = () => setReloadKey((k) => k + 1);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  const createPromo = () => window.open("/admin/settings/promo/new", "_blank", "noopener");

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
  }, [subtotal, customerId, reloadKey]);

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
        // Kosong → kartu ajakan "Buat promo" (mirror _emptyState mobile).
        <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white p-4 text-center dark:border-white/10 dark:bg-white/[0.03]">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
            <Tag className="h-5 w-5" />
          </span>
          <div className="mt-2 text-sm font-bold text-slate-900 dark:text-white">Belum ada promo aktif</div>
          <p className="mt-0.5 text-xs text-slate-400">
            {canCreate
              ? "Buat promo (diskon % atau nominal) — langsung bisa dipakai di order ini."
              : "Belum ada promo yang berlaku untuk transaksi ini."}
          </p>
          {canCreate ? (
            <button
              type="button"
              onClick={createPromo}
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-500"
            >
              <Plus className="h-4 w-4" />
              Buat promo
            </button>
          ) : null}
        </div>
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
        <div className="space-y-2 pt-1">
          <div className="text-xs text-slate-400">Atau ketik kode promo</div>
          <div className="relative">
            <Tag className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="mis. HEMAT10"
              disabled={blocked}
              onKeyDown={(e) => {
                if (e.key === "Enter" && code.trim() && !busy && !blocked) onApply(code.trim());
              }}
              className="h-11 w-full rounded-xl border border-transparent bg-slate-100 pl-9 pr-3 text-sm uppercase outline-none focus:border-blue-500 dark:bg-white/5"
            />
          </div>
          <button
            type="button"
            onClick={() => onApply(code.trim())}
            disabled={busy || blocked || !code.trim()}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-bold text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Terapkan kode
          </button>
        </div>
      ) : null}
      {!loading && items.length > 0 && canCreate ? (
        <button
          type="button"
          onClick={createPromo}
          className="flex items-center gap-1 py-1 text-xs font-semibold text-blue-600"
        >
          <Plus className="h-3.5 w-3.5" />
          Buat promo baru
        </button>
      ) : null}
    </div>
  );
}

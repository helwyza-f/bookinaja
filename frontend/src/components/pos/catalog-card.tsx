"use client";

import Image from "next/image";
import { Minus, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

// Kartu katalog menu - satu tampilan utk grid kasir & dialog "Tambah item/menu"
// (pesanan kasir & booking) agar konsisten; paritas `CatalogTile` mobile.

export type CatalogStock = "untracked" | "ok" | "low" | "out";

// Grid yang sama dgn katalog kasir.
export const catalogGridClass = "grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4";

// Inisial 1-2 huruf utk placeholder tanpa foto (mirror mobile).
export function catalogInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "M";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

// Status & label stok dari data mentah /fnb (track_stock, stock_qty, recipe…).
export function rawStock(m: Record<string, unknown>): { status: CatalogStock; label: string } {
  const low = m.low_stock_threshold == null ? null : Number(m.low_stock_threshold);
  if (m.has_recipe === true) {
    const p = m.recipe_portions == null ? -1 : Number(m.recipe_portions);
    if (p < 0) return { status: "untracked", label: "" };
    const label = `${Math.max(0, Math.round(p))} porsi`;
    if (p <= 0) return { status: "out", label };
    return { status: low != null && p <= low ? "low" : "ok", label };
  }
  if (m.track_stock !== true) return { status: "untracked", label: "" };
  const q = Number(m.stock_qty || 0);
  const label = `${Number.isInteger(q) ? q : q.toFixed(2)} ${m.unit ? String(m.unit) : "pcs"}`;
  if (q <= 0) return { status: "out", label };
  return { status: low != null && q <= low ? "low" : "ok", label };
}

export function CatalogCard({
  name,
  priceLabel,
  imageUrl,
  stock = "untracked",
  stockLabel = "",
  qty,
  hasOptions = false,
  disabled = false,
  onAdd,
  onDec,
  onEditQty,
}: {
  name: string;
  priceLabel: string;
  imageUrl?: string;
  stock?: CatalogStock;
  stockLabel?: string;
  qty: number;
  hasOptions?: boolean;
  disabled?: boolean;
  onAdd: () => void;
  onDec?: () => void;
  onEditQty?: () => void;
}) {
  const stepper = !hasOptions && onDec;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onAdd}
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border bg-white text-left transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white/[0.03]",
        qty > 0 ? "border-blue-500 ring-1 ring-blue-500/30" : "border-slate-200 dark:border-white/10",
      )}
    >
      <div className="relative aspect-square w-full bg-slate-100 dark:bg-white/5">
        {imageUrl ? (
          <Image src={imageUrl} alt={name} fill sizes="200px" className="object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-blue-50 to-blue-200/60 text-lg font-black tracking-wide text-blue-600">
            {catalogInitials(name)}
          </div>
        )}
        {stock !== "untracked" ? (
          <span
            className={cn(
              "absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 text-[10px] font-extrabold text-white",
              stock === "out" ? "bg-rose-500" : stock === "low" ? "bg-amber-500" : "bg-emerald-500",
            )}
          >
            {stock === "out" ? "Habis" : `Sisa ${stockLabel}`}
          </span>
        ) : null}
        <div className="absolute bottom-1.5 right-1.5" onClick={(e) => e.stopPropagation()}>
          {qty === 0 ? (
            <span
              onClick={() => !disabled && onAdd()}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl bg-blue-500 text-white shadow-md"
            >
              <Plus className="h-5 w-5" />
            </span>
          ) : !stepper ? (
            // Ber-opsi: tiap kombinasi = baris sendiri; di kartu cukup jumlah + tambah.
            <span
              role="button"
              onClick={onAdd}
              className="flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-blue-500 pl-3 pr-2 text-sm font-bold tabular-nums text-white shadow-md"
              aria-label="Tambah"
            >
              {qty}
              <Plus className="h-4 w-4" />
            </span>
          ) : (
            <div className="flex h-9 items-center gap-0.5 rounded-xl bg-white px-0.5 shadow-md">
              <span
                role="button"
                onClick={onDec}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-blue-500 text-white"
                aria-label="Kurangi"
              >
                {qty > 1 ? <Minus className="h-4 w-4" /> : <Trash2 className="h-3.5 w-3.5" />}
              </span>
              <span
                role="button"
                onClick={onEditQty}
                aria-label="Atur jumlah"
                className="flex h-8 min-w-6 cursor-pointer items-center justify-center rounded-lg px-1 text-sm font-bold tabular-nums text-slate-900 hover:bg-slate-100"
              >
                {qty}
              </span>
              <span
                role="button"
                onClick={onAdd}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-blue-500 text-white"
                aria-label="Tambah"
              >
                <Plus className="h-4 w-4" />
              </span>
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-0.5 p-2.5">
        <span className="line-clamp-1 text-[13px] font-semibold text-slate-900 dark:text-white">{name}</span>
        <span className="text-[13px] font-bold tabular-nums text-blue-600 dark:text-blue-300">{priceLabel}</span>
      </div>
    </button>
  );
}

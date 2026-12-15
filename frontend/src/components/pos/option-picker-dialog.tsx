"use client";

// Pemilih opsi menu di kasir (Wadah, gula, extra…) - PARITAS _OptionPickerSheet
// mobile (kasir.dart). Default grup wajib sudah terpilih; harga ikut terhitung.
import { useState } from "react";
import Image from "next/image";
import { Check, Minus, Plus, X, ZoomIn } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  defaultChoiceIds,
  formatDelta,
  validateChoices,
  type MenuOptionChoice,
  type MenuOptionGroup,
} from "@/lib/menu-options";

const rp = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

// variants (Fase 3): pilih ukuran/jenis dulu - harga ikut varian; id hasil =
// id varian (baris item sendiri). Kosong = menu tanpa varian.
export type PickerVariant = {
  id: string;
  name: string;
  price: number;
  soldOut?: boolean;
  /** Harga khusus opsi utk varian ini (choice_id → delta). */
  optionOverrides?: Record<string, number>;
};
export type OptionPickerTarget = {
  id: string;
  name: string;
  price: number;
  groups: MenuOptionGroup[];
  variants?: PickerVariant[];
  /** Ubah baris keranjang yg ada (tombol jadi "Simpan"). */
  edit?: { key: string; choiceIds: string[]; qty: number; variantId?: string };
  /** Detail menu (katalog publik): foto besar + deskripsi lengkap. */
  imageUrl?: string;
  description?: string;
  /** Item habis → tak bisa ditambah. */
  soldOut?: boolean;
  /** Hanya lihat detail (katalog tanpa order online): tanpa tombol tambah. */
  readOnly?: boolean;
};

export function OptionPickerDialog({
  target,
  onClose,
  onConfirm,
}: {
  target: OptionPickerTarget | null;
  onClose: () => void;
  onConfirm: (choiceIds: string[], qty: number, variantId?: string) => void;
}) {
  return (
    <Dialog open={target != null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className={cn(
          "w-[calc(100vw-2rem)] overflow-hidden p-0",
          target?.imageUrl ? "max-w-md sm:max-w-md" : "max-w-sm",
          // HP: sheet dari bawah hampir layar penuh (dulu dialog kecil → opsi
          // tinggal area scroll sempit di antara foto & tombol).
          "max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:w-screen max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-3xl",
        )}
      >
        {target ? <PickerBody key={target.edit?.key ?? target.id} target={target} onConfirm={onConfirm} /> : null}
      </DialogContent>
    </Dialog>
  );
}

// Pilihan tunggal ≤4 dgn nama pendek → chip (1 klik, dialog lebih pendek).
const asChips = (g: MenuOptionGroup) =>
  g.max_select === 1 && g.choices.length <= 4 && g.choices.every((c) => c.name.length <= 14);

function Chip({
  label,
  sub,
  on,
  soldOut,
  onClick,
}: {
  label: string;
  sub?: string;
  on: boolean;
  soldOut?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={soldOut}
      onClick={onClick}
      className={cn(
        "flex min-h-11 min-w-[88px] flex-col items-center justify-center rounded-xl border px-3.5 py-1.5 text-sm transition",
        soldOut
          ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400 dark:border-white/10 dark:bg-white/5"
          : on
            ? "border-blue-500 bg-blue-50 font-semibold text-blue-700 ring-1 ring-blue-500 dark:bg-blue-500/10 dark:text-blue-200"
            : "border-slate-200 text-slate-800 hover:bg-slate-50 dark:border-white/10 dark:text-slate-100 dark:hover:bg-white/5",
      )}
    >
      <span className={cn(soldOut && "line-through")}>{label}</span>
      {soldOut ? (
        <span className="text-[11px] font-bold text-red-500">Habis</span>
      ) : sub ? (
        <span className={cn("text-[11px] tabular-nums", on ? "text-blue-600 dark:text-blue-300" : "text-slate-400")}>{sub}</span>
      ) : null}
    </button>
  );
}

function PickerBody({
  target,
  onConfirm,
}: {
  target: OptionPickerTarget;
  onConfirm: (choiceIds: string[], qty: number, variantId?: string) => void;
}) {
  const variants = target.variants || [];
  const editing = target.edit != null;
  const [variantId, setVariantId] = useState<string>(() => {
    const want = target.edit?.variantId ?? target.id;
    const sel = variants.find((v) => v.id === want);
    if (sel && !sel.soldOut) return sel.id;
    return (variants.find((v) => !v.soldOut) ?? sel ?? variants[0])?.id ?? "";
  });
  const variant = variants.find((v) => v.id === variantId);
  const basePrice = variant ? variant.price : target.price;
  const [picked, setPicked] = useState<string[]>(() => target.edit?.choiceIds ?? defaultChoiceIds(target.groups));
  const [qty, setQty] = useState(target.edit?.qty ?? 1);
  const [tried, setTried] = useState(false);
  const [zoom, setZoom] = useState(false);
  const deltaOf = (c: MenuOptionChoice) => variant?.optionOverrides?.[c.id] ?? c.price_delta;
  const lines = target.groups.flatMap((g) => g.choices.filter((c) => picked.includes(c.id)).map((c) => ({ name: c.name, delta: deltaOf(c) })));
  const delta = lines.reduce((a, l) => a + l.delta, 0);
  const paid = lines.filter((l) => l.delta > 0);
  const error = validateChoices(target.groups, picked);
  const variantBlocked = !!variant?.soldOut;
  const missing = (g: MenuOptionGroup) => g.required && !g.choices.some((c) => picked.includes(c.id));

  const toggle = (g: MenuOptionGroup, c: MenuOptionChoice) => {
    if (c.sold_out) return;
    const choiceId = c.id;
    setPicked((cur) => {
      const inGroup = new Set(g.choices.map((c) => c.id));
      const has = cur.includes(choiceId);
      if (g.max_select === 1) {
        // Pilih-satu: ganti pilihan; grup opsional boleh dikosongkan lagi.
        const rest = cur.filter((id) => !inGroup.has(id));
        return has && !g.required ? rest : [...rest, choiceId];
      }
      if (has) return cur.filter((id) => id !== choiceId);
      const count = cur.filter((id) => inGroup.has(id)).length;
      if (g.max_select > 0 && count >= g.max_select) return cur;
      return [...cur, choiceId];
    });
  };

  const header = (title: string, hint: string, isMissing: boolean) => (
    <div className="mb-2 flex items-baseline gap-2">
      <span className="text-sm font-semibold text-slate-900 dark:text-white">{title}</span>
      <span className={cn("text-xs", isMissing ? "font-bold text-red-500" : "text-slate-400")}>
        {isMissing ? "Belum dipilih" : hint}
      </span>
    </div>
  );

  return (
    <div className="flex max-h-[85vh] flex-col max-sm:max-h-[92dvh]">
      {/* Foto, info & semua opsi dalam SATU area scroll; tombol tetap di bawah. */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {target.imageUrl ? (
        <button
          type="button"
          onClick={() => setZoom(true)}
          aria-label="Perbesar foto"
          className="group relative aspect-[4/3] w-full shrink-0 overflow-hidden bg-slate-100 dark:bg-white/5"
        >
          <Image
            src={target.imageUrl}
            alt={target.name}
            fill
            sizes="(min-width: 640px) 448px, 100vw"
            className={cn("object-cover", target.soldOut && "grayscale")}
          />
          <span className="absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white">
            <ZoomIn className="h-4 w-4" />
          </span>
        </button>
      ) : null}
      {target.imageUrl ? (
        // Dialog bertingkat (portal sendiri) - overlay fixed di dalam konten
        // dialog terkurung transform, jadi zoom wajib dialog terpisah.
        <Dialog open={zoom} onOpenChange={setZoom}>
          <DialogContent
            showCloseButton={false}
            className="h-dvh w-screen max-w-none rounded-none border-0 bg-black/95 p-0 sm:max-w-none"
            onClick={() => setZoom(false)}
          >
            <DialogTitle className="sr-only">{target.name}</DialogTitle>
            <button
              type="button"
              aria-label="Tutup foto"
              onClick={() => setZoom(false)}
              className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="relative h-full w-full">
              <Image src={target.imageUrl} alt={target.name} fill sizes="100vw" className="object-contain" />
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
      <div className="px-5 pb-2 pt-5">
        <DialogTitle className="text-lg font-semibold tracking-tight text-slate-950 dark:text-white">
          {target.name}
        </DialogTitle>
        <p className="text-sm text-slate-400">
          {rp(basePrice + delta)}
          {variant ? ` · ${variant.name}` : ""}
        </p>
        {target.description ? (
          <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-600 dark:text-slate-300">
            {target.description}
          </p>
        ) : null}
      </div>
      <div className="space-y-4 px-5 pb-3">
        {variants.length ? (
          <div>
            {header("Ukuran / varian", "Wajib · pilih 1", false)}
            <div className="flex flex-wrap gap-2">
              {variants.map((v) => (
                <Chip
                  key={v.id}
                  label={v.name}
                  sub={rp(v.price)}
                  on={v.id === variantId}
                  soldOut={v.soldOut}
                  onClick={() => setVariantId(v.id)}
                />
              ))}
            </div>
          </div>
        ) : null}
        {target.groups.map((g) => {
          const isMissing = tried && missing(g);
          const n = g.choices.filter((c) => picked.includes(c.id)).length;
          const hint = `${g.required ? "Wajib" : "Opsional"}${
            g.max_select === 1 ? " · pilih 1" : g.max_select > 1 ? ` · ${n}/${g.max_select}` : ""
          }`;
          return (
            <div key={g.id}>
              {header(g.name, hint, isMissing)}
              {asChips(g) ? (
                <div className="flex flex-wrap gap-2">
                  {g.choices.map((c) => (
                    <Chip
                      key={c.id}
                      label={c.name}
                      sub={formatDelta(deltaOf(c)) || undefined}
                      on={picked.includes(c.id)}
                      soldOut={c.sold_out}
                      onClick={() => toggle(g, c)}
                    />
                  ))}
                </div>
              ) : (
                <div
                  className={cn(
                    "divide-y divide-slate-100 rounded-xl border dark:divide-white/5",
                    isMissing ? "border-red-400" : "border-slate-200 dark:border-white/10",
                  )}
                >
                  {g.choices.map((c) => {
                    const on = picked.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={c.sold_out}
                        onClick={() => toggle(g, c)}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:hover:bg-transparent dark:hover:bg-white/5"
                      >
                        <span
                          className={cn(
                            "flex h-5 w-5 shrink-0 items-center justify-center border",
                            g.max_select === 1 ? "rounded-full" : "rounded-md",
                            c.sold_out
                              ? "border-slate-200 dark:border-white/10"
                              : on
                                ? "border-blue-500 bg-blue-500 text-white"
                                : "border-slate-300 dark:border-white/20",
                          )}
                        >
                          {on ? <Check className="h-3 w-3" /> : null}
                        </span>
                        <span
                          className={cn(
                            "flex-1 text-sm",
                            c.sold_out ? "text-slate-400 line-through" : "text-slate-800 dark:text-slate-100",
                          )}
                        >
                          {c.name}
                        </span>
                        {c.sold_out ? (
                          <span className="text-xs font-bold text-red-500">Habis</span>
                        ) : (
                          <span className="text-sm tabular-nums text-slate-500">{formatDelta(deltaOf(c))}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
      </div>
      {target.readOnly ? null : target.soldOut ? (
        <div className="border-t border-slate-100 px-5 py-4 text-center text-sm font-bold text-red-500 dark:border-white/10">
          Menu ini sedang habis
        </div>
      ) : (
      <div className="border-t border-slate-100 px-5 py-4 dark:border-white/10">
        {paid.length ? (
          <p className="mb-2 text-xs tabular-nums text-slate-400">
            {rp(basePrice)}
            {paid.map((l) => ` + ${l.name} ${Math.round(l.delta).toLocaleString("id-ID")}`).join("")}
            {qty > 1 ? `  ×${qty}` : ""}
          </p>
        ) : null}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              aria-label="Kurangi"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-7 text-center text-sm font-bold tabular-nums">{qty}</span>
            <button
              type="button"
              onClick={() => setQty((q) => Math.min(999, q + 1))}
              aria-label="Tambah"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <Button
            className={cn("h-10 flex-1 truncate rounded-xl", (error || variantBlocked) && "bg-slate-400 hover:bg-slate-400")}
            // Tetap bisa diklik saat belum lengkap → tandai grup yg kurang.
            onClick={() => {
              if (error || variantBlocked) {
                setTried(true);
                return;
              }
              onConfirm(picked, qty, variant?.id);
            }}
          >
            {variantBlocked
              ? "Varian ini habis"
              : (error ?? `${editing ? "Simpan" : "Tambah"} · ${rp((basePrice + delta) * qty)}`)}
          </Button>
        </div>
      </div>
      )}
    </div>
  );
}

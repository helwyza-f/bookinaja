"use client";

// Pemilih opsi menu di kasir (Wadah, gula, extra…) — PARITAS _OptionPickerSheet
// mobile (kasir.dart). Default grup wajib sudah terpilih; harga ikut terhitung.
import { useState } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  defaultChoiceIds,
  describeChoices,
  formatDelta,
  validateChoices,
  type MenuOptionGroup,
} from "@/lib/menu-options";

const rp = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

// variants (Fase 3): pilih ukuran/jenis dulu — harga ikut varian; id hasil =
// id varian (baris item sendiri). Kosong = menu tanpa varian.
export type PickerVariant = { id: string; name: string; price: number };
export type OptionPickerTarget = {
  id: string;
  name: string;
  price: number;
  groups: MenuOptionGroup[];
  variants?: PickerVariant[];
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
      <DialogContent className="w-[calc(100vw-2rem)] max-w-sm overflow-hidden p-0">
        {target ? <PickerBody key={target.id} target={target} onConfirm={onConfirm} /> : null}
      </DialogContent>
    </Dialog>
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
  const [variantId, setVariantId] = useState<string>(() => (variants.find((v) => v.id === target.id) ?? variants[0])?.id ?? "");
  const variant = variants.find((v) => v.id === variantId);
  const basePrice = variant ? variant.price : target.price;
  const [picked, setPicked] = useState<string[]>(() => defaultChoiceIds(target.groups));
  const [qty, setQty] = useState(1);
  const { delta } = describeChoices(target.groups, picked);
  const error = validateChoices(target.groups, picked);

  const toggle = (g: MenuOptionGroup, choiceId: string) => {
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

  return (
    <div className="flex max-h-[80vh] flex-col">
      <div className="px-5 pb-2 pt-5">
        <DialogTitle className="text-lg font-semibold tracking-tight text-slate-950 dark:text-white">
          {target.name}
        </DialogTitle>
        <p className="text-sm text-slate-400">{rp(basePrice)}</p>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-5 pb-3">
        {variants.length ? (
          <div>
            <div className="mb-1.5 flex items-baseline gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-white">Varian</span>
              <span className="text-xs text-slate-400">Wajib · pilih 1</span>
            </div>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-white/5 dark:border-white/10">
              {variants.map((v) => {
                const on = v.id === variantId;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setVariantId(v.id)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-slate-50 dark:hover:bg-white/5"
                  >
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                        on ? "border-blue-500 bg-blue-500 text-white" : "border-slate-300 dark:border-white/20",
                      )}
                    >
                      {on ? <Check className="h-3 w-3" /> : null}
                    </span>
                    <span className="flex-1 text-sm text-slate-800 dark:text-slate-100">{v.name}</span>
                    <span className="text-sm tabular-nums text-slate-500">{rp(v.price)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        {target.groups.map((g) => (
          <div key={g.id}>
            <div className="mb-1.5 flex items-baseline gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-white">{g.name}</span>
              <span className="text-xs text-slate-400">
                {g.required ? "Wajib" : "Opsional"}
                {g.max_select === 1 ? " · pilih 1" : g.max_select > 1 ? ` · maks ${g.max_select}` : ""}
              </span>
            </div>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-white/5 dark:border-white/10">
              {g.choices.map((c) => {
                const on = picked.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggle(g, c.id)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-slate-50 dark:hover:bg-white/5"
                  >
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center border",
                        g.max_select === 1 ? "rounded-full" : "rounded-md",
                        on ? "border-blue-500 bg-blue-500 text-white" : "border-slate-300 dark:border-white/20",
                      )}
                    >
                      {on ? <Check className="h-3 w-3" /> : null}
                    </span>
                    <span className="flex-1 text-sm text-slate-800 dark:text-slate-100">{c.name}</span>
                    <span className="text-sm tabular-nums text-slate-500">{formatDelta(c.price_delta)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3 border-t border-slate-100 px-5 py-4 dark:border-white/10">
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
          className="h-10 flex-1 rounded-xl"
          disabled={error != null}
          onClick={() => onConfirm(picked, qty, variant?.id)}
        >
          {error ?? `Tambah · ${rp((basePrice + delta) * qty)}`}
        </Button>
      </div>
    </div>
  );
}

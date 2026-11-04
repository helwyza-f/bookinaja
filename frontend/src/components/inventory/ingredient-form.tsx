"use client";

import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { createIngredient, type InventoryItem } from "@/lib/inventory";

export const BASE_UNITS: { value: string; label: string }[] = [
  { value: "g", label: "gram" },
  { value: "ml", label: "ml" },
  { value: "pcs", label: "pcs" },
];

/**
 * Form bahan baku baru — SATU komponen dipakai tab Bahan baku & jalan pintas
 * di editor resep (paritas mobile _IngredientCreateForm). Stok awal kosong/0
 * diberi peringatan jelas: menu yang memakai bahan ini akan tampil "Bahan habis".
 */
export function IngredientCreateForm({
  initialName = "",
  nameEditable = true,
  submitLabel = "Simpan bahan",
  onCreated,
  onCancel,
  compact = false,
}: {
  initialName?: string;
  nameEditable?: boolean;
  submitLabel?: string;
  onCreated: (item: InventoryItem) => void;
  onCancel?: () => void;
  compact?: boolean;
}) {
  const [name, setName] = useState(initialName);
  const [unit, setUnit] = useState("g");
  const [stock, setStock] = useState("");
  const [cost, setCost] = useState("");
  const [min, setMin] = useState("");
  const [busy, setBusy] = useState(false);

  const stockNum = stock.trim() ? Number(stock.replace(",", ".")) : 0;
  const noStock = !stock.trim() || stockNum === 0;

  async function submit() {
    const n = name.trim();
    if (!n) {
      toast.error("Nama bahan wajib diisi");
      return;
    }
    const money = (v: string) => (v.trim() ? Number(v.replace(/\./g, "").replace(",", ".")) : undefined);
    const dec = (v: string) => (v.trim() ? Number(v.replace(",", ".")) : undefined);
    const init = dec(stock);
    const c = money(cost);
    const m = dec(min);
    if ([init, c, m].some((x) => x != null && (Number.isNaN(x) || x < 0))) {
      toast.error("Stok awal, harga beli & ambang harus angka ≥ 0");
      return;
    }
    setBusy(true);
    try {
      const created = await createIngredient({
        name: n,
        unit,
        ...(init != null ? { initial_qty: init } : {}),
        ...(c != null ? { cost_price: c } : {}),
        ...(m != null ? { low_stock_threshold: m } : {}),
      });
      toast.success(`Bahan ${created.name} dibuat`);
      onCreated(created);
    } catch {
      toast.error("Gagal membuat bahan");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("space-y-3", !compact && "rounded-2xl border bg-card p-4")}>
      {nameEditable ? (
        <Input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void submit()}
          placeholder="Nama bahan, mis. Biji kopi Arabica"
          className="h-10"
        />
      ) : (
        <div className="text-sm">
          Bahan baru: <span className="font-semibold">{name}</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs text-muted-foreground">Satuan</span>
        {BASE_UNITS.map((u) => (
          <button
            key={u.value}
            type="button"
            onClick={() => setUnit(u.value)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-semibold",
              unit === u.value ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
            )}
          >
            {u.label}
          </button>
        ))}
        <span className="ml-1 text-[11px] text-muted-foreground">— pakai satuan terkecil agar takaran akurat</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <SuffixInput value={stock} onChange={setStock} placeholder="Stok awal" suffix={unit} />
        <SuffixInput value={cost} onChange={setCost} placeholder="Harga beli" suffix={`/${unit}`} prefix="Rp" />
        <SuffixInput value={min} onChange={setMin} placeholder="Ingatkan di" suffix={unit} />
      </div>
      {noStock ? (
        <p className="flex items-start gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
          Stok awal 0 — menu yang memakai bahan ini akan tampil “Bahan habis” sampai di-restock.
        </p>
      ) : (
        <p className="text-[11px] text-muted-foreground">Harga beli dipakai menghitung HPP (opsional).</p>
      )}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
            Batal
          </Button>
        )}
        <Button size="sm" onClick={submit} disabled={busy}>
          {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1.5 h-3.5 w-3.5" />}
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}

function SuffixInput({
  value,
  onChange,
  placeholder,
  suffix,
  prefix,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  suffix: string;
  prefix?: string;
}) {
  return (
    <div className="relative">
      {prefix && (
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{prefix}</span>
      )}
      <Input
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cn("h-9 pr-12", prefix && "pl-8")}
      />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{suffix}</span>
    </div>
  );
}

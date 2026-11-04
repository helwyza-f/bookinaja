"use client";

import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { createIngredient, fmtNum, purchaseUnits, type InventoryItem } from "@/lib/inventory";

export const BASE_UNITS: { value: string; label: string; hint: string }[] = [
  { value: "g", label: "gram", hint: "berat" },
  { value: "ml", label: "ml", hint: "cairan" },
  { value: "pcs", label: "pcs", hint: "hitungan" },
];

/** Satuan beli terpilih: preset (kg, liter, lusin, …) atau kemasan isi N. */
export type BuyUnit = { key: string; label: string; factor: number };

export const parseNum = (v: string) => {
  const t = v.trim();
  if (!t) return undefined;
  // "240.000" (ribuan id) atau "1,5" (desimal id) → number
  const norm = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(",", ".");
  const n = Number(norm);
  return Number.isFinite(n) ? n : NaN;
};

/**
 * Pilih satuan BELI untuk bahan dgn satuan dasar [base] — preset keluarga
 * (kg/ons/gram, liter/ml, pcs/lusin) atau "Kemasan" isi N satuan dasar.
 * Paritas mobile `BuyUnitPicker`.
 */
export function BuyUnitPicker({
  base,
  value,
  onChange,
}: {
  base: string;
  value: BuyUnit;
  onChange: (u: BuyUnit) => void;
}) {
  const presets = purchaseUnits(base);
  const isPack = value.key === "pack";
  const [packName, setPackName] = useState(isPack ? value.label : "pack");
  const [packSize, setPackSize] = useState(isPack ? String(value.factor) : "");
  const emitPack = (name: string, size: string) => {
    const f = parseNum(size);
    onChange({ key: "pack", label: name.trim() || "pack", factor: f && f > 0 ? f : 1 });
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {presets.map((p) => (
          <Chip key={p.key} on={value.key === p.key} onClick={() => onChange(p)}>
            {p.label}
          </Chip>
        ))}
        <Chip on={isPack} onClick={() => emitPack(packName, packSize)}>
          Kemasan…
        </Chip>
      </div>
      {isPack && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">1</span>
          <Input
            value={packName}
            onChange={(e) => {
              setPackName(e.target.value);
              emitPack(e.target.value, packSize);
            }}
            placeholder="pack / dus / karton"
            className="h-8 w-32"
          />
          <span className="text-muted-foreground">isi</span>
          <Input
            inputMode="decimal"
            value={packSize}
            onChange={(e) => {
              setPackSize(e.target.value);
              emitPack(packName, e.target.value);
            }}
            placeholder="50"
            className="h-8 w-20"
          />
          <span className="text-muted-foreground">{base}</span>
        </div>
      )}
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-semibold transition",
        on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}

function FieldLabel({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <div className="text-xs font-semibold text-foreground">
      {children}{" "}
      {required ? (
        <span className="text-rose-600">*</span>
      ) : (
        <span className="font-normal text-muted-foreground">(opsional)</span>
      )}
    </div>
  );
}

/**
 * Form bahan baku baru — dipakai tab Bahan baku & jalan pintas di editor resep.
 * Wajib: nama + satuan pakai. Opsional: satuan beli, stok, harga, ambang —
 * diisi dlm SATUAN BELI lalu dikonversi ke satuan pakai (ditampilkan "= …").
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
  const [base, setBase] = useState("g");
  const [buy, setBuy] = useState<BuyUnit>(purchaseUnits("g")[0]);
  const [stock, setStock] = useState("");
  const [cost, setCost] = useState("");
  const [min, setMin] = useState("");
  const [busy, setBusy] = useState(false);

  const stockN = parseNum(stock);
  const costN = parseNum(cost);
  const minN = parseNum(min);
  const stockBase = stockN && stockN > 0 ? stockN * buy.factor : 0;
  const costBase = costN && costN > 0 ? costN / buy.factor : 0;
  const minBase = minN && minN > 0 ? minN * buy.factor : undefined;
  const sameUnit = buy.factor === 1;

  function changeBase(b: string) {
    setBase(b);
    setBuy(purchaseUnits(b)[0]);
  }

  async function submit() {
    const n = name.trim();
    if (!n) {
      toast.error("Nama bahan wajib diisi");
      return;
    }
    if ([stockN, costN, minN].some((x) => x != null && (Number.isNaN(x) || x < 0))) {
      toast.error("Stok, harga & ambang harus angka ≥ 0");
      return;
    }
    if (buy.key === "pack" && buy.factor <= 1) {
      toast.error(`Isi kemasan (dalam ${base}) wajib diisi`);
      return;
    }
    setBusy(true);
    try {
      const created = await createIngredient({
        name: n,
        unit: base,
        initial_qty: stockBase,
        cost_price: Math.round(costBase * 100) / 100,
        low_stock_threshold: minBase ?? null,
        purchase_unit: buy.factor !== 1 ? buy.label : "",
        purchase_factor: buy.factor,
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
    <div className={cn("space-y-4", !compact && "rounded-2xl border bg-card p-4")}>
      {nameEditable ? (
        <div className="space-y-1.5">
          <FieldLabel required>Nama bahan</FieldLabel>
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="mis. Biji kopi Arabica"
            className="h-10"
          />
        </div>
      ) : (
        <div className="text-sm">
          Bahan baru: <span className="font-semibold">{name}</span>
        </div>
      )}

      <div className="space-y-1.5">
        <FieldLabel required>Dipakai di resep dalam</FieldLabel>
        <div className="flex flex-wrap gap-1.5">
          {BASE_UNITS.map((u) => (
            <Chip key={u.value} on={base === u.value} onClick={() => changeBase(u.value)}>
              {u.label} <span className="font-normal opacity-70">· {u.hint}</span>
            </Chip>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">Satuan terkecil yang dipotong tiap porsi terjual.</p>
      </div>

      <div className="space-y-1.5">
        <FieldLabel>Biasanya beli per</FieldLabel>
        <BuyUnitPicker base={base} value={buy} onChange={setBuy} />
        {!sameUnit && (
          <p className="text-[11px] text-muted-foreground">
            1 {buy.label} = {fmtNum(buy.factor)} {base}. Stok & harga di bawah diisi per {buy.label}.
          </p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <FieldLabel>Stok sekarang</FieldLabel>
          <SuffixInput value={stock} onChange={setStock} placeholder="0" suffix={buy.label} />
          {!sameUnit && stockBase > 0 && <Hint>= {fmtNum(stockBase)} {base}</Hint>}
        </div>
        <div className="space-y-1.5">
          <FieldLabel>Harga beli</FieldLabel>
          <SuffixInput value={cost} onChange={setCost} placeholder="0" prefix="Rp" suffix={`/${buy.label}`} />
          {costBase > 0 && <Hint>= Rp{fmtNum(costBase)} / {base}</Hint>}
        </div>
        <div className="space-y-1.5">
          <FieldLabel>Ingatkan bila tinggal</FieldLabel>
          <SuffixInput value={min} onChange={setMin} placeholder="0" suffix={buy.label} />
          {!sameUnit && minBase != null && <Hint>= {fmtNum(minBase)} {base}</Hint>}
        </div>
      </div>

      {stockBase <= 0 ? (
        <p className="flex items-start gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
          Stok 0 — kasir tetap bisa jual, tapi stok bahan ini jadi minus sampai diisi.
        </p>
      ) : (
        <p className="text-[11px] text-muted-foreground">Harga beli dipakai menghitung modal per porsi (HPP).</p>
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

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-[11px] font-medium text-primary">{children}</p>;
}

export function SuffixInput({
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
        className={cn("h-9 pr-16", prefix && "pl-8")}
      />
      <span className="absolute right-3 top-1/2 max-w-[56px] -translate-y-1/2 truncate text-xs text-muted-foreground">{suffix}</span>
    </div>
  );
}

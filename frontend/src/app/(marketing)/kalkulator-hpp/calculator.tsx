"use client";

import { useState } from "react";
import Link from "next/link";
import { MessageCircle, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { bookinajaWaLink } from "@/lib/brand";

type Row = {
  id: number;
  name: string;
  buyPrice: string; // harga beli kemasan (Rp)
  buyQty: string; // isi kemasan (dlm satuan dasar)
  unit: string;
  use: string; // takaran per porsi (satuan sama)
};

const UNITS = ["g", "ml", "pcs"];

const EXAMPLE: Row[] = [
  { id: 1, name: "Biji kopi", buyPrice: "180000", buyQty: "1000", unit: "g", use: "18" },
  { id: 2, name: "Susu UHT", buyPrice: "19000", buyQty: "1000", unit: "ml", use: "150" },
  { id: 3, name: "Gula aren", buyPrice: "30000", buyQty: "1000", unit: "g", use: "20" },
  { id: 4, name: "Cup + tutup", buyPrice: "45000", buyQty: "50", unit: "pcs", use: "1" },
];

const num = (s: string) => {
  const n = Number(String(s).replace(/[^\d.,]/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const rp = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

export function HppCalculator() {
  const [menu, setMenu] = useState("Kopi susu aren");
  const [rows, setRows] = useState<Row[]>(EXAMPLE);
  const [price, setPrice] = useState("22000");
  const [target, setTarget] = useState(30);

  const lines = rows.map((r) => {
    const qty = num(r.buyQty);
    const cost = qty > 0 ? (num(r.buyPrice) / qty) * num(r.use) : 0;
    return { ...r, cost };
  });
  const hpp = lines.reduce((a, l) => a + l.cost, 0);
  const sell = num(price);
  const foodCost = sell > 0 ? (hpp / sell) * 100 : 0;
  const margin = sell - hpp;
  const suggested =
    target > 0 ? Math.ceil(hpp / (target / 100) / 500) * 500 : 0;
  const tone =
    foodCost === 0
      ? "text-slate-500"
      : foodCost <= 35
        ? "text-emerald-600"
        : foodCost <= 45
          ? "text-amber-600"
          : "text-rose-600";

  const update = (id: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const waText = [
    `Halo Bookinaja, saya baru hitung HPP "${menu}":`,
    ...lines.map((l) => `- ${l.name}: ${l.use} ${l.unit} = ${rp(l.cost)}`),
    `HPP/porsi: ${rp(hpp)} · harga jual ${rp(sell)} · food cost ${foodCost.toFixed(0)}%`,
    "Saya mau dibantu atur stok & resep supaya HPP terhitung otomatis.",
  ].join("\n");

  return (
    <div className="mt-10 grid gap-6 lg:grid-cols-[1fr_320px]">
      <section className="rounded-2xl border border-border bg-card p-5 md:p-6">
        <label className="text-sm font-semibold text-foreground">Nama menu</label>
        <Input
          value={menu}
          onChange={(e) => setMenu(e.target.value)}
          className="mt-1.5 h-11"
        />

        <div className="mt-6 hidden grid-cols-[1.4fr_1fr_0.8fr_0.7fr_0.8fr_0.9fr_36px] gap-2 px-1 text-xs font-semibold text-slate-500 md:grid">
          <span>Bahan</span>
          <span>Harga beli (Rp)</span>
          <span>Isi kemasan</span>
          <span>Satuan</span>
          <span>Per porsi</span>
          <span className="text-right">Biaya</span>
          <span />
        </div>
        <div className="mt-2 space-y-3">
          {lines.map((r) => (
            <div
              key={r.id}
              className="grid grid-cols-2 gap-2 rounded-xl border border-border p-3 md:grid-cols-[1.4fr_1fr_0.8fr_0.7fr_0.8fr_0.9fr_36px] md:items-center md:border-0 md:p-0"
            >
              <Input
                aria-label="Bahan"
                placeholder="Bahan"
                value={r.name}
                onChange={(e) => update(r.id, { name: e.target.value })}
                className="col-span-2 h-11 md:col-span-1"
              />
              <Input
                aria-label="Harga beli"
                inputMode="numeric"
                placeholder="Harga beli"
                value={r.buyPrice}
                onChange={(e) => update(r.id, { buyPrice: e.target.value })}
                className="h-11"
              />
              <Input
                aria-label="Isi kemasan"
                inputMode="decimal"
                placeholder="Isi"
                value={r.buyQty}
                onChange={(e) => update(r.id, { buyQty: e.target.value })}
                className="h-11"
              />
              <select
                aria-label="Satuan"
                value={r.unit}
                onChange={(e) => update(r.id, { unit: e.target.value })}
                className="h-11 rounded-md border border-input bg-background px-2 text-sm"
              >
                {UNITS.map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
              <Input
                aria-label="Takaran per porsi"
                inputMode="decimal"
                placeholder="Per porsi"
                value={r.use}
                onChange={(e) => update(r.id, { use: e.target.value })}
                className="h-11"
              />
              <span className="self-center text-right text-sm font-semibold text-foreground">
                {rp(r.cost)}
              </span>
              <button
                type="button"
                aria-label="Hapus bahan"
                onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}
                className="flex h-11 w-9 items-center justify-center justify-self-end rounded-md text-slate-400 hover:bg-muted hover:text-rose-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
        <Button
          variant="outline"
          className="mt-4 h-11"
          onClick={() =>
            setRows((rs) => [
              ...rs,
              { id: Date.now(), name: "", buyPrice: "", buyQty: "", unit: "g", use: "" },
            ])
          }
        >
          <Plus className="mr-2 h-4 w-4" /> Tambah bahan
        </Button>
        <p className="mt-3 text-xs text-slate-500">
          Contoh: susu UHT dibeli Rp19.000 isi 1.000 ml, dipakai 150 ml per
          gelas → biaya Rp2.850.
        </p>
      </section>

      <aside className="h-fit space-y-4 lg:sticky lg:top-28">
        <div className="rounded-2xl bg-[#070b1a] p-5 text-white">
          <p className="text-xs font-bold uppercase tracking-wider text-white/60">
            HPP per porsi
          </p>
          <p className="mt-1 text-3xl font-bold">{rp(hpp)}</p>

          <label className="mt-5 block text-xs font-semibold text-white/70">
            Harga jual (Rp)
          </label>
          <Input
            inputMode="numeric"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="mt-1.5 h-11 border-white/20 bg-white/10 text-white"
          />
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-white/70">Food cost</dt>
              <dd className={`font-bold ${tone.replace("text-slate-500", "text-white")}`}>
                {foodCost.toFixed(1)}%
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-white/70">Margin kotor / porsi</dt>
              <dd className="font-bold">{rp(margin)}</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="text-sm font-semibold text-foreground">Saran harga jual</p>
          <div className="mt-3 flex items-center gap-3">
            <input
              type="range"
              min={20}
              max={50}
              step={1}
              value={target}
              onChange={(e) => setTarget(Number(e.target.value))}
              className="flex-1 accent-blue-600"
              aria-label="Target food cost"
            />
            <span className="w-12 text-right text-sm font-semibold">{target}%</span>
          </div>
          <p className="mt-1 text-xs text-slate-500">Target food cost (umumnya 25–35%)</p>
          <p className="mt-3 text-2xl font-bold text-foreground">{rp(suggested)}</p>
        </div>

        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-900 dark:bg-blue-950/40">
          <p className="text-sm font-semibold text-foreground">
            Capek hitung ulang tiap harga bahan naik?
          </p>
          <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-300">
            Di Bookinaja, pasang resep sekali, modal per porsi terhitung
            otomatis dan stok bahan terpotong setiap menu terjual.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <Link href="/signup?mode=pos_only&utm_source=tool&utm_campaign=kalkulator-hpp">
              <Button className="h-11 w-full bg-blue-600 text-white hover:bg-blue-700">
                Coba gratis
              </Button>
            </Link>
            <a href={bookinajaWaLink(waText, "kalkulator-hpp")} target="_blank" rel="noopener noreferrer">
              <Button variant="outline" className="h-11 w-full">
                <MessageCircle className="mr-2 h-4 w-4" />
                Kirim hasil & tanya via WA
              </Button>
            </a>
          </div>
        </div>
      </aside>
    </div>
  );
}

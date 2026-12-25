"use client";

// Kelola opsi bersama menu (Wadah: Gelas/Cup, level gula, extra shot…) -
// varian hibrida Fase 1. PARITAS screens/menu_options_screen.dart mobile.
// Grup dipasang ke kategori; pengecualian / pemasangan per menu dari form menu.
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, GripVertical, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { listIngredients, type InventoryItem } from "@/lib/inventory";
import { formatDelta, parseOptionCatalog, type MenuOptionGroup, type OptionCatalog } from "@/lib/menu-options";

type DraftStock = { ingredient_id: string; name: string; unit: string; qty: string };
type DraftChoice = { id?: string; name: string; price: string; is_default: boolean; stock: DraftStock[] };
type Draft = {
  id?: string;
  name: string;
  required: boolean;
  multi: boolean;
  max: string;
  active: boolean;
  choices: DraftChoice[];
  categories: string[];
  itemLinks: { fnb_item_id: string; exclude: boolean }[];
};

const emptyDraft = (): Draft => ({
  name: "",
  required: true,
  multi: false,
  max: "",
  active: true,
  choices: [
    { name: "", price: "", is_default: true, stock: [] },
    { name: "", price: "", is_default: false, stock: [] },
  ],
  categories: [],
  itemLinks: [],
});

function toDraft(g: MenuOptionGroup, cat: OptionCatalog): Draft {
  const links = cat.links.filter((l) => l.group_id === g.id);
  return {
    id: g.id,
    name: g.name,
    required: g.required,
    multi: g.max_select !== 1,
    max: g.max_select > 1 ? String(g.max_select) : "",
    active: g.is_active !== false,
    choices: g.choices.map((c) => ({
      id: c.id,
      name: c.name,
      price: c.price_delta ? String(Math.round(c.price_delta)) : "",
      is_default: c.is_default,
      stock: (c.stock || []).map((st) => ({
        ingredient_id: st.ingredient_id,
        name: st.ingredient_name || "",
        unit: st.unit,
        qty: String(st.qty).replace(".", ","),
      })),
    })),
    categories: links.filter((l) => l.category).map((l) => String(l.category)),
    itemLinks: links
      .filter((l) => l.fnb_item_id)
      .map((l) => ({ fnb_item_id: String(l.fnb_item_id), exclude: l.exclude })),
  };
}

async function fetchAll(): Promise<{ catalog: OptionCatalog; categories: string[] }> {
  try {
    const [opt, menu] = await Promise.all([api.get("/fnb/option-groups"), api.get("/fnb")]);
    const items: { category?: string }[] = Array.isArray(menu.data) ? menu.data : [];
    return {
      catalog: parseOptionCatalog(opt.data),
      categories: Array.from(new Set(items.map((i) => String(i.category || "").trim()).filter(Boolean))),
    };
  } catch {
    toast.error("Gagal memuat opsi");
    return { catalog: { groups: [], links: [] }, categories: [] };
  }
}

export default function MenuOptionsPage() {
  const [catalog, setCatalog] = useState<OptionCatalog | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);

  const load = useCallback(() => {
    void fetchAll().then((r) => {
      setCatalog(r.catalog);
      setCategories(r.categories);
    });
  }, []);

  useEffect(() => {
    let alive = true;
    void fetchAll().then((r) => {
      if (!alive) return;
      setCatalog(r.catalog);
      setCategories(r.categories);
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-[820px] space-y-4 px-3 pb-32 pt-3 md:px-4">
      <div className="space-y-1">
        <Link
          href="/admin/fnb"
          className="-ml-1 inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-sm font-medium text-slate-500 hover:text-slate-800 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Menu
        </Link>
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-xl font-extrabold tracking-tight text-slate-950 dark:text-white">Opsi menu</h1>
          <Button size="sm" className="rounded-xl" onClick={() => setDraft(emptyDraft())}>
            <Plus className="mr-1.5 h-4 w-4" />
            Grup opsi
          </Button>
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Pilihan yang dipakai banyak menu, mis. Wadah (Gelas / Cup +Rp2.750), level gula, extra shot. Pasang ke
          kategori; kecualikan menu tertentu dari form menu.
        </p>
      </div>

      {catalog == null ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : catalog.groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 px-4 py-10 text-center text-sm text-slate-500 dark:border-white/10">
          Belum ada grup opsi.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-white/[0.02]">
          {catalog.groups.map((g) => {
            const links = catalog.links.filter((l) => l.group_id === g.id);
            const cats = links.filter((l) => l.category).map((l) => l.category);
            const items = links.filter((l) => l.fnb_item_id && !l.exclude).length;
            const excl = links.filter((l) => l.exclude).length;
            const where = [
              cats.length ? cats.join(", ") : "",
              items ? `${items} menu` : "",
              excl ? `kecuali ${excl} menu` : "",
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setDraft(toDraft(g, catalog))}
                className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-white/5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={cn("text-sm font-semibold", g.is_active === false ? "text-slate-400" : "text-slate-900 dark:text-white")}>
                      {g.name}
                    </span>
                    <span className="text-xs text-slate-400">
                      {g.required ? "Wajib" : "Opsional"} · {g.max_select === 1 ? "pilih 1" : g.max_select > 1 ? `maks ${g.max_select}` : "bebas"}
                      {g.is_active === false ? " · nonaktif" : ""}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {g.choices.map((c) => `${c.name}${c.price_delta > 0 ? ` ${formatDelta(c.price_delta)}` : ""}`).join(" · ")}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-400">{where || "Belum dipasang ke menu"}</div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <GroupDialog
        draft={draft}
        categories={categories}
        onClose={() => setDraft(null)}
        onSaved={() => {
          setDraft(null);
          load();
        }}
      />
    </div>
  );
}

function GroupDialog({
  draft,
  categories,
  onClose,
  onSaved,
}: {
  draft: Draft | null;
  categories: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={draft != null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-md overflow-hidden p-0">
        {draft ? <GroupForm key={draft.id || "new"} initial={draft} categories={categories} onSaved={onSaved} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function GroupForm({ initial, categories, onSaved }: { initial: Draft; categories: string[]; onSaved: () => void }) {
  const [d, setD] = useState<Draft>(initial);
  const [saving, setSaving] = useState(false);
  // Bahan utk efek stok (modul Stok aktif). null = tak tersedia → editor disembunyikan.
  const [ingredients, setIngredients] = useState<InventoryItem[] | null>(null);
  useEffect(() => {
    let alive = true;
    listIngredients("", true)
      .then((r) => alive && setIngredients(r))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const allCats = useMemo(() => Array.from(new Set([...categories, ...initial.categories])), [categories, initial.categories]);
  const set = (patch: Partial<Draft>) => setD((cur) => ({ ...cur, ...patch }));
  const setChoice = (i: number, patch: Partial<DraftChoice>) =>
    setD((cur) => ({
      ...cur,
      choices: cur.choices.map((c, j) => {
        if (j === i) return { ...c, ...patch };
        // Pilih-satu: hanya satu default.
        if (patch.is_default && !cur.multi) return { ...c, is_default: false };
        return c;
      }),
    }));

  const save = async () => {
    const choices = d.choices.filter((c) => c.name.trim());
    if (!d.name.trim()) return toast.error("Nama grup wajib diisi");
    if (choices.length === 0) return toast.error("Tambahkan minimal satu pilihan");
    const body = {
      name: d.name.trim(),
      required: d.required,
      max_select: d.multi ? Math.max(0, parseInt(d.max || "0", 10) || 0) : 1,
      is_active: d.active,
      choices: choices.map((c) => ({
        ...(c.id ? { id: c.id } : {}),
        name: c.name.trim(),
        price_delta: parseInt(c.price.replace(/\D/g, "") || "0", 10),
        is_default: c.is_default,
        stock: c.stock
          .filter((st) => st.ingredient_id && Number(st.qty.replace(",", ".")) > 0)
          .map((st) => ({ ingredient_id: st.ingredient_id, qty: Number(st.qty.replace(",", ".")), unit: st.unit })),
      })),
      links: [
        ...d.categories.map((category) => ({ category })),
        ...d.itemLinks.map((l) => ({ fnb_item_id: l.fnb_item_id, exclude: l.exclude })),
      ],
    };
    setSaving(true);
    try {
      if (d.id) await api.put(`/fnb/option-groups/${d.id}`, body);
      else await api.post("/fnb/option-groups", body);
      toast.success("Opsi tersimpan");
      onSaved();
    } catch (e) {
      toast.error((e as { response?: { data?: { error?: string } } })?.response?.data?.error || "Gagal menyimpan opsi");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!d.id || !(await confirmAction({ title: `Hapus grup "${d.name}"?`, description: "Pesanan lama tetap menyimpan pilihannya.", confirmLabel: "Hapus", destructive: true }))) return;
    setSaving(true);
    try {
      await api.delete(`/fnb/option-groups/${d.id}`);
      toast.success("Grup opsi dihapus");
      onSaved();
    } catch {
      toast.error("Gagal menghapus");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex max-h-[85vh] flex-col">
      <div className="px-5 pb-2 pt-5">
        <DialogTitle className="text-lg font-semibold tracking-tight">{d.id ? "Ubah grup opsi" : "Grup opsi baru"}</DialogTitle>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-5 pb-4">
        <Input value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="Nama grup, mis. Wadah" className="h-10 rounded-xl" />

        <div className="space-y-2">
          <Row label="Wajib dipilih" hint="Kasir & pelanggan harus memilih; default terpilih otomatis.">
            <Switch checked={d.required} onCheckedChange={(v) => set({ required: v })} />
          </Row>
          <Row label="Boleh pilih lebih dari satu" hint={d.multi ? "Kosongkan batas = bebas." : "Hanya satu pilihan."}>
            <Switch checked={d.multi} onCheckedChange={(v) => set({ multi: v })} />
          </Row>
          {d.multi ? (
            <Input
              value={d.max}
              onChange={(e) => set({ max: e.target.value.replace(/\D/g, "") })}
              placeholder="Maksimal pilihan (opsional)"
              inputMode="numeric"
              className="h-9 rounded-xl"
            />
          ) : null}
          <Row label="Aktif">
            <Switch checked={d.active} onCheckedChange={(v) => set({ active: v })} />
          </Row>
        </div>

        <div>
          <div className="mb-1.5 text-sm font-semibold">Pilihan</div>
          <div className="space-y-2">
            {d.choices.map((c, i) => (
              <div key={i} className="space-y-1.5">
              <div className="flex items-center gap-2">
                <GripVertical className="h-4 w-4 shrink-0 text-slate-300" />
                <Input
                  value={c.name}
                  onChange={(e) => setChoice(i, { name: e.target.value })}
                  placeholder={i === 0 ? "mis. Gelas" : "mis. Cup"}
                  className="h-9 min-w-0 flex-1 rounded-lg"
                />
                <div className="relative w-28 shrink-0">
                  <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">+Rp</span>
                  <Input
                    value={c.price ? Number(c.price).toLocaleString("id-ID") : ""}
                    onChange={(e) => setChoice(i, { price: e.target.value.replace(/\D/g, "") })}
                    placeholder="0"
                    inputMode="numeric"
                    className="h-9 rounded-lg pl-9 text-right tabular-nums"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setChoice(i, { is_default: !c.is_default })}
                  className={cn(
                    "h-9 shrink-0 rounded-lg border px-2 text-xs font-semibold",
                    c.is_default
                      ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-200"
                      : "border-slate-200 text-slate-400 dark:border-white/10",
                  )}
                >
                  Default
                </button>
                <button
                  type="button"
                  aria-label="Hapus pilihan"
                  onClick={() => set({ choices: d.choices.filter((_, j) => j !== i) })}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-white/5"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              {ingredients ? (
                <ChoiceStockEditor
                  stock={c.stock}
                  ingredients={ingredients}
                  onChange={(stock) => setChoice(i, { stock })}
                />
              ) : null}
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => set({ choices: [...d.choices, { name: "", price: "", is_default: false, stock: [] }] })}
            className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-blue-600 dark:text-blue-300"
          >
            <Plus className="h-4 w-4" />
            Tambah pilihan
          </button>
        </div>

        <div>
          <div className="text-sm font-semibold">Pasang ke kategori</div>
          <p className="mb-2 text-xs text-slate-500">Semua menu di kategori ini otomatis punya opsi ini, termasuk menu baru.</p>
          {allCats.length === 0 ? (
            <p className="text-xs text-slate-400">Belum ada kategori menu.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {allCats.map((cat) => {
                const on = d.categories.some((c) => c.toLowerCase() === cat.toLowerCase());
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() =>
                      set({
                        categories: on
                          ? d.categories.filter((c) => c.toLowerCase() !== cat.toLowerCase())
                          : [...d.categories, cat],
                      })
                    }
                    className={cn(
                      "h-8 rounded-lg border px-3 text-xs font-medium transition",
                      on
                        ? "border-blue-500 bg-blue-500 text-white"
                        : "border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300",
                    )}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          )}
          {d.itemLinks.length ? (
            <p className="mt-2 text-xs text-slate-400">
              + {d.itemLinks.filter((l) => !l.exclude).length} menu dipasang langsung
              {d.itemLinks.some((l) => l.exclude) ? `, ${d.itemLinks.filter((l) => l.exclude).length} menu dikecualikan` : ""} (atur dari
              form menu).
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-slate-100 px-5 py-4 dark:border-white/10">
        {d.id ? (
          <Button variant="ghost" className="rounded-xl text-rose-600" onClick={remove} disabled={saving}>
            Hapus
          </Button>
        ) : null}
        <Button className="ml-auto h-10 rounded-xl px-5" onClick={save} disabled={saving}>
          Simpan
        </Button>
      </div>
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-sm text-slate-800 dark:text-slate-100">{label}</div>
        {hint ? <div className="text-xs text-slate-500">{hint}</div> : null}
      </div>
      {children}
    </div>
  );
}

// Efek stok satu pilihan: mis. Cup → potong 1 pcs "cup 14oz" per porsi.
function ChoiceStockEditor({
  stock,
  ingredients,
  onChange,
}: {
  stock: DraftStock[];
  ingredients: InventoryItem[];
  onChange: (s: DraftStock[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const used = new Set(stock.map((s) => s.ingredient_id));
  return (
    <div className="ml-6 space-y-1">
      {stock.map((st, j) => (
        <div key={st.ingredient_id} className="flex items-center gap-2 text-xs text-slate-500">
          <span className="min-w-0 flex-1">Potong stok · {st.name}</span>
          <Input
            value={st.qty}
            onChange={(e) =>
              onChange(stock.map((x, k) => (k === j ? { ...x, qty: e.target.value.replace(/[^\d,]/g, "") } : x)))
            }
            inputMode="decimal"
            className="h-7 w-16 rounded-md px-2 text-right text-xs tabular-nums"
          />
          <span className="w-8">{st.unit}</span>
          <button
            type="button"
            aria-label="Hapus efek stok"
            onClick={() => onChange(stock.filter((_, k) => k !== j))}
            className="text-slate-400 hover:text-rose-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      {adding ? (
        <select
          autoFocus
          defaultValue=""
          onBlur={() => setAdding(false)}
          onChange={(e) => {
            const ing = ingredients.find((x) => x.id === e.target.value);
            if (ing) onChange([...stock, { ingredient_id: ing.id, name: ing.name, unit: ing.unit || "pcs", qty: "1" }]);
            setAdding(false);
          }}
          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-white/10 dark:bg-white/5"
        >
          <option value="" disabled>
            Pilih bahan / item stok…
          </option>
          {ingredients
            .filter((x) => !used.has(x.id))
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({x.unit || "pcs"})
              </option>
            ))}
        </select>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="text-xs font-semibold text-slate-400 hover:text-blue-600"
        >
          + Potong stok
        </button>
      )}
    </div>
  );
}

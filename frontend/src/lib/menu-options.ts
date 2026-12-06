// Opsi bersama menu (varian hibrida Fase 1) - PARITAS lib/models/menu_option.dart.
// Grup opsi (mis. Wadah: Gelas +0 / Cup +2.750) berlaku per menu; harga final
// dihitung server, di sini hanya utk tampilan keranjang.

export type MenuOptionChoice = {
  id: string;
  name: string;
  price_delta: number;
  is_default: boolean;
  is_active?: boolean;
  // Efek stok (katalog admin): bahan dipotong per porsi bila pilihan ini dipilih.
  stock?: ChoiceStock[];
  /** Bahan pilihan ini habis (server) → "Habis", tak bisa dipilih. */
  sold_out?: boolean;
};

export type ChoiceStock = { ingredient_id: string; ingredient_name?: string; qty: number; unit: string };

export type MenuOptionGroup = {
  id: string;
  name: string;
  required: boolean;
  max_select: number; // 0 = tanpa batas
  is_active?: boolean;
  choices: MenuOptionChoice[];
};

/** Snapshot pilihan di baris order (sales_order_items.metadata.options). */
export type SelectedOption = {
  group_id: string;
  group: string;
  choice_id: string;
  choice: string;
  price_delta: number;
};

export function parseOptionGroups(raw: unknown): MenuOptionGroup[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((g) => {
      const o = g as Record<string, unknown>;
      const choices = Array.isArray(o.choices) ? (o.choices as Record<string, unknown>[]) : [];
      return {
        id: String(o.id || ""),
        name: String(o.name || ""),
        required: o.required === true,
        max_select: Number(o.max_select ?? 1),
        is_active: o.is_active !== false,
        choices: choices.map((c) => ({
          id: String(c.id || ""),
          name: String(c.name || ""),
          price_delta: Number(c.price_delta || 0),
          is_default: c.is_default === true,
          is_active: c.is_active !== false,
          sold_out: c.sold_out === true,
        })),
      };
    })
    .filter((g) => g.id && g.choices.length > 0);
}

/** Pilihan awal: default di grup wajib (sama dgn fallback server). */
export function defaultChoiceIds(groups: MenuOptionGroup[]): string[] {
  const out: string[] = [];
  for (const g of groups) {
    if (!g.required) continue;
    const defs = g.choices.filter((c) => c.is_default && !c.sold_out);
    out.push(...(g.max_select === 1 ? defs.slice(0, 1) : defs).map((c) => c.id));
  }
  return out;
}

/** Validasi sisi klien (server tetap memvalidasi ulang). null = valid. */
export function validateChoices(groups: MenuOptionGroup[], ids: string[]): string | null {
  const set = new Set(ids);
  for (const g of groups) {
    const n = g.choices.filter((c) => set.has(c.id)).length;
    if (g.required && n === 0) return `Pilih ${g.name} dulu`;
    if (g.max_select > 0 && n > g.max_select) return `${g.name} maksimal ${g.max_select} pilihan`;
  }
  return null;
}

/** Label pilihan + total tambahan harga, urut sesuai grup. */
export function describeChoices(groups: MenuOptionGroup[] | undefined, ids: string[]) {
  const set = new Set(ids);
  const labels: string[] = [];
  const receiptLabels: string[] = []; // utk nota: "Cup (+2.750)"
  let delta = 0;
  for (const g of groups || []) {
    for (const c of g.choices) {
      if (!set.has(c.id)) continue;
      labels.push(c.name);
      receiptLabels.push(choiceLabel(c.name, c.price_delta));
      delta += c.price_delta;
    }
  }
  return { labels, receiptLabels, delta };
}

/** Kunci keranjang: menu + kombinasi pilihan → baris terpisah per kombinasi. */
export const cartKey = (itemId: string, choiceIds: string[] = []) =>
  choiceIds.length ? `${itemId}|${[...choiceIds].sort().join(",")}` : itemId;

export function parseCartKey(key: string): { id: string; choiceIds: string[] } {
  const [id, rest] = key.split("|");
  return { id, choiceIds: rest ? rest.split(",").filter(Boolean) : [] };
}

/** Opsi tersimpan di metadata baris order → daftar label ("Cup"). */
export function optionLabelsFromMetadata(metadata: unknown): string[] {
  let m = metadata;
  if (typeof m === "string") {
    try {
      m = JSON.parse(m);
    } catch {
      return [];
    }
  }
  const opts = (m as { options?: SelectedOption[] } | null)?.options;
  return Array.isArray(opts)
    ? opts.map((o) => (o.choice ? choiceLabel(String(o.choice), Number(o.price_delta || 0)) : "")).filter(Boolean)
    : [];
}

/** Pecah label [choiceLabel] ("Cup (+2.750)") → pilihan gratis & berbayar. */
export function splitOptionLabels(labels: string[]) {
  const free: string[] = [];
  const paid: { name: string; delta: number }[] = [];
  for (const l of labels) {
    const m = /^(.*) \(\+([\d.]+)\)$/.exec(l);
    const d = m ? Number(m[2].replace(/\./g, "")) : 0;
    if (m && d > 0) paid.push({ name: m[1], delta: d });
    else free.push(l);
  }
  return { free, paid };
}

/** Label pilihan berharga: "Cup (+2.750)"; gratis → nama saja. */
export const choiceLabel = (name: string, delta: number) =>
  delta > 0 ? `${name} (+${Math.round(delta).toLocaleString("id-ID")})` : name;

export const formatDelta = (v: number) => (v > 0 ? `+Rp${Math.round(v).toLocaleString("id-ID")}` : "");

// ── Admin: katalog grup opsi (GET /fnb/option-groups) ────────────────────────

export type OptionLink = { id: string; group_id: string; fnb_item_id?: string | null; category?: string | null; exclude: boolean };
export type OptionCatalog = { groups: MenuOptionGroup[]; links: OptionLink[] };

export function parseOptionCatalog(raw: unknown): OptionCatalog {
  const o = (raw || {}) as { groups?: unknown; links?: unknown };
  // Admin melihat SEMUA grup (termasuk nonaktif / belum ada pilihan).
  const groups = Array.isArray(o.groups)
    ? (o.groups as Record<string, unknown>[]).map((g) => ({
        id: String(g.id || ""),
        name: String(g.name || ""),
        required: g.required === true,
        max_select: Number(g.max_select ?? 1),
        is_active: g.is_active !== false,
        choices: (Array.isArray(g.choices) ? (g.choices as Record<string, unknown>[]) : []).map((c) => ({
          id: String(c.id || ""),
          name: String(c.name || ""),
          price_delta: Number(c.price_delta || 0),
          is_default: c.is_default === true,
          is_active: c.is_active !== false,
          stock: (Array.isArray(c.stock) ? (c.stock as Record<string, unknown>[]) : []).map((st) => ({
            ingredient_id: String(st.ingredient_id || ""),
            ingredient_name: String(st.ingredient_name || ""),
            qty: Number(st.qty || 0),
            unit: String(st.unit || ""),
          })),
        })),
      }))
    : [];
  const links = Array.isArray(o.links) ? (o.links as OptionLink[]) : [];
  return { groups, links };
}

const normCat = (s?: string | null) => String(s || "").trim().toLowerCase();

/** Grup yg berlaku utk menu (sama dgn fnboption.applicable server). */
export function groupIdsForItem(cat: OptionCatalog, itemId: string | null, category: string): string[] {
  const out: string[] = [];
  for (const g of cat.groups) {
    const ls = cat.links.filter((l) => l.group_id === g.id);
    const direct = itemId != null && ls.some((l) => l.fnb_item_id === itemId && !l.exclude);
    const excluded = itemId != null && ls.some((l) => l.fnb_item_id === itemId && l.exclude);
    const byCat = ls.some((l) => l.category != null && normCat(l.category) === normCat(category));
    if (direct || (byCat && !excluded)) out.push(g.id);
  }
  return out;
}

// ── Varian per menu (Fase 3) ────────────────────────────────────────────────
// Varian = item menu sendiri (harga/stok/resep sendiri) di bawah menu induk;
// induk = varian default. GET /fnb → item.variants (≥2, termasuk induk).

export type MenuVariant = {
  id: string;
  name: string; // label, mis. "1L"
  item_name: string; // nama baris, mis. "BW CLASSIC 1L"
  price: number;
  is_available: boolean;
  is_default: boolean;
  track_stock?: boolean;
  stock_qty?: number;
  low_stock_threshold?: number | null;
  unit?: string;
  has_recipe?: boolean;
  recipe_portions?: number;
  /** Harga khusus opsi khusus varian ini (choice_id → delta). */
  option_overrides?: Record<string, number>;
};

export function parseVariants(raw: unknown): MenuVariant[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Record<string, unknown>[])
    .map((v) => ({
      id: String(v.id || ""),
      name: String(v.name || ""),
      item_name: String(v.item_name || v.name || ""),
      price: Number(v.price || 0),
      is_available: v.is_available !== false,
      is_default: v.is_default === true,
      track_stock: v.track_stock === true,
      stock_qty: Number(v.stock_qty || 0),
      low_stock_threshold: v.low_stock_threshold == null ? null : Number(v.low_stock_threshold),
      unit: v.unit ? String(v.unit) : "pcs",
      has_recipe: v.has_recipe === true,
      recipe_portions: v.recipe_portions == null ? -1 : Number(v.recipe_portions),
      option_overrides:
        v.option_overrides && typeof v.option_overrides === "object"
          ? (v.option_overrides as Record<string, number>)
          : undefined,
    }))
    .filter((v) => v.id);
}

/** Grup opsi dgn harga khusus varian (choice_id → delta) diterapkan. */
export function withOverrides(groups: MenuOptionGroup[] | undefined, ov?: Record<string, number>): MenuOptionGroup[] {
  if (!groups || !ov || !Object.keys(ov).length) return groups || [];
  return groups.map((g) => ({
    ...g,
    choices: g.choices.map((c) => (ov[c.id] != null ? { ...c, price_delta: Number(ov[c.id]) } : c)),
  }));
}

/** Varian yang bisa dipilih (tersedia). Kosong = menu tanpa varian. */
export const sellableVariants = (vs: MenuVariant[] | undefined) =>
  (vs || []).length >= 2 ? (vs || []).filter((v) => v.is_available) : [];

/** "Rp20.000" atau "Rp20.000–125.000" utk kartu menu ber-varian. */
export function priceRangeLabel(base: number, vs: MenuVariant[] | undefined) {
  const list = sellableVariants(vs);
  const fmt = (n: number) => Math.round(n).toLocaleString("id-ID");
  if (list.length < 2) return `Rp${fmt(base)}`;
  const prices = list.map((v) => v.price);
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  return lo === hi ? `Rp${fmt(lo)}` : `Rp${fmt(lo)}–${fmt(hi)}`;
}

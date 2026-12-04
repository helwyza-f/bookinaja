// Klien & tipe modul Inventory (stok) sisi tenant — mirror mobile
// lib/models/inventory.dart + lib/repositories/inventory_repository.dart.
// Endpoint di /admin/inventory/*, gated backend via inventory.read/adjust/opname
// dan plan Pro+. Endpoint balikan 409 bila modul mati.
import api from "@/lib/api";

const num = (v: unknown): number =>
  typeof v === "number" ? v : Number.parseFloat(String(v ?? "")) || 0;
const int = (v: unknown): number => Math.round(num(v));
const str = (v: unknown): string => (v == null ? "" : String(v));

export type InventorySettings = {
  inventory_enabled: boolean;
  inventory_allow_negative: boolean;
  inventory_auto_out_of_stock: boolean;
};

// status turunan item: untracked | ok | low | out
export type InventoryItem = {
  id: string;
  name: string;
  category: string;
  kind: string;
  sku: string | null;
  unit: string;
  track_stock: boolean;
  stock_qty: number;
  low_stock_threshold: number | null;
  cost_price: number;
  /** Harga jual & dijual-tidaknya (dari daftar stok) — untuk untung per menu. */
  price?: number;
  is_sellable?: boolean;
  /** Satuan beli terakhir yg dipakai (mis. "kg" ×1000); "" = belum pernah. */
  purchase_unit: string;
  purchase_factor: number;
  is_available: boolean;
  /** Pernah ada mutasi stok. false = baru dilacak & belum pernah diisi. */
  has_movements: boolean;
  status: string;
};

/** Baru dilacak & belum pernah diisi → tampil "Belum diisi", bukan "Habis". */
export const isFreshTracked = (it: InventoryItem) => !it.has_movements && it.stock_qty === 0;

/** Menipis/habis yang perlu ditindak (item baru dilacak tidak dihitung). */
export const needsRestock = (it: InventoryItem) =>
  (it.status === "low" || it.status === "out") && !isFreshTracked(it);

export type StockMovement = {
  id: string;
  delta: number;
  reason: string; // restock|sale|void_return|opname_adjust|waste|manual
  ref_type: string | null;
  unit_cost: number | null;
  note: string;
  actor_name: string;
  created_at: string | null;
  /** Stok sesudah mutasi ini (dihitung server; benar walau dipaginasi). */
  balance_after: number | null;
};

export type OpnameSession = {
  id: string;
  status: string; // open|closed|cancelled
  started_by_name: string;
  started_at: string | null;
  closed_by_name: string;
  closed_at: string | null;
  note: string;
};

export type OpnameLine = {
  id: string;
  item_id: string;
  item_name: string;
  unit: string;
  purchase_unit: string;
  purchase_factor: number;
  system_qty: number;
  counted_qty: number | null;
  variance: number | null;
  note: string;
};

export type OpnameView = {
  session: OpnameSession | null;
  lines: OpnameLine[];
};

export type RecipeMenu = {
  item_id: string;
  name: string;
  category: string;
  portions: number; // -1 = n/a
  hpp_per_portion: number;
  line_count: number;
  bottleneck_name: string;
  item_price: number;
  ingredient_ids: string[]; // bahan yg dipakai resep ini
};

function toItem(j: Record<string, unknown>): InventoryItem {
  return {
    id: str(j.id),
    name: str(j.name),
    category: str(j.category),
    kind: str(j.kind) || "other",
    sku: j.sku == null || String(j.sku).trim() === "" ? null : str(j.sku),
    unit: str(j.unit) || "pcs",
    track_stock: j.track_stock === true,
    stock_qty: num(j.stock_qty),
    low_stock_threshold:
      j.low_stock_threshold == null ? null : num(j.low_stock_threshold),
    cost_price: num(j.cost_price),
    purchase_unit: str(j.purchase_unit),
    purchase_factor: num(j.purchase_factor) || 1,
    is_available: j.is_available !== false,
    has_movements: j.has_movements !== false,
    status: str(j.status) || "untracked",
  };
}

function toOpnameView(res: unknown): OpnameView {
  const map = (res && typeof res === "object" ? res : {}) as Record<string, unknown>;
  const sess = map.session as Record<string, unknown> | null;
  const lines = Array.isArray(map.lines) ? (map.lines as Record<string, unknown>[]) : [];
  return {
    session: sess
      ? {
          id: str(sess.id),
          status: str(sess.status) || "open",
          started_by_name: str(sess.started_by_name),
          started_at: sess.started_at ? str(sess.started_at) : null,
          closed_by_name: str(sess.closed_by_name),
          closed_at: sess.closed_at ? str(sess.closed_at) : null,
          note: str(sess.note),
        }
      : null,
    lines: lines.map((l) => ({
      id: str(l.id),
      item_id: str(l.item_id),
      item_name: str(l.item_name),
      unit: str(l.unit) || "pcs",
      purchase_unit: str(l.purchase_unit),
      purchase_factor: num(l.purchase_factor) || 1,
      system_qty: num(l.system_qty),
      counted_qty: l.counted_qty == null ? null : num(l.counted_qty),
      variance: l.variance == null ? null : num(l.variance),
      note: str(l.note),
    })),
  };
}

export async function getInventorySettings(): Promise<InventorySettings> {
  const { data } = await api.get("/admin/inventory/settings");
  return {
    inventory_enabled: data?.inventory_enabled === true,
    inventory_allow_negative: data?.inventory_allow_negative === true,
    inventory_auto_out_of_stock: data?.inventory_auto_out_of_stock === true,
  };
}

export async function updateInventorySettings(
  patch: Partial<InventorySettings>,
): Promise<InventorySettings> {
  const { data } = await api.put("/admin/inventory/settings", patch);
  return {
    inventory_enabled: data?.inventory_enabled === true,
    inventory_allow_negative: data?.inventory_allow_negative === true,
    inventory_auto_out_of_stock: data?.inventory_auto_out_of_stock === true,
  };
}

export async function listInventoryItems(opts?: {
  trackedOnly?: boolean;
  search?: string;
}): Promise<InventoryItem[]> {
  const params = new URLSearchParams();
  if (opts?.trackedOnly) params.set("tracked", "1");
  if (opts?.search?.trim()) params.set("search", opts.search.trim());
  const qs = params.toString();
  const { data } = await api.get(`/admin/inventory/items${qs ? `?${qs}` : ""}`);
  const list = Array.isArray(data?.items) ? data.items : [];
  return list.map(toItem);
}

export async function adjustStock(body: {
  item_id: string;
  delta: number;
  reason: "restock" | "waste" | "manual";
  unit_cost?: number;
  note?: string;
  purchase_unit?: string;
  purchase_factor?: number;
  /** Restock: catat juga sbg pembelian (Pengeluaran "Pembelian stok"). */
  purchase?: { record: boolean; amount?: number; vendor?: string; payment_method?: string };
}): Promise<InventoryItem> {
  const { data } = await api.post("/admin/inventory/movements", {
    unit_cost: 0,
    note: "",
    ...body,
  });
  return toItem(data ?? {});
}

export async function setTracking(
  itemId: string,
  body: { track_stock: boolean; unit?: string; low_stock_threshold?: number | null; cost_price?: number },
): Promise<InventoryItem> {
  const { data } = await api.put(`/admin/inventory/items/${itemId}/track`, {
    unit: "",
    low_stock_threshold: null,
    ...body,
  });
  return toItem(data ?? {});
}

export async function listMovements(itemId: string, limit = 100): Promise<StockMovement[]> {
  return (await listMovementsPage(itemId, { limit })).rows;
}

/** Kartu stok berhalaman. dir: "in" | "out" | "" (semua); total = sesuai filter. */
export async function listMovementsPage(
  itemId: string,
  { limit = 30, offset = 0, dir = "" }: { limit?: number; offset?: number; dir?: "" | "in" | "out" } = {},
): Promise<{ rows: StockMovement[]; total: number }> {
  const p = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (dir) p.set("dir", dir);
  const { data } = await api.get(`/admin/inventory/items/${itemId}/movements?${p.toString()}`);
  const list = Array.isArray(data?.movements) ? data.movements : [];
  const rows: StockMovement[] = list.map((m: Record<string, unknown>) => ({
    id: str(m.id),
    delta: num(m.delta),
    reason: str(m.reason),
    ref_type: m.ref_type == null ? null : str(m.ref_type),
    unit_cost: m.unit_cost == null ? null : int(m.unit_cost),
    note: str(m.note),
    actor_name: str(m.actor_name),
    created_at: m.created_at == null ? null : str(m.created_at),
    balance_after: m.balance_after == null ? null : num(m.balance_after),
  }));
  return { rows, total: typeof data?.total === "number" ? data.total : rows.length };
}

export async function currentOpname(): Promise<OpnameView> {
  const { data } = await api.get("/admin/inventory/opname/current");
  return toOpnameView(data);
}

export async function openOpname(note = ""): Promise<OpnameView> {
  const { data } = await api.post("/admin/inventory/opname/open", { note });
  return toOpnameView(data);
}

export async function saveOpnameLine(body: {
  item_id: string;
  counted_qty: number;
  note?: string;
  purchase_unit?: string;
  purchase_factor?: number;
}): Promise<void> {
  await api.put("/admin/inventory/opname/line", { note: "", ...body });
}

export async function closeOpname(): Promise<OpnameView> {
  const { data } = await api.post("/admin/inventory/opname/close");
  return toOpnameView(data);
}

export async function cancelOpname(): Promise<void> {
  await api.post("/admin/inventory/opname/cancel");
}

export async function opnameHistory(limit = 20): Promise<OpnameView[]> {
  const { data } = await api.get(`/admin/inventory/opname/history?limit=${limit}`);
  const list = Array.isArray(data?.sessions) ? data.sessions : [];
  return list.map(toOpnameView);
}

export async function listRecipeMenus(): Promise<RecipeMenu[]> {
  const { data } = await api.get("/admin/inventory/recipe-menus");
  const list = Array.isArray(data?.menus) ? data.menus : [];
  return list.map((m: Record<string, unknown>) => ({
    item_id: str(m.item_id),
    name: str(m.name),
    category: str(m.category),
    portions: m.portions == null ? -1 : num(m.portions),
    hpp_per_portion: int(m.hpp_per_portion),
    line_count: int(m.line_count),
    bottleneck_name: str(m.bottleneck_name),
    item_price: int(m.item_price),
    ingredient_ids: Array.isArray(m.ingredient_ids) ? (m.ingredient_ids as unknown[]).map(String) : [],
  }));
}

// ---------- Resep / Bahan baku (Fase 2 / BOM) ----------

export type RecipeLine = {
  ingredient_id: string;
  qty: number;
  unit: string;
  note: string;
  ingredient_name: string;
  ingredient_unit: string;
  stock_qty: number;
  cost_price: number;
};

export type Recipe = {
  item_id: string;
  is_active: boolean;
  yield_qty: number;
  note: string;
  lines: RecipeLine[];
  portions: number; // -1 = n/a
  hpp_per_portion: number;
  item_price: number;
  bottleneck_name: string;
};

function toRecipeLine(j: Record<string, unknown>): RecipeLine {
  return {
    ingredient_id: str(j.ingredient_id),
    qty: num(j.qty),
    unit: str(j.unit),
    note: str(j.note),
    ingredient_name: str(j.ingredient_name),
    ingredient_unit: str(j.ingredient_unit),
    stock_qty: num(j.stock_qty),
    cost_price: int(j.cost_price),
  };
}

function toRecipe(j: Record<string, unknown>): Recipe {
  const lines = Array.isArray(j.lines) ? (j.lines as Record<string, unknown>[]) : [];
  return {
    item_id: str(j.item_id),
    is_active: j.is_active !== false,
    yield_qty: j.yield_qty == null ? 1 : num(j.yield_qty),
    note: str(j.note),
    lines: lines.map(toRecipeLine),
    portions: j.portions == null ? -1 : num(j.portions),
    hpp_per_portion: int(j.hpp_per_portion),
    item_price: int(j.item_price),
    bottleneck_name: str(j.bottleneck_name),
  };
}

// null bila item belum ber-resep.
export async function getRecipe(itemId: string): Promise<Recipe | null> {
  const { data } = await api.get(`/admin/inventory/items/${itemId}/recipe`);
  if (!data || data.recipe === null) return null;
  return toRecipe(data);
}

export async function upsertRecipe(
  itemId: string,
  body: {
    is_active: boolean;
    lines: { ingredient_id: string; qty: number; unit: string; note?: string }[];
    yield_qty?: number;
    note?: string;
  },
): Promise<Recipe> {
  const { data } = await api.put(`/admin/inventory/items/${itemId}/recipe`, {
    yield_qty: 1,
    note: "",
    ...body,
  });
  return toRecipe(data ?? {});
}

export async function deleteRecipe(itemId: string): Promise<void> {
  await api.delete(`/admin/inventory/items/${itemId}/recipe`);
}

// Bahan baku untuk picker resep. includeSellable=true ikut menyertakan produk
// jual yg stoknya dilacak (mis. Mie Goreng jadi bahan M+Telor) — paritas mobile.
export async function listIngredients(search = "", includeSellable = false): Promise<InventoryItem[]> {
  const p = new URLSearchParams();
  if (search.trim()) p.set("search", search.trim());
  if (includeSellable) p.set("include_sellable", "1");
  const qs = p.toString() ? `?${p.toString()}` : "";
  const { data } = await api.get(`/admin/inventory/ingredients${qs}`);
  const list = Array.isArray(data?.items) ? data.items : [];
  return list.map(toItem);
}

export async function createIngredient(body: {
  name: string;
  unit?: string;
  initial_qty?: number;
  cost_price?: number;
  low_stock_threshold?: number | null;
  purchase_unit?: string;
  purchase_factor?: number;
}): Promise<InventoryItem> {
  const { data } = await api.post("/admin/inventory/ingredients", {
    unit: "g",
    initial_qty: 0,
    cost_price: 0,
    low_stock_threshold: null,
    ...body,
  });
  return toItem(data ?? {});
}

// Ubah konfigurasi bahan baku (nama, satuan, cost, ambang). Field null →
// tidak diubah. clear_threshold=true menghapus ambang pengingat. Backend
// menolak ganti satuan lintas-keluarga bila bahan sudah punya mutasi/dipakai
// di resep. Mirror repo.updateIngredient mobile.
/** Hapus bahan baku. archived=true bila punya riwayat mutasi (diarsipkan agar
 *  HPP lampau utuh). 409 INGREDIENT_IN_USE bila masih dipakai resep. */
export async function deleteIngredient(itemId: string): Promise<{ archived: boolean }> {
  const { data } = await api.delete(`/admin/inventory/ingredients/${itemId}`);
  return { archived: data?.archived === true };
}

export async function updateIngredient(
  itemId: string,
  body: {
    name?: string;
    unit?: string;
    cost_price?: number;
    low_stock_threshold?: number | null;
    clear_threshold?: boolean;
  },
): Promise<InventoryItem> {
  const { data } = await api.put(
    `/admin/inventory/ingredients/${itemId}`,
    body,
  );
  return toItem(data ?? {});
}

// ---------- konversi satuan (mirror mobile stock_units.dart / backend units.go) ----------

// Mirror backend internal/inventory/units.go & mobile utils/stock_units.dart.
const UNIT_FACTOR: Record<string, number> = {
  mg: 0.001, g: 1, gr: 1, gram: 1, ons: 100, kg: 1000,
  ml: 1, sdt: 5, sdm: 15, cup: 240, l: 1000, liter: 1000,
  pcs: 1, porsi: 1, buah: 1, butir: 1, biji: 1, lusin: 12,
  lembar: 1, sachet: 1, pack: 1, renceng: 1,
};

const UNIT_FAMILIES: string[][] = [
  ["mg", "g", "ons", "kg"],
  ["ml", "sdt", "sdm", "cup", "l"],
  ["pcs", "buah", "butir", "biji", "porsi", "lusin"],
  ["lembar"],
  ["sachet"],
  ["pack"],
  ["renceng"],
];

// ---- Satuan BELI ↔ satuan PAKAI ----
// Stok & harga disimpan dlm satuan dasar (g/ml/pcs) agar resep akurat, tapi
// user mengisi dlm satuan yang ia beli (kg, liter, lusin, atau kemasan isi N).
export type PurchaseUnit = { key: string; label: string; factor: number };

export function purchaseUnits(base: string): PurchaseUnit[] {
  switch (base) {
    case "g":
      return [
        { key: "kg", label: "kg", factor: 1000 },
        { key: "ons", label: "ons", factor: 100 },
        { key: "g", label: "gram", factor: 1 },
      ];
    case "ml":
      return [
        { key: "l", label: "liter", factor: 1000 },
        { key: "ml", label: "ml", factor: 1 },
      ];
    default:
      return [
        { key: "pcs", label: base || "pcs", factor: 1 },
        { key: "lusin", label: "lusin", factor: 12 },
      ];
  }
}

/**
 * Satuan beli tersimpan item → PurchaseUnit (default restock/opname). Belum
 * pernah dipilih → satuan dasar (faktor 1).
 */
export function savedBuyUnit(item: { unit: string; purchase_unit?: string; purchase_factor?: number }): PurchaseUnit {
  const base = ["g", "ml"].includes(item.unit) ? item.unit : "pcs";
  const presets = purchaseUnits(base);
  const pu = (item.purchase_unit || "").trim();
  if (pu) {
    const hit = presets.find((p) => p.label === pu || p.key === pu);
    if (hit) return hit;
    return { key: "pack", label: pu, factor: item.purchase_factor && item.purchase_factor > 0 ? item.purchase_factor : 1 };
  }
  return presets.find((p) => p.factor === 1) ?? { key: item.unit, label: item.unit, factor: 1 };
}

/** Format angka ringkas id-ID (maks 2 desimal). */
export function fmtNum(n: number): string {
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(n);
}

export function unitFactor(unit: string): number {
  return UNIT_FACTOR[unit.trim().toLowerCase()] ?? 1;
}

export function toBaseUnit(qty: number, unit: string): number {
  return qty * unitFactor(unit);
}

/** Label opsi satuan beserta nilainya dlm satuan bahan, mis. "sdm (15 ml)". */
export function unitOptionLabel(u: string, ingredientUnit: string): string {
  if (u === ingredientUnit.trim().toLowerCase()) return u;
  const f = unitFactor(u) / unitFactor(ingredientUnit);
  return `${u} (${fmtNum(f)} ${ingredientUnit})`;
}

/** "= 30 ml" — takaran dikonversi ke satuan bahan; null bila satuan sama/kosong. */
export function conversionHint(qty: number | undefined, u: string, ingredientUnit: string): string | null {
  if (!qty || qty <= 0 || u === ingredientUnit.trim().toLowerCase()) return null;
  return `= ${fmtNum((qty * unitFactor(u)) / unitFactor(ingredientUnit))} ${ingredientUnit}`;
}

export function unitsInFamily(baseUnit: string): string[] {
  const u = baseUnit.trim().toLowerCase();
  for (const fam of UNIT_FAMILIES) {
    if (fam.includes(u)) return fam;
  }
  return [u];
}

// ---------- helper tampilan ----------

export function stockQtyLabel(item: Pick<InventoryItem, "stock_qty" | "unit">): string {
  const q = item.stock_qty;
  const s = q === Math.round(q) ? q.toFixed(0) : q.toFixed(2);
  return `${s} ${item.unit}`;
}

export function statusMeta(status: string): { label: string; tone: "ok" | "low" | "out" | "muted" } {
  switch (status) {
    case "out":
      return { label: "Habis", tone: "out" };
    case "low":
      return { label: "Menipis", tone: "low" };
    case "ok":
      return { label: "Aman", tone: "ok" };
    default:
      return { label: "Tak dilacak", tone: "muted" };
  }
}

// ---- Saran bahan baku per kategori usaha (wizard setup stok) ----
// Paritas mobile `ingredientSuggestions` (lib/utils/ingredient_suggestions.dart).
export type IngredientSuggestion = { name: string; unit: "g" | "ml" | "pcs" };

const CAFE_SUGGESTIONS: IngredientSuggestion[] = [
  { name: "Biji kopi", unit: "g" },
  { name: "Susu fresh", unit: "ml" },
  { name: "Gula aren", unit: "ml" },
  { name: "Sirup vanilla", unit: "ml" },
  { name: "Bubuk coklat", unit: "g" },
  { name: "Bubuk matcha", unit: "g" },
  { name: "Bubuk taro", unit: "g" },
  { name: "Krimer", unit: "g" },
  { name: "Es batu", unit: "g" },
  { name: "Cup", unit: "pcs" },
  { name: "Tutup cup", unit: "pcs" },
  { name: "Sedotan", unit: "pcs" },
  { name: "Botol 1L", unit: "pcs" },
];

const RESTO_SUGGESTIONS: IngredientSuggestion[] = [
  { name: "Beras", unit: "g" },
  { name: "Minyak goreng", unit: "ml" },
  { name: "Telur", unit: "pcs" },
  { name: "Ayam", unit: "g" },
  { name: "Bawang merah", unit: "g" },
  { name: "Bawang putih", unit: "g" },
  { name: "Cabai", unit: "g" },
  { name: "Gula pasir", unit: "g" },
  { name: "Garam", unit: "g" },
  { name: "Kentang beku", unit: "g" },
  { name: "Saus sambal", unit: "ml" },
  { name: "Box makanan", unit: "pcs" },
];

const GENERIC_SUGGESTIONS: IngredientSuggestion[] = [
  { name: "Gula pasir", unit: "g" },
  { name: "Susu", unit: "ml" },
  { name: "Minyak goreng", unit: "ml" },
  { name: "Telur", unit: "pcs" },
  { name: "Cup", unit: "pcs" },
  { name: "Kemasan", unit: "pcs" },
];

export function ingredientSuggestions(category?: string): IngredientSuggestion[] {
  const c = String(category || "").toLowerCase();
  if (/(cafe|coffee|kopi|kafe|bar|tea|teh|boba|minuman)/.test(c)) return CAFE_SUGGESTIONS;
  if (/(resto|restaurant|warung|makan|food|kuliner|bakery|catering)/.test(c)) return RESTO_SUGGESTIONS;
  return GENERIC_SUGGESTIONS;
}

// Kata di nama menu → kata kunci bahan. Paritas mobile `matchedIngredients`
// (lib/utils/ingredient_suggestions.dart): menu yang cocok dgn bahan tersimpan
// ditaruh paling atas di wizard langkah 2.
const MENU_HINTS: Record<string, string[]> = {
  kopi: ["kopi", "coffee", "espresso", "americano", "latte", "cappuccino", "mocha", "macchiato", "flat white", "long black", "affogato"],
  susu: ["latte", "susu", "milk", "cappuccino", "flat white", "mocha", "macchiato", "matcha", "taro", "coklat", "chocolate"],
  "gula aren": ["aren", "palm", "kopi susu"],
  vanilla: ["vanilla", "vanila"],
  coklat: ["coklat", "cokelat", "chocolate", "choco", "mocha"],
  matcha: ["matcha", "green tea"],
  taro: ["taro"],
  krimer: ["krimer", "creamer"],
  teh: ["tea", "teh", "peach", "lychee", "lemon tea"],
  beras: ["nasi", "rice"],
  ayam: ["ayam", "chicken"],
  telur: ["telur", "egg"],
  kentang: ["kentang", "fries", "potato"],
};

export function matchedIngredients(menuName: string, ingredients: string[]): string[] {
  const m = menuName.toLowerCase();
  return ingredients.filter((ing) => {
    const i = ing.toLowerCase();
    for (const [k, words] of Object.entries(MENU_HINTS)) {
      if (i.includes(k) && words.some((w) => m.includes(w))) return true;
    }
    return i.split(/\s+/).some((w) => w.length >= 4 && m.includes(w));
  });
}

// ---- Saran takaran per porsi (perkiraan umum, pengguna tetap mengisi) ----
// Paritas mobile `suggestedDose` (lib/utils/ingredient_suggestions.dart).
const DOSE_HINTS: [RegExp, Record<string, number>][] = [
  [/kopi|espresso|coffee/i, { g: 18 }],
  [/susu|milk/i, { ml: 150 }],
  [/krimer|creamer/i, { g: 15 }],
  [/gula aren|palm/i, { ml: 20, g: 20 }],
  [/sirup|syrup/i, { ml: 15 }],
  [/matcha|taro|coklat|cokelat|chocolate|bubuk/i, { g: 25 }],
  [/es batu|ice/i, { g: 150 }],
  [/gula/i, { g: 10, ml: 10 }],
  [/teh|tea/i, { g: 5 }],
  [/beras|nasi/i, { g: 100 }],
  [/minyak/i, { ml: 15 }],
  [/telur|egg|cup|gelas|tutup|sedotan|box|kemasan|paper bag/i, { pcs: 1 }],
];

export function suggestedDose(name: string, unit: string): number | null {
  for (const [re, by] of DOSE_HINTS) {
    if (re.test(name) && by[unit] != null) return by[unit];
  }
  return null;
}

/** Bahan kemasan (cup, sedotan, box…) — sering lupa dimasukkan ke resep. */
export const PACKAGING_RE = /\b(cup|gelas|tutup|sedotan|straw|box|kemasan|paper bag|kantong|plastik|lid)\b/i;

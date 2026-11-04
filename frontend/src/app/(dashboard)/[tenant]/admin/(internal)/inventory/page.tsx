"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  ChevronRight,
  ListChecks,
  Package,
  Plus,
  PlusCircle,
  ScrollText,
  Boxes,
  ClipboardCheck,
  History,
  PackagePlus,
  Pencil,
  PowerOff,
  Search,
  Settings2,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { formatIDR } from "@/lib/pricing";
import { getAdminRouteGate, hasPermission } from "@/lib/admin-access";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";
import { RecipeEditorDialog } from "@/components/inventory/recipe-editor-dialog";
import {
  adjustStock,
  cancelOpname,
  closeOpname,
  currentOpname,
  getInventorySettings,
  listInventoryItems,
  listMovements,
  listRecipeMenus,
  opnameHistory,
  openOpname,
  saveOpnameLine,
  setTracking,
  statusMeta,
  stockQtyLabel,
  unitsInFamily,
  updateIngredient,
  updateInventorySettings,
  type InventoryItem,
  type InventorySettings,
  type OpnameView,
  type RecipeMenu,
  type StockMovement,
} from "@/lib/inventory";

const REASON_LABELS: Record<string, string> = {
  restock: "Restock",
  sale: "Terjual",
  void_return: "Void / retur",
  opname_adjust: "Opname",
  waste: "Waste / rusak",
  manual: "Koreksi manual",
};

function statusBadge(status: string) {
  const meta = statusMeta(status);
  const tone =
    meta.tone === "out"
      ? "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
      : meta.tone === "low"
        ? "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
        : meta.tone === "ok"
          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
          : "bg-slate-100 text-slate-500 dark:bg-slate-500/15 dark:text-slate-400";
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", tone)}>
      {meta.label}
    </span>
  );
}

export default function InventoryPage() {
  const pathname = usePathname();
  const { user, planFeatures, planFeatureMatrix } = useAdminSession();

  const canAdjust = hasPermission(user, ["inventory.adjust"]);
  const canOpname = hasPermission(user, ["inventory.opname"]);
  const canSettings = hasPermission(user, ["settings.content"]);
  const gate = useMemo(() => getAdminRouteGate(pathname, user), [pathname, user]);
  const featureInput = useMemo(
    () => ({
      plan: user?.plan,
      subscription_status: user?.subscription_status,
      plan_features: planFeatures,
      plan_feature_matrix: planFeatureMatrix,
    }),
    [user, planFeatures, planFeatureMatrix],
  );

  const [settings, setSettings] = useState<InventorySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "alert">("all");
  const [showTrackPicker, setShowTrackPicker] = useState(false);
  const [opname, setOpname] = useState<OpnameView>({ session: null, lines: [] });
  const [recipeMenus, setRecipeMenus] = useState<RecipeMenu[]>([]);

  const [adjustTarget, setAdjustTarget] = useState<InventoryItem | null>(null);
  const [editIngredientTarget, setEditIngredientTarget] = useState<InventoryItem | null>(null);
  const [trackTarget, setTrackTarget] = useState<InventoryItem | null>(null);
  const [cardTarget, setCardTarget] = useState<InventoryItem | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [recipeTarget, setRecipeTarget] = useState<{ id: string; name: string; price: number } | null>(null);
  const [showMenuPicker, setShowMenuPicker] = useState(false);

  const enabled = settings?.inventory_enabled === true;

  const loadCore = useCallback(async () => {
    setLoading(true);
    try {
      const s = await getInventorySettings();
      setSettings(s);
      if (s.inventory_enabled) {
        const [list, op, menus] = await Promise.all([
          listInventoryItems(),
          canOpname ? currentOpname() : Promise.resolve<OpnameView>({ session: null, lines: [] }),
          listRecipeMenus().catch(() => [] as RecipeMenu[]),
        ]);
        setItems(list);
        setOpname(op);
        setRecipeMenus(menus);
      }
    } catch {
      toast.error("Gagal memuat data stok");
    } finally {
      setLoading(false);
    }
  }, [canOpname]);

  useEffect(() => {
    void loadCore();
  }, [loadCore]);

  // Mirror mobile: tab Stok hanya item DILACAK; menu resep di bagian sendiri;
  // item lain dilacak lewat picker "Lacak item lain".
  const recipeIds = useMemo(() => new Set(recipeMenus.map((m) => m.item_id)), [recipeMenus]);
  const tracked = useMemo(() => items.filter((it) => it.track_stock), [items]);
  const untracked = useMemo(
    () => items.filter((it) => !it.track_stock && !recipeIds.has(it.id) && it.kind !== "ingredient"),
    [items, recipeIds],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tracked.filter((it) => {
      if (filter === "alert" && it.status !== "low" && it.status !== "out") return false;
      if (q && !it.name.toLowerCase().includes(q) && !it.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tracked, search, filter]);

  const alertTotal = useMemo(
    () =>
      tracked.filter((it) => it.status === "low" || it.status === "out").length +
      recipeMenus.filter((m) => m.portions === 0).length,
    [tracked, recipeMenus],
  );

  async function toggleEnabled(next: boolean) {
    if (!canSettings) {
      toast.error("Anda tidak punya izin mengubah setelan.");
      return;
    }
    try {
      const s = await updateInventorySettings({ inventory_enabled: next });
      setSettings(s);
      if (next) void loadCore();
      toast.success(next ? "Modul stok diaktifkan" : "Modul stok dimatikan");
    } catch {
      toast.error("Gagal menyimpan setelan");
    }
  }

  // --- Plan lock ---
  if (gate.lockedByPlan) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <PageHeader />
        <PlanFeatureCallout
          input={featureInput}
          title="Manajemen Stok"
          description="Lacak stok bahan & menu, restock, stock opname, dan resep/BOM. Tersedia mulai plan Pro."
          requirement={{ feature: "inventory" }}
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 p-4">
        <PageHeader />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  // --- Modul mati (opt-in) ---
  if (!enabled) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <PageHeader />
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Boxes className="h-7 w-7" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-semibold">Aktifkan Manajemen Stok</h2>
              <p className="mx-auto max-w-md text-sm text-muted-foreground">
                Lacak sisa stok menu & bahan baku, catat restock dan waste, lakukan stock
                opname, dan hitung porsi menu berbasis resep. Menu yang habis bisa otomatis
                disembunyikan dari kasir.
              </p>
            </div>
            <Button onClick={() => toggleEnabled(true)} disabled={!canSettings}>
              <PackagePlus className="mr-2 h-4 w-4" /> Aktifkan sekarang
            </Button>
            {!canSettings && (
              <p className="text-xs text-muted-foreground">
                Hubungi pemilik/owner untuk mengaktifkan modul ini.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <PageHeader
        right={
          <div className="flex items-center gap-2">
            {canSettings && (
              <Button variant="outline" size="icon" onClick={() => setShowSettings(true)} title="Setelan">
                <Settings2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        }
      />

      <Tabs defaultValue="stock" className="w-full">
        <TabsList>
          <TabsTrigger value="stock">Stok</TabsTrigger>
          <TabsTrigger value="opname">
            Opname
            {opname.session?.status === "open" && (
              <span className="ml-1.5 h-2 w-2 rounded-full bg-amber-500" />
            )}
          </TabsTrigger>
          {(recipeMenus.length > 0 || canAdjust) && (
            <TabsTrigger value="recipe">Menu resep</TabsTrigger>
          )}
          <TabsTrigger value="report">Laporan</TabsTrigger>
        </TabsList>

        {/* ---------- STOK ---------- (mirror mobile InventoryScreen) */}
        <TabsContent value="stock" className="space-y-4">
          {tracked.length === 0 && recipeMenus.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <PackagePlus className="h-7 w-7" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-semibold">Belum ada item dilacak</h2>
                  <p className="mx-auto max-w-sm text-sm text-muted-foreground">
                    {untracked.length > 0
                      ? "Pilih produk/menu yang ingin dihitung stoknya. Setelah dilacak, stok berkurang otomatis tiap terjual."
                      : "Belum ada produk/menu. Tambahkan item di Menu dulu, lalu lacak stoknya di sini."}
                  </p>
                </div>
                {untracked.length > 0 && canAdjust && (
                  <Button onClick={() => setShowTrackPicker(true)}>
                    <ListChecks className="mr-2 h-4 w-4" /> Pilih item untuk dilacak ({untracked.length})
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <>
              {alertTotal > 0 && (
                <button
                  type="button"
                  onClick={() => setFilter(filter === "alert" ? "all" : "alert")}
                  className="flex w-full items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-left text-sm font-semibold text-amber-900 dark:text-amber-200"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span className="flex-1">{alertTotal} item perlu perhatian (menipis / habis)</span>
                  <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
                    {filter === "alert" ? "Tampilkan semua" : "Lihat"}
                  </span>
                </button>
              )}

              {tracked.length > 3 && (
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Cari item dilacak…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-9"
                  />
                </div>
              )}

              {tracked.length > 0 && (
                <section className="space-y-2">
                  <SectionLabel label={filter === "alert" ? "Perlu perhatian" : "Item dilacak"} count={filtered.length} />
                  {filtered.length === 0 ? (
                    <Card>
                      <CardContent className="py-8 text-center text-sm text-muted-foreground">
                        Tidak ada item yang cocok.
                      </CardContent>
                    </Card>
                  ) : (
                    <Card className="divide-y overflow-hidden p-0">
                      {filtered.map((it) => (
                        <div
                          key={it.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setCardTarget(it)}
                          onKeyDown={(e) => e.key === "Enter" && setCardTarget(it)}
                          className="flex cursor-pointer items-center gap-3 px-4 py-3 transition hover:bg-accent/40"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-semibold">{it.name}</span>
                              {it.kind === "ingredient" && (
                                <span className="rounded bg-slate-500/10 px-1.5 py-px text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                  Bahan
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              {statusBadge(it.status)}
                              <span className="font-medium text-foreground">{stockQtyLabel(it)}</span>
                              {it.low_stock_threshold != null && <span>· min {it.low_stock_threshold}</span>}
                              {it.category && <span className="hidden sm:inline">· {it.category}</span>}
                            </div>
                          </div>
                          {canAdjust && (
                            <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                              {it.kind === "ingredient" ? (
                                <Button variant="ghost" size="icon" title="Edit bahan" onClick={() => setEditIngredientTarget(it)}>
                                  <Pencil className="h-4 w-4" />
                                </Button>
                              ) : (
                                <Button variant="ghost" size="icon" title="Pengaturan lacak" onClick={() => setTrackTarget(it)}>
                                  <Settings2 className="h-4 w-4" />
                                </Button>
                              )}
                              <Button variant="outline" size="sm" onClick={() => setAdjustTarget(it)}>
                                <Plus className="mr-1 h-3.5 w-3.5" /> Stok
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </Card>
                  )}
                </section>
              )}

              {recipeMenus.length > 0 && filter !== "alert" && (
                <section className="space-y-2">
                  <SectionLabel label="Menu berbasis resep" count={recipeMenus.length} />
                  <Card className="divide-y overflow-hidden p-0">
                    {recipeMenus.map((m) => {
                      const out = m.portions === 0;
                      return (
                        <div
                          key={m.item_id}
                          role={canAdjust ? "button" : undefined}
                          onClick={
                            canAdjust
                              ? () => setRecipeTarget({ id: m.item_id, name: m.name, price: m.item_price })
                              : undefined
                          }
                          className={cn("flex items-center gap-3 px-4 py-3", canAdjust && "cursor-pointer transition hover:bg-accent/40")}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold">{m.name}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <span
                                className={cn(
                                  "rounded-md px-1.5 py-0.5 text-[11px] font-bold",
                                  out
                                    ? "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                                    : "bg-primary/10 text-primary",
                                )}
                              >
                                {out ? "Bahan habis" : m.portions < 0 ? "Porsi —" : `Cukup ${m.portions} porsi`}
                              </span>
                              <span className="truncate">
                                {m.bottleneck_name && !out ? `dibatasi ${m.bottleneck_name}` : `${m.line_count} bahan`}
                              </span>
                            </div>
                          </div>
                          {canAdjust && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
                        </div>
                      );
                    })}
                  </Card>
                </section>
              )}

              {untracked.length > 0 && canAdjust && filter !== "alert" && (
                <Button variant="outline" className="w-full" onClick={() => setShowTrackPicker(true)}>
                  <PlusCircle className="mr-2 h-4 w-4" /> Lacak item lain ({untracked.length} belum dilacak)
                </Button>
              )}
            </>
          )}
        </TabsContent>

        {/* ---------- OPNAME ---------- */}
        <TabsContent value="opname">
          <OpnamePanel
            view={opname}
            canOpname={canOpname}
            onChange={(v) => setOpname(v)}
            onClosed={() => loadCore()}
          />
        </TabsContent>

        {/* ---------- MENU RESEP (BOM) ---------- */}
        {(recipeMenus.length > 0 || canAdjust) && (
          <TabsContent value="recipe" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                Menu yang stoknya dihitung dari bahan baku (resep/BOM).
              </p>
              {canAdjust && (
                <Button size="sm" variant="outline" onClick={() => setShowMenuPicker(true)}>
                  <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" /> Kelola resep
                </Button>
              )}
            </div>
            {recipeMenus.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  Belum ada menu berbasis resep. Klik “Kelola resep” untuk membuat.
                </CardContent>
              </Card>
            ) : (
              recipeMenus.map((m) => (
                <Card
                  key={m.item_id}
                  className={cn(canAdjust && "cursor-pointer transition hover:bg-accent/40")}
                  onClick={
                    canAdjust
                      ? () =>
                          setRecipeTarget({ id: m.item_id, name: m.name, price: m.item_price })
                      : undefined
                  }
                >
                  <CardContent className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{m.name}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {m.category && <span>{m.category} · </span>}
                        {m.line_count} bahan
                        {m.bottleneck_name && <span> · dibatasi {m.bottleneck_name}</span>}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-semibold">
                        {m.portions < 0 ? "—" : `${m.portions} porsi`}
                      </div>
                      {m.item_price > 0 && (
                        <div className="text-[11px] text-muted-foreground">
                          HPP {formatIDR(m.hpp_per_portion)}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </TabsContent>
        )}

        {/* ---------- LAPORAN STOK ---------- */}
        <TabsContent value="report">
          <ReportPanel items={items} recipeMenus={recipeMenus} />
        </TabsContent>
      </Tabs>

      {adjustTarget && (
        <AdjustDialog
          item={adjustTarget}
          onClose={() => setAdjustTarget(null)}
          onSaved={(updated) => {
            setItems((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            setAdjustTarget(null);
          }}
        />
      )}
      {editIngredientTarget && (
        <EditIngredientDialog
          item={editIngredientTarget}
          onClose={() => setEditIngredientTarget(null)}
          onSaved={(updated) => {
            setItems((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            setEditIngredientTarget(null);
          }}
        />
      )}
      {trackTarget && (
        <TrackingDialog
          item={trackTarget}
          onClose={() => setTrackTarget(null)}
          onSaved={(updated) => {
            setItems((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            setTrackTarget(null);
          }}
        />
      )}
      {cardTarget && (
        <MovementsDialog item={cardTarget} onClose={() => setCardTarget(null)} />
      )}
      {showSettings && settings && (
        <SettingsDialog
          settings={settings}
          canSettings={canSettings}
          onClose={() => setShowSettings(false)}
          onSaved={(s) => {
            setSettings(s);
            setShowSettings(false);
          }}
          onDisable={() => {
            setShowSettings(false);
            void toggleEnabled(false);
          }}
        />
      )}
      {showTrackPicker && (
        <TrackPickerDialog
          items={untracked}
          onClose={() => setShowTrackPicker(false)}
          onTracked={(updated) => setItems((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))}
          onRecipe={(it) => {
            setShowTrackPicker(false);
            setRecipeTarget({ id: it.id, name: it.name, price: 0 });
          }}
        />
      )}
      {showMenuPicker && (
        <MenuPickerDialog
          items={items}
          onClose={() => setShowMenuPicker(false)}
          onPick={(it) => {
            setShowMenuPicker(false);
            setRecipeTarget({ id: it.id, name: it.name, price: 0 });
          }}
        />
      )}
      {recipeTarget && (
        <RecipeEditorDialog
          itemId={recipeTarget.id}
          itemName={recipeTarget.name}
          itemPrice={recipeTarget.price}
          onClose={() => setRecipeTarget(null)}
          onSaved={() => {
            setRecipeTarget(null);
            void loadCore();
          }}
        />
      )}
    </div>
  );
}

// Pilih menu (item non-bahan) untuk dibuatkan/diubah resepnya.
function MenuPickerDialog({
  items,
  onClose,
  onPick,
}: {
  items: InventoryItem[];
  onClose: () => void;
  onPick: (it: InventoryItem) => void;
}) {
  const [q, setQ] = useState("");
  const menus = useMemo(
    () =>
      items
        .filter((it) => it.kind !== "ingredient")
        .filter((it) => it.name.toLowerCase().includes(q.trim().toLowerCase())),
    [items, q],
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pilih menu untuk resep</DialogTitle>
          <DialogDescription>Menu yang dipilih akan memakai bahan baku (BOM).</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Cari menu…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="mt-2 max-h-[55vh] space-y-1.5 overflow-y-auto">
          {menus.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Tidak ada menu.</p>
          ) : (
            menus.map((it) => (
              <button
                key={it.id}
                onClick={() => onPick(it)}
                className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left hover:bg-accent"
              >
                <span className="truncate text-sm font-medium">{it.name}</span>
                {it.category && (
                  <span className="shrink-0 text-xs text-muted-foreground">{it.category}</span>
                )}
              </button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PageHeader({ right }: { right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Boxes className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-lg font-semibold leading-tight">Stok</h1>
          <p className="text-xs text-muted-foreground">Pelacakan stok & stock opname</p>
        </div>
      </div>
      {right}
    </div>
  );
}

// ---------------- Adjust dialog (restock / waste / manual) ----------------

// ---------- Edit bahan baku (nama, satuan, harga beli, ambang) — mirror mobile _EditIngredientSheet ----------
const INGREDIENT_UNIT_OPTIONS: { value: string; label: string }[] = [
  { value: "g", label: "Berat — gram (mg, ons, kg)" },
  { value: "ml", label: "Volume — ml (sdt, sdm, cup, liter)" },
  { value: "pcs", label: "Hitungan — pcs (buah, butir, lusin)" },
  { value: "lembar", label: "Lembar" },
  { value: "sachet", label: "Sachet" },
  { value: "pack", label: "Pack" },
  { value: "renceng", label: "Renceng" },
];

function EditIngredientDialog({
  item,
  onClose,
  onSaved,
}: {
  item: InventoryItem;
  onClose: () => void;
  onSaved: (item: InventoryItem) => void;
}) {
  const [name, setName] = useState(item.name);
  const [unit, setUnit] = useState(item.unit || "g");
  const [cost, setCost] = useState(item.cost_price > 0 ? String(item.cost_price) : "");
  const [threshold, setThreshold] = useState(
    item.low_stock_threshold != null ? String(item.low_stock_threshold) : "",
  );
  const [saving, setSaving] = useState(false);

  const options = INGREDIENT_UNIT_OPTIONS.some((o) => o.value === unit)
    ? INGREDIENT_UNIT_OPTIONS
    : [...INGREDIENT_UNIT_OPTIONS, { value: unit, label: unit }];
  // Ganti keluarga satuan (mis. pcs → gram) hanya bila bahan belum punya mutasi
  // stok / belum dipakai resep — backend yang menolak; di sini cuma peringatan.
  const familyChanged = !unitsInFamily(item.unit).includes(unit.trim().toLowerCase());

  async function submit() {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Nama bahan wajib diisi");
      return;
    }
    const thText = threshold.trim().replace(",", ".");
    const thNum = thText ? Number(thText) : null;
    setSaving(true);
    try {
      const updated = await updateIngredient(item.id, {
        name: trimmed,
        unit,
        cost_price: Math.round(Number(cost.replace(/[^0-9]/g, "")) || 0),
        low_stock_threshold: thText ? thNum : null,
        clear_threshold: !thText,
      });
      toast.success("Bahan diperbarui");
      onSaved(updated);
    } catch (err: unknown) {
      const msg =
        typeof err === "object" &&
        err !== null &&
        "response" in err &&
        typeof (err as { response?: { data?: { error?: string } } }).response?.data
          ?.error === "string"
          ? (err as { response?: { data?: { error?: string } } }).response!.data!.error!
          : "Gagal menyimpan perubahan";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit bahan — {item.name}</DialogTitle>
          <DialogDescription>
            Ubah nama, satuan, harga beli, dan ambang pengingat stok menipis.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Nama bahan</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="mis. Susu UHT"
            />
          </div>
          <div className="space-y-1">
            <Label>Satuan</Label>
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              disabled={saving}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {familyChanged && (
              <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                <History className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Mengubah jenis satuan (mis. pcs → gram) hanya bisa bila bahan belum
                punya mutasi stok atau belum dipakai di resep.
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Harga beli / {unit} (opsional)</Label>
            <Input
              inputMode="numeric"
              value={cost}
              onChange={(e) => setCost(e.target.value.replace(/[^0-9]/g, ""))}
              placeholder="mis. 120"
            />
          </div>
          <div className="space-y-1">
            <Label>Ingatkan bila stok menipis (opsional)</Label>
            <Input
              inputMode="decimal"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value.replace(/[^0-9.,]/g, ""))}
              placeholder="mis. 200"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? "Menyimpan..." : "Simpan perubahan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AdjustDialog({
  item,
  onClose,
  onSaved,
}: {
  item: InventoryItem;
  onClose: () => void;
  onSaved: (item: InventoryItem) => void;
}) {
  const [reason, setReason] = useState<"restock" | "waste" | "manual">("restock");
  const [qty, setQty] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit() {
    const n = Number(qty.replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) {
      toast.error("Jumlah harus lebih dari 0");
      return;
    }
    // manual = set nilai absolut → hitung delta dari selisih
    const delta =
      reason === "manual" ? n - item.stock_qty : reason === "waste" ? -n : n;
    if (delta === 0) {
      toast.error("Tidak ada perubahan");
      return;
    }
    setSaving(true);
    try {
      const updated = await adjustStock({
        item_id: item.id,
        delta,
        reason,
        unit_cost: reason === "restock" ? Math.round(Number(unitCost) || 0) : 0,
        note,
      });
      toast.success("Stok diperbarui");
      onSaved(updated);
    } catch {
      toast.error("Gagal menyimpan perubahan");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Sesuaikan stok — {item.name}</DialogTitle>
          <DialogDescription>
            Stok saat ini: <b>{stockQtyLabel(item)}</b>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { key: "restock", label: "Restock" },
                { key: "waste", label: "Waste" },
                { key: "manual", label: "Koreksi" },
              ] as const
            ).map((r) => (
              <Button
                key={r.key}
                size="sm"
                variant={reason === r.key ? "default" : "outline"}
                onClick={() => setReason(r.key)}
              >
                {r.label}
              </Button>
            ))}
          </div>
          <div className="space-y-1">
            <Label>
              {reason === "manual" ? `Hitungan fisik (${item.unit})` : `Jumlah (${item.unit})`}
            </Label>
            <Input
              inputMode="decimal"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder={reason === "manual" ? "mis. 12" : "mis. 5"}
            />
            {reason === "manual" && (
              <p className="text-xs text-muted-foreground">
                Sistem akan mencatat selisih dari stok saat ini.
              </p>
            )}
          </div>
          {reason === "restock" && (
            <div className="space-y-1">
              <Label>Harga beli / unit (opsional)</Label>
              <Input
                inputMode="numeric"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                placeholder="mis. 2500"
              />
            </div>
          )}
          <div className="space-y-1">
            <Label>Catatan (opsional)</Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={submit} disabled={saving}>
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Pengaturan lacak (satuan, ambang, berhenti lacak) ----------------

const TRACK_UNITS = ["pcs", "porsi", "cup", "botol", "gelas", "pack", "kaleng", "slice"];

function SectionLabel({ label, count }: { label: string; count: number }) {
  return (
    <div className="flex items-center justify-between px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
      <span>{label}</span>
      <span>{count}</span>
    </div>
  );
}

function TrackingDialog({
  item,
  onClose,
  onSaved,
}: {
  item: InventoryItem;
  onClose: () => void;
  onSaved: (item: InventoryItem) => void;
}) {
  const [unit, setUnit] = useState(item.unit || "pcs");
  const [threshold, setThreshold] = useState(
    item.low_stock_threshold != null ? String(item.low_stock_threshold) : "",
  );
  const [saving, setSaving] = useState<"save" | "stop" | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const customUnit = !TRACK_UNITS.includes(unit);

  async function save(track: boolean) {
    const n = threshold.trim() === "" ? null : Number(threshold.replace(",", "."));
    if (n != null && (Number.isNaN(n) || n < 0)) {
      toast.error("Ambang menipis harus angka ≥ 0");
      return;
    }
    setSaving(track ? "save" : "stop");
    try {
      const updated = await setTracking(item.id, {
        track_stock: track,
        unit: unit.trim() || "pcs",
        low_stock_threshold: n,
      });
      toast.success(track ? "Pengaturan lacak disimpan" : `${item.name} tidak dilacak lagi`);
      onSaved(updated);
    } catch {
      toast.error("Gagal menyimpan");
    } finally {
      setSaving(null);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pengaturan lacak</DialogTitle>
          <DialogDescription>
            {item.name} · stok sekarang <span className="font-semibold text-foreground">{stockQtyLabel(item)}</span>
          </DialogDescription>
        </DialogHeader>

        {confirmStop ? (
          <div className="space-y-3 rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 text-sm">
            <p className="font-semibold">Berhenti melacak {item.name}?</p>
            <p className="text-muted-foreground">
              Stok tidak lagi berkurang saat terjual dan item tak akan diblokir saat habis. Riwayat kartu stok tetap
              tersimpan.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setConfirmStop(false)} disabled={saving !== null}>
                Batal
              </Button>
              <Button variant="destructive" size="sm" onClick={() => save(false)} disabled={saving !== null}>
                Ya, berhenti lacak
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="space-y-2">
              <Label>Satuan</Label>
              <div className="flex flex-wrap gap-1.5">
                {TRACK_UNITS.map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setUnit(u)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-semibold transition",
                      unit === u ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                    )}
                  >
                    {u}
                  </button>
                ))}
              </div>
              <Input
                value={customUnit ? unit : ""}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="Satuan lain (opsional), mis. bungkus"
                className="h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Ambang menipis</Label>
              <div className="relative">
                <Input
                  inputMode="decimal"
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  placeholder="mis. 5"
                  className="pr-16"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                  {unit || "pcs"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Status jadi <span className="font-semibold text-amber-600">Menipis</span> saat stok ≤ angka ini. Kosongkan
                bila tidak perlu.
              </p>
            </div>
          </div>
        )}

        {!confirmStop && (
          <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
            <Button
              variant="ghost"
              className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600"
              onClick={() => setConfirmStop(true)}
              disabled={saving !== null}
            >
              <PowerOff className="mr-1.5 h-4 w-4" /> Berhenti lacak
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={onClose} disabled={saving !== null}>
                Batal
              </Button>
              <Button onClick={() => save(true)} disabled={saving !== null}>
                Simpan
              </Button>
            </div>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Picker "Lacak item lain" (mirror mobile _TrackPickerSheet) ----------------

function TrackPickerDialog({
  items,
  onClose,
  onTracked,
  onRecipe,
}: {
  items: InventoryItem[];
  onClose: () => void;
  onTracked: (item: InventoryItem) => void;
  onRecipe: (item: InventoryItem) => void;
}) {
  const [list, setList] = useState(items);
  const [q, setQ] = useState("");
  const [typeFor, setTypeFor] = useState<InventoryItem | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? list.filter((it) => it.name.toLowerCase().includes(t) || it.category.toLowerCase().includes(t)) : list;
  }, [list, q]);

  async function trackUnit(it: InventoryItem) {
    setTypeFor(null);
    setBusy(it.id);
    try {
      const updated = await setTracking(it.id, { track_stock: true, unit: it.unit || "pcs" });
      onTracked(updated);
      setList((prev) => prev.filter((p) => p.id !== it.id));
      toast.success(`${it.name} kini dilacak`, { description: "Isi stok awal lewat tombol + Stok." });
    } catch {
      toast.error("Gagal melacak item");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-lg">
        {typeFor ? (
          <>
            <DialogHeader>
              <DialogTitle>Tipe stok — {typeFor.name}</DialogTitle>
              <DialogDescription>
                Barang jadi dihitung per unit; menu olahan dihitung dari bahan baku.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <TypeTile
                icon={<Package className="h-5 w-5" />}
                title="Stok satuan"
                subtitle="Beli jadi, jual jadi (botol, snack, kue titipan)"
                onClick={() => trackUnit(typeFor)}
              />
              <TypeTile
                icon={<ScrollText className="h-5 w-5" />}
                title="Berbasis resep"
                subtitle="Menu olahan (kopi, dll) — potong bahan baku tiap terjual"
                onClick={() => onRecipe(typeFor)}
              />
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setTypeFor(null)}>
                Kembali
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Lacak item</DialogTitle>
              <DialogDescription>Pilih item, lalu tentukan tipe: stok satuan atau berbasis resep.</DialogDescription>
            </DialogHeader>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" placeholder="Cari menu…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="-mx-1 min-h-0 flex-1 divide-y overflow-y-auto px-1">
              {list.length === 0 ? (
                <p className="py-10 text-center text-sm font-medium">Semua item sudah dilacak 🎉</p>
              ) : shown.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">Tidak ada yang cocok.</p>
              ) : (
                shown.map((it) => (
                  <div key={it.id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold">{it.name}</div>
                      {it.category && <div className="text-xs text-muted-foreground">{it.category}</div>}
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="bg-primary/10 text-primary hover:bg-primary/15"
                      disabled={busy === it.id}
                      onClick={() => setTypeFor(it)}
                    >
                      {busy === it.id ? "…" : "Lacak"}
                    </Button>
                  </div>
                ))
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" className="w-full sm:w-auto" onClick={onClose}>
                Selesai
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TypeTile({
  icon,
  title,
  subtitle,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl border bg-muted/40 p-3.5 text-left transition hover:bg-accent"
    >
      <span className="text-primary">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-muted-foreground">{subtitle}</span>
      </span>
      <ChevronRight className="h-4 w-4 text-muted-foreground" />
    </button>
  );
}

// ---------------- Movements (kartu stok) ----------------

function MovementsDialog({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const [rows, setRows] = useState<StockMovement[] | null>(null);

  useEffect(() => {
    let alive = true;
    listMovements(item.id)
      .then((r) => alive && setRows(r))
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, [item.id]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Kartu stok — {item.name}</DialogTitle>
          <DialogDescription>Stok saat ini: {stockQtyLabel(item)}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-1.5 overflow-y-auto">
          {rows == null ? (
            <Skeleton className="h-40 w-full" />
          ) : rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Belum ada mutasi.</p>
          ) : (
            rows.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium">
                    {REASON_LABELS[m.reason] ?? m.reason}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {m.created_at ? new Date(m.created_at).toLocaleString("id-ID") : ""}
                    {m.actor_name && ` · ${m.actor_name}`}
                    {m.note && ` · ${m.note}`}
                  </div>
                </div>
                <div
                  className={cn(
                    "shrink-0 text-sm font-semibold tabular-nums",
                    m.delta >= 0 ? "text-emerald-600" : "text-rose-600",
                  )}
                >
                  {m.delta >= 0 ? "+" : ""}
                  {m.delta} {item.unit}
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Settings dialog ----------------

function SettingsDialog({
  settings,
  canSettings,
  onClose,
  onSaved,
  onDisable,
}: {
  settings: InventorySettings;
  canSettings: boolean;
  onClose: () => void;
  onSaved: (s: InventorySettings) => void;
  onDisable: () => void;
}) {
  const [allowNegative, setAllowNegative] = useState(settings.inventory_allow_negative);
  const [autoOut, setAutoOut] = useState(settings.inventory_auto_out_of_stock);
  const [saving, setSaving] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);

  async function submit() {
    setSaving(true);
    try {
      const s = await updateInventorySettings({
        inventory_allow_negative: allowNegative,
        inventory_auto_out_of_stock: autoOut,
      });
      toast.success("Setelan disimpan");
      onSaved(s);
    } catch {
      toast.error("Gagal menyimpan setelan");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Setelan stok</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div className="pr-3">
              <div className="text-sm font-medium">Izinkan stok minus</div>
              <div className="text-xs text-muted-foreground">
                Tetap bisa jual walau stok tercatat habis.
              </div>
            </div>
            <Switch checked={allowNegative} onCheckedChange={setAllowNegative} />
          </div>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div className="pr-3">
              <div className="text-sm font-medium">Auto sembunyikan saat habis</div>
              <div className="text-xs text-muted-foreground">
                Menu otomatis nonaktif di kasir bila stok 0.
              </div>
            </div>
            <Switch checked={autoOut} onCheckedChange={setAutoOut} />
          </div>

          {canSettings && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3 dark:border-rose-900/50 dark:bg-rose-950/20">
              {!confirmOff ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="pr-1">
                    <div className="text-sm font-medium text-rose-700 dark:text-rose-300">
                      Matikan Stok & Inventory
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Menu & badge stok disembunyikan; penjualan berhenti memotong stok otomatis.
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0 border-rose-300 text-rose-600 hover:bg-rose-100 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
                    onClick={() => setConfirmOff(true)}
                    disabled={saving}
                  >
                    <PowerOff className="mr-1.5 h-4 w-4" /> Matikan
                  </Button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="text-sm font-medium text-rose-700 dark:text-rose-300">
                    Matikan Stok & Inventory?
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Menu stok & badge stok akan disembunyikan, dan penjualan berhenti memotong
                    stok/bahan otomatis. Data stok, resep, dan bahan baku tetap tersimpan — aktif
                    lagi begitu dinyalakan.
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmOff(false)}
                      disabled={saving}
                    >
                      Batal
                    </Button>
                    <Button
                      size="sm"
                      className="bg-rose-600 text-white hover:bg-rose-700"
                      onClick={onDisable}
                      disabled={saving}
                    >
                      Ya, matikan
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={submit} disabled={saving}>
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Laporan stok ----------------

function ReportPanel({
  items,
  recipeMenus,
}: {
  items: InventoryItem[];
  recipeMenus: RecipeMenu[];
}) {
  const [history, setHistory] = useState<OpnameView[] | null>(null);

  useEffect(() => {
    let alive = true;
    opnameHistory()
      .then((r) => alive && setHistory(r))
      .catch(() => alive && setHistory([]));
    return () => {
      alive = false;
    };
  }, []);

  const summary = useMemo(() => {
    const tracked = items.filter((it) => it.track_stock);
    const value = tracked.reduce((sum, it) => sum + it.stock_qty * it.cost_price, 0);
    return {
      tracked: tracked.length,
      low: items.filter((it) => it.status === "low").length,
      out: items.filter((it) => it.status === "out").length,
      value: Math.round(value),
    };
  }, [items]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatCard label="Item terlacak" value={String(summary.tracked)} />
        <StatCard label="Menipis" value={String(summary.low)} tone="low" />
        <StatCard label="Habis" value={String(summary.out)} tone="out" />
        <StatCard label="Nilai stok" value={formatIDR(summary.value)} />
      </div>

      {recipeMenus.length > 0 && (
        <Card>
          <CardContent className="py-3">
            <h3 className="mb-2 text-sm font-semibold">HPP & Margin Menu</h3>
            <div className="space-y-1.5">
              {recipeMenus.map((m) => {
                const margin = m.item_price - m.hpp_per_portion;
                const pct = m.item_price > 0 ? Math.round((margin / m.item_price) * 100) : 0;
                return (
                  <div
                    key={m.item_id}
                    className="flex items-center justify-between gap-3 border-b py-1.5 last:border-0"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{m.name}</div>
                      <div className="text-[11px] text-muted-foreground">
                        Jual {formatIDR(m.item_price)} · HPP {formatIDR(m.hpp_per_portion)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div
                        className={cn(
                          "text-sm font-semibold",
                          margin < 0 ? "text-rose-600" : "text-emerald-600",
                        )}
                      >
                        {formatIDR(margin)}
                      </div>
                      {m.item_price > 0 && (
                        <div className="text-[11px] text-muted-foreground">{pct}%</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="py-3">
          <h3 className="mb-2 text-sm font-semibold">Riwayat opname</h3>
          {history == null ? (
            <Skeleton className="h-24 w-full" />
          ) : history.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Belum ada sesi opname.</p>
          ) : (
            <div className="space-y-2">
              {history.map((h) => {
                const adjusted = h.lines.filter((l) => (l.variance ?? 0) !== 0).length;
                return (
                  <div key={h.session?.id} className="rounded-lg border px-3 py-2">
                    <div className="flex items-center justify-between">
                      <div className="text-sm font-medium">
                        {h.session?.closed_at
                          ? new Date(h.session.closed_at).toLocaleString("id-ID")
                          : "—"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {h.lines.length} item · {adjusted} selisih
                      </div>
                    </div>
                    {h.session?.closed_by_name && (
                      <div className="text-[11px] text-muted-foreground">
                        oleh {h.session.closed_by_name}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "low" | "out";
}) {
  return (
    <Card>
      <CardContent className="py-3">
        <div
          className={cn(
            "text-lg font-semibold tabular-nums",
            tone === "low" && "text-amber-600",
            tone === "out" && "text-rose-600",
          )}
        >
          {value}
        </div>
        <div className="text-[11px] text-muted-foreground">{label}</div>
      </CardContent>
    </Card>
  );
}

// ---------------- Opname panel ----------------

function OpnamePanel({
  view,
  canOpname,
  onChange,
  onClosed,
}: {
  view: OpnameView;
  canOpname: boolean;
  onChange: (v: OpnameView) => void;
  onClosed: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const session = view.session;
  const isOpen = session?.status === "open";

  const progress = useMemo(() => {
    const total = view.lines.length;
    const counted = view.lines.filter((l) => l.counted_qty != null).length;
    return { total, counted };
  }, [view.lines]);

  async function start() {
    setBusy(true);
    try {
      const v = await openOpname();
      onChange(v);
      toast.success("Sesi opname dibuka");
    } catch {
      toast.error("Gagal membuka sesi opname");
    } finally {
      setBusy(false);
    }
  }

  async function saveLine(itemId: string, raw: string) {
    const n = Number(raw.replace(",", "."));
    if (!Number.isFinite(n)) return;
    try {
      await saveOpnameLine({ item_id: itemId, counted_qty: n });
      const v = await currentOpname();
      onChange(v);
    } catch {
      toast.error("Gagal menyimpan hitungan");
    }
  }

  async function finish() {
    if (!confirm("Tutup sesi opname? Selisih akan menyesuaikan stok sistem.")) return;
    setBusy(true);
    try {
      await closeOpname();
      toast.success("Opname selesai, stok disesuaikan");
      onClosed();
    } catch {
      toast.error("Gagal menutup sesi");
    } finally {
      setBusy(false);
    }
  }

  async function abort() {
    if (!confirm("Batalkan sesi opname? Hitungan tidak disimpan.")) return;
    setBusy(true);
    try {
      await cancelOpname();
      toast.success("Sesi dibatalkan");
      onClosed();
    } catch {
      toast.error("Gagal membatalkan sesi");
    } finally {
      setBusy(false);
    }
  }

  if (!canOpname) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Anda tidak punya izin stock opname.
        </CardContent>
      </Card>
    );
  }

  if (!isOpen) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <ClipboardCheck className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold">Stock Opname</h3>
            <p className="mx-auto max-w-sm text-sm text-muted-foreground">
              Hitung fisik semua item terlacak, lalu tutup sesi untuk menyesuaikan stok sistem
              dengan hitungan nyata.
            </p>
          </div>
          <Button onClick={start} disabled={busy}>
            Mulai opname
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="flex items-center justify-between gap-3 py-3">
          <div>
            <div className="text-sm font-medium">Sesi berjalan</div>
            <div className="text-xs text-muted-foreground">
              {progress.counted}/{progress.total} item dihitung
              {session?.started_by_name && ` · oleh ${session.started_by_name}`}
            </div>
          </div>
          <div className="flex gap-1.5">
            <Button variant="outline" size="sm" onClick={abort} disabled={busy}>
              Batalkan
            </Button>
            <Button size="sm" onClick={finish} disabled={busy}>
              Selesai
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-2">
        {view.lines.map((l) => {
          const draft = drafts[l.item_id] ?? (l.counted_qty != null ? String(l.counted_qty) : "");
          const variance =
            draft.trim() === "" ? null : Number(draft.replace(",", ".")) - l.system_qty;
          return (
            <Card key={l.id}>
              <CardContent className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{l.item_name}</div>
                  <div className="text-xs text-muted-foreground">
                    Sistem: {l.system_qty} {l.unit}
                    {variance != null && variance !== 0 && (
                      <span
                        className={cn(
                          "ml-1 font-medium",
                          variance > 0 ? "text-emerald-600" : "text-rose-600",
                        )}
                      >
                        ({variance > 0 ? "+" : ""}
                        {Number(variance.toFixed(3))})
                      </span>
                    )}
                  </div>
                </div>
                <Input
                  className="w-24"
                  inputMode="decimal"
                  placeholder="fisik"
                  value={draft}
                  onChange={(e) =>
                    setDrafts((d) => ({ ...d, [l.item_id]: e.target.value }))
                  }
                  onBlur={(e) => {
                    if (e.target.value.trim() !== "") saveLine(l.item_id, e.target.value);
                  }}
                />
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  Blend,
  Lightbulb,
  Package,
  ChevronRight,
  ListChecks,
  Plus,
  PlusCircle,
  Boxes,
  ClipboardCheck,
  History,
  PackagePlus,
  Pencil,
  PowerOff,
  Search,
  Settings2,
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
import { isFnbCategory } from "@/lib/category-taxonomy";
import { formatIDR } from "@/lib/pricing";
import { getAdminRouteGate, hasPermission } from "@/lib/admin-access";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";
import { BuyUnitPicker, IngredientCreateForm, parseNum, SuffixInput, type BuyUnit } from "@/components/inventory/ingredient-form";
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
  isFreshTracked,
  needsRestock,
  statusMeta,
  stockQtyLabel,
  unitsInFamily,
  updateIngredient,
  deleteIngredient,
  updateInventorySettings,
  fmtNum,
  purchaseUnits,
  savedBuyUnit,
  type PurchaseUnit,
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

function itemBadge(it: InventoryItem) {
  if (isFreshTracked(it)) {
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-500/15 dark:text-slate-400">
        Belum diisi
      </span>
    );
  }
  return statusBadge(it.status);
}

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
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  // Tab isi (PRD onboarding Stok): Produk | Bahan baku | Menu — tab kosong
  // disembunyikan. Kunci lama ?tab=stock → produk, ?tab=recipe → menu.
  const [tab, setTab] = useState(
    tabParam === "stock" ? "produk" : tabParam === "recipe" ? "menu" : tabParam ?? "",
  );
  const [hideNext, setHideNext] = useState(false);
  const [addIngredientOpen, setAddIngredientOpen] = useState(false);
  const recipeHref = (id: string, name: string, price = 0) =>
    `/admin/inventory/resep/${id}?name=${encodeURIComponent(name)}${price ? `&price=${price}` : ""}&back=${encodeURIComponent(
      `/admin/inventory?tab=${tab}`,
    )}`;
  const { user, planFeatures, planFeatureMatrix, tenantCategory } = useAdminSession();
  const isFnb = isFnbCategory(tenantCategory);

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
  const [opname, setOpname] = useState<OpnameView>({ session: null, lines: [] });
  const [recipeMenus, setRecipeMenus] = useState<RecipeMenu[]>([]);

  const [adjustTarget, setAdjustTarget] = useState<InventoryItem | null>(null);
  const [editIngredientTarget, setEditIngredientTarget] = useState<InventoryItem | null>(null);
  const [trackTarget, setTrackTarget] = useState<InventoryItem | null>(null);
  const [cardTarget, setCardTarget] = useState<InventoryItem | null>(null);
  const [showAddIngredient, setShowAddIngredient] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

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
  const tracked = useMemo(() => items.filter((it) => it.track_stock && it.kind !== "ingredient"), [items]);
  const ingredients = useMemo(() => items.filter((it) => it.kind === "ingredient"), [items]);
  const untracked = useMemo(
    () => items.filter((it) => !it.track_stock && !recipeIds.has(it.id) && it.kind !== "ingredient"),
    [items, recipeIds],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tracked.filter((it) => {
      if (q && !it.name.toLowerCase().includes(q) && !it.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tracked, search]);

  const contentTabs = [
    ...(tracked.length > 0 ? [["produk", "Produk"] as const] : []),
    ...(ingredients.length > 0 ? [["bahan", "Bahan baku"] as const] : []),
    ...(ingredients.length > 0 || recipeMenus.length > 0 ? [["menu", "Menu"] as const] : []),
  ];
  const validTabs: string[] = [...contentTabs.map(([k]) => k), "opname", "report"];
  const curTab = validTabs.includes(tab) ? tab : (contentTabs[0]?.[0] ?? "opname");

  const ingredientDialog = (
    <Dialog open={addIngredientOpen} onOpenChange={setAddIngredientOpen}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Tambah bahan baku</DialogTitle>
        </DialogHeader>
        <IngredientCreateForm
          compact
          onCreated={(it) => {
            setItems((prev) => [...prev, it]);
            setAddIngredientOpen(false);
            setTab("bahan");
          }}
          onCancel={() => setAddIngredientOpen(false)}
        />
      </DialogContent>
    </Dialog>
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

  // --- Pertama kali: belum ada bahan / menu dilacak / resep → satu pertanyaan ---
  if (ingredients.length === 0 && tracked.length === 0 && recipeMenus.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <PageHeader
          right={
            canSettings ? (
              <Button variant="outline" size="icon" onClick={() => setShowSettings(true)} title="Setelan">
                <Settings2 className="h-4 w-4" />
              </Button>
            ) : undefined
          }
        />
        <EmptyStart
          canAdjust={canAdjust}
          isFnb={isFnb}
          hasCatalog={untracked.length > 0}
          onPickProducts={() => router.push("/admin/inventory/lacak")}
          onAddIngredient={() => setAddIngredientOpen(true)}
        />
        {ingredientDialog}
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

      <StockHero items={[...tracked, ...ingredients]} />

      {!hideNext && canAdjust && ingredients.length > 0 && untracked.length > 0 && (
        <NextStepBanner
          noRecipe={recipeMenus.length === 0}
          remaining={untracked.length}
          onLater={() => setHideNext(true)}
          onGo={() => router.push("/admin/inventory/lacak?mode=recipe")}
        />
      )}

      <AttentionCards
        ingredients={ingredients}
        trackedMenus={tracked}
        recipeMenus={recipeMenus}
        onRestock={(kind) => setTab(kind === "ingredient" ? "bahan" : "produk")}
        onMenus={() => setTab("menu")}
      />

      <Tabs value={curTab} onValueChange={setTab} className="w-full">
        <TabsList>
          {contentTabs.map(([k, label]) => (
            <TabsTrigger key={k} value={k}>
              {label}
              {((k === "bahan" && ingredients.some(needsRestock)) || (k === "produk" && tracked.some(needsRestock))) && (
                <span className="ml-1.5 h-2 w-2 rounded-full bg-amber-500" />
              )}
            </TabsTrigger>
          ))}
          <TabsTrigger value="opname">
            Hitung stok
            {opname.session?.status === "open" && (
              <span className="ml-1.5 h-2 w-2 rounded-full bg-amber-500" />
            )}
          </TabsTrigger>
          <TabsTrigger value="report">Laporan</TabsTrigger>
        </TabsList>

        {/* ---------- BAHAN BAKU ---------- */}
        <TabsContent value="bahan" className="space-y-4">
          <IngredientsPanel
            ingredients={ingredients}
            canAdjust={canAdjust}
            showAdd={showAddIngredient}
            onShowAdd={setShowAddIngredient}
            onCreated={(it) => {
              setItems((prev) => [...prev, it]);
              setShowAddIngredient(false);
            }}
            onAdjust={setAdjustTarget}
            onEdit={setEditIngredientTarget}
            onCard={setCardTarget}
          />
        </TabsContent>

        {/* ---------- PRODUK (stok per unit) ---------- */}
        <TabsContent value="produk" className="space-y-4">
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
                  <SectionLabel label="Item dilacak" count={filtered.length} />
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
                              {itemBadge(it)}
                              <span className="font-medium text-foreground">{stockQtyLabel(it)}</span>
                              {it.low_stock_threshold != null && <span>· min {it.low_stock_threshold}</span>}
                              {it.category && <span className="hidden sm:inline">· {it.category}</span>}
                            </div>
                            {it.kind !== "ingredient" && it.cost_price > 0 && (
                              <div
                                className={cn(
                                  "mt-0.5 text-xs",
                                  (it.price ?? 0) > 0 && (it.price ?? 0) < it.cost_price
                                    ? "text-rose-600"
                                    : "text-muted-foreground",
                                )}
                              >
                                Modal {formatIDR(it.cost_price)}
                                {(it.price ?? 0) > 0 &&
                                  ` · untung ${formatIDR((it.price ?? 0) - it.cost_price)} (${Math.round((((it.price ?? 0) - it.cost_price) / (it.price ?? 1)) * 100)}%)`}
                              </div>
                            )}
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
                                <Plus className="mr-1 h-3.5 w-3.5" /> {isFreshTracked(it) ? "Isi stok" : "Stok"}
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </Card>
                  )}
                </section>
              )}

              {untracked.length > 0 && canAdjust && (
                <Button variant="outline" className="w-full" onClick={() => router.push("/admin/inventory/lacak")}>
                  <PlusCircle className="mr-2 h-4 w-4" /> Lacak item lain ({untracked.length} belum dilacak)
                </Button>
              )}
          {canAdjust && ingredients.length === 0 && (
            <div className="text-center">
              <Button variant="link" size="sm" onClick={() => setAddIngredientOpen(true)}>
                Mengolah bahan sendiri? Tambah bahan
              </Button>
            </div>
          )}
        </TabsContent>

        {/* ---------- MENU (berbasis resep) ---------- */}
        <TabsContent value="menu" className="space-y-4">
          {recipeMenus.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
                <ListChecks className="h-8 w-8 text-primary" />
                <div className="space-y-1">
                  <div className="text-sm font-semibold">Belum ada menu pakai resep</div>
                  <p className="mx-auto max-w-sm text-xs text-muted-foreground">
                    Pasang resep ke menu supaya stok bahan terpotong otomatis tiap menu terjual.
                  </p>
                </div>
                {canAdjust && (
                  <Button onClick={() => router.push("/admin/inventory/lacak?mode=recipe")}>Pasang resep</Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <section className="space-y-2">
                  <SectionLabel label="Menu berbasis resep" count={recipeMenus.length} />
                  <Card className="divide-y overflow-hidden p-0">
                    {recipeMenus.map((m) => {
                      const out = m.portions === 0;
                      return (
                        <div
                          key={m.item_id}
                          role={canAdjust ? "button" : undefined}
                          onClick={canAdjust ? () => router.push(recipeHref(m.item_id, m.name, m.item_price)) : undefined}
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
          onDeleted={(id) => {
            setItems((prev) => prev.filter((p) => p.id !== id));
            setEditIngredientTarget(null);
          }}
        />
      )}
      {trackTarget && (
        <TrackingDialog
          item={trackTarget}
          onClose={() => setTrackTarget(null)}
          onConvert={() => router.push(recipeHref(trackTarget.id, trackTarget.name))}
          onSaved={(updated) => {
            setItems((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            setTrackTarget(null);
          }}
        />
      )}
      {cardTarget && (
        <MovementsDialog item={cardTarget} onClose={() => setCardTarget(null)} />
      )}
      {ingredientDialog}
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
    </div>
  );
}

function IngredientsPanel({
  ingredients,
  canAdjust,
  showAdd,
  onShowAdd,
  onCreated,
  onAdjust,
  onEdit,
  onCard,
}: {
  ingredients: InventoryItem[];
  canAdjust: boolean;
  showAdd: boolean;
  onShowAdd: (v: boolean) => void;
  onCreated: (it: InventoryItem) => void;
  onAdjust: (it: InventoryItem) => void;
  onEdit: (it: InventoryItem) => void;
  onCard: (it: InventoryItem) => void;
}) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = t ? ingredients.filter((i) => i.name.toLowerCase().includes(t)) : ingredients;
    const rank = (s: string) => (s === "out" ? 0 : s === "low" ? 1 : 2);
    return [...list].sort((a, b) => rank(a.status) - rank(b.status) || a.name.localeCompare(b.name));
  }, [ingredients, q]);

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {ingredients.length > 3 && (
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Cari bahan…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
          </div>
        )}
        {canAdjust && !showAdd && (
          <Button onClick={() => onShowAdd(true)} className={cn(ingredients.length <= 3 && "sm:ml-auto")}>
            <Plus className="mr-1.5 h-4 w-4" /> Tambah bahan
          </Button>
        )}
      </div>

      {showAdd && (
        <IngredientCreateForm onCreated={onCreated} onCancel={() => onShowAdd(false)} />
      )}

      {ingredients.length === 0 ? (
        !showAdd && (
          <Card>
            <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
              <PackagePlus className="h-8 w-8 text-primary" />
              <div className="text-sm font-semibold">Belum ada bahan baku</div>
              <p className="max-w-sm text-xs text-muted-foreground">
                Bahan baku = barang yang kamu beli untuk diolah (biji kopi, susu, cup). Tambahkan dulu, lalu pakai di resep menu.
              </p>
            </CardContent>
          </Card>
        )
      ) : (
        <section className="space-y-2">
          <SectionLabel label="Bahan baku" count={shown.length} />
          <Card className="divide-y overflow-hidden p-0">
            {shown.map((it) => (
              <div
                key={it.id}
                role="button"
                tabIndex={0}
                onClick={() => onCard(it)}
                onKeyDown={(e) => e.key === "Enter" && onCard(it)}
                className="flex cursor-pointer items-center gap-3 px-4 py-3 transition hover:bg-accent/40"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{it.name}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {itemBadge(it)}
                    <span className="font-medium text-foreground">{stockQtyLabel(it)}</span>
                    {it.low_stock_threshold != null && <span>· min {it.low_stock_threshold}</span>}
                    {it.cost_price > 0 && <span>· {formatIDR(it.cost_price)}/{it.unit}</span>}
                  </div>
                </div>
                {canAdjust && (
                  <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <Button variant="ghost" size="icon" title="Edit bahan" onClick={() => onEdit(it)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => onAdjust(it)}>
                      <Plus className="mr-1 h-3.5 w-3.5" /> Stok
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}

// ---------- Layar kosong: dua jalur setara (paritas mobile _emptyStart) ----------
// Urutan ikut kategori usaha: F&B → bahan dulu; toko → produk dulu (bahan jadi link kecil).
function EmptyStart({
  canAdjust,
  isFnb,
  hasCatalog,
  onPickProducts,
  onAddIngredient,
}: {
  canAdjust: boolean;
  isFnb: boolean;
  hasCatalog: boolean;
  onPickProducts: () => void;
  onAddIngredient: () => void;
}) {
  const option = (
    key: string,
    icon: React.ReactNode,
    title: string,
    body: string,
    cta: string,
    onClick: () => void,
    primary: boolean,
  ) => (
    <div
      key={key}
      className={cn("flex flex-col gap-3 rounded-2xl border p-4", primary ? "border-primary/35 bg-primary/5" : "bg-card")}
    >
      <div className="flex items-center gap-2.5">
        <span className="text-primary">{icon}</span>
        <span className="font-semibold">{title}</span>
      </div>
      <p className="flex-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
      <Button variant={primary ? "default" : "outline"} onClick={onClick}>
        <Plus className="mr-1.5 h-4 w-4" /> {cta}
      </Button>
    </div>
  );
  const produk = option(
    "produk",
    <Package className="h-5 w-5" />,
    "Produk yang dijual langsung",
    hasCatalog
      ? "Air mineral, snack, kue titipan, sabun, sparepart. Stok dihitung per unit."
      : "Belum ada produk di katalog. Tambahkan produk dulu, lalu lacak stoknya di sini.",
    "Pilih produk",
    onPickProducts,
    !isFnb,
  );
  const bahan = option(
    "bahan",
    <Blend className="h-5 w-5" />,
    "Bahan yang diolah jadi menu",
    "Biji kopi, susu, tepung, daging. Stok bahan terpotong sesuai resep tiap menu terjual.",
    "Tambah bahan",
    onAddIngredient,
    isFnb,
  );
  return (
    <Card className="p-0">
      <div className="space-y-1 px-6 pb-2 pt-8 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Boxes className="h-7 w-7" />
        </div>
        <h2 className="text-lg font-semibold">Stok kamu masih kosong</h2>
        <p className="mx-auto max-w-md text-sm text-muted-foreground">
          Lacak barang yang kamu jual atau bahan yang kamu olah. Stoknya berkurang otomatis tiap transaksi di kasir.
        </p>
      </div>
      <div className="p-5">
        {!canAdjust ? (
          <p className="text-center text-sm text-muted-foreground">
            Minta owner atau manajer menambahkan produk atau bahan untuk dilacak.
          </p>
        ) : isFnb ? (
          <div className="grid gap-3 sm:grid-cols-2">{[bahan, produk]}</div>
        ) : (
          <div className="mx-auto max-w-md space-y-2">
            {produk}
            <div className="text-center">
              <Button variant="link" size="sm" onClick={onAddIngredient}>
                Mengolah bahan sendiri? Tambah bahan
              </Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

// ---------- Satu banner langkah berikutnya (pengganti checklist 1/3) ----------
function NextStepBanner({
  noRecipe,
  remaining,
  onLater,
  onGo,
}: {
  noRecipe: boolean;
  remaining: number;
  onLater: () => void;
  onGo: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-primary/25 bg-primary/5 p-3 sm:flex-row sm:items-center">
      <div className="flex flex-1 items-start gap-2 text-sm">
        <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>
          {noRecipe
            ? "Bahan sudah dicatat. Pasang resep ke menu supaya stok bahan terpotong otomatis saat menu terjual."
            : `${remaining} menu lagi belum pakai resep atau belum dilacak.`}
        </span>
      </div>
      <div className="flex shrink-0 justify-end gap-1">
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={onLater}>
          Nanti saja
        </Button>
        <Button size="sm" onClick={onGo}>
          {noRecipe ? "Pasang resep" : "Lanjutkan"}
        </Button>
      </div>
    </div>
  );
}

// ---------- Kartu harian: Perlu dibeli & Menu hampir habis ----------
function AttentionCards({
  ingredients,
  trackedMenus,
  recipeMenus,
  onRestock,
  onMenus,
}: {
  ingredients: InventoryItem[];
  trackedMenus: InventoryItem[];
  recipeMenus: RecipeMenu[];
  onRestock: (kind: string) => void;
  onMenus: () => void;
}) {
  const buy = [...ingredients, ...trackedMenus].filter(needsRestock);
  const menus = [
    ...recipeMenus.filter((m) => m.portions >= 0 && m.portions <= 5).map((m) => ({ name: m.name, label: m.portions === 0 ? "habis" : `${m.portions} porsi` })),
  ];
  if (buy.length === 0 && menus.length === 0) return null;
  const chip = (text: string, bad: boolean) => (
    <span
      key={text}
      className={cn(
        "rounded-full px-2 py-0.5 text-[11px] font-semibold",
        bad ? "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
      )}
    >
      {text}
    </span>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {buy.length > 0 && (
        <Card className="space-y-2 border-amber-500/30 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold">⚠️ Perlu dibeli ({buy.length})</div>
            <Button size="sm" variant="outline" onClick={() => onRestock(buy[0].kind)}>
              Restock
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {buy.slice(0, 8).map((i) => chip(`${i.name} · ${stockQtyLabel(i)}`, i.status === "out"))}
            {buy.length > 8 && <span className="text-[11px] text-muted-foreground">+{buy.length - 8} lagi</span>}
          </div>
        </Card>
      )}
      {menus.length > 0 && (
        <Card className="space-y-2 border-rose-500/20 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold">🍽️ Menu hampir habis ({menus.length})</div>
            <Button size="sm" variant="ghost" onClick={onMenus}>
              Lihat
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {menus.slice(0, 8).map((m) => chip(`${m.name} · ${m.label}`, m.label === "habis"))}
          </div>
        </Card>
      )}
    </div>
  );
}

// Hero ringkasan stok — PARITAS _stockHero inventory_screen.dart mobile.
// Nilai stok = Σ max(qty,0) × harga beli; Habis tak termasuk "Belum diisi".
function StockHero({ items }: { items: InventoryItem[] }) {
  const value = items.reduce((s, it) => s + Math.max(0, it.stock_qty) * (it.cost_price || 0), 0);
  const fresh = items.filter(isFreshTracked).length;
  const low = items.filter((it) => it.status === "low").length;
  const out = items.filter((it) => it.status === "out" && !isFreshTracked(it)).length;
  const noCost = items.filter((it) => !(it.cost_price > 0)).length;
  const stats: [string, number, string][] = [
    ["Menipis", low, low > 0 ? "text-amber-300" : ""],
    ["Habis", out, out > 0 ? "text-rose-300" : ""],
    ["Belum diisi", fresh, ""],
  ];
  return (
    <div className="rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-5 text-white shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
      <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/70">Nilai stok</div>
      <div className="mt-1 text-[30px] font-black leading-tight tracking-tight">
        Rp{Math.round(value).toLocaleString("id-ID")}
      </div>
      <div className="mt-0.5 text-xs text-white/70">
        {items.length} item dilacak{noCost > 0 ? ` · ${noCost} belum ada harga beli` : ""}
      </div>
      <div className="mt-4 grid grid-cols-3 divide-x divide-white/15 rounded-xl border border-white/15 bg-white/10">
        {stats.map(([label, n, tone]) => (
          <div key={label} className="px-2 py-2.5 text-center">
            <div className={cn("text-lg font-extrabold tabular-nums", tone)}>{n}</div>
            <div className="text-[11px] text-white/70">{label}</div>
          </div>
        ))}
      </div>
    </div>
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
          <p className="text-xs text-muted-foreground">Pantau stok bahan & menu</p>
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
  onDeleted,
}: {
  item: InventoryItem;
  onClose: () => void;
  onSaved: (item: InventoryItem) => void;
  onDeleted: (id: string) => void;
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

  async function remove() {
    if (
      !window.confirm(
        `Hapus ${item.name}? Bahan hilang dari daftar stok; riwayat mutasi & HPP penjualan lama tetap tersimpan.`,
      )
    )
      return;
    setSaving(true);
    try {
      await deleteIngredient(item.id);
      toast.success("Bahan dihapus");
      onDeleted(item.id);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } }).response?.data?.error;
      toast.error(msg || "Gagal menghapus bahan");
    } finally {
      setSaving(false);
    }
  }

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
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" className="text-rose-600" onClick={() => void remove()} disabled={saving}>
            Hapus bahan
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>
              Batal
            </Button>
            <Button onClick={() => void submit()} disabled={saving}>
              {saving ? "Menyimpan..." : "Simpan perubahan"}
            </Button>
          </div>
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
  // Catat sbg pembelian (default nyala) — masuk Pengeluaran "Pembelian stok",
  // tak mengurangi laba (biaya sudah lewat HPP saat terjual).
  const [recordPurchase, setRecordPurchase] = useState(true);
  const [vendor, setVendor] = useState("");
  const [payMethod, setPayMethod] = useState("Cash");
  // Satuan beli (kg/liter/kemasan…) → dikonversi ke satuan dasar item.
  const familyBase = ["g", "ml"].includes(item.unit) ? item.unit : "pcs";
  // Default = satuan beli terakhir (diingat per item) — cegah "2" tercatat 2 g.
  const [buy, setBuy] = useState<BuyUnit>(() => savedBuyUnit(item));
  const qtyN = parseNum(qty) ?? 0;
  const costN = parseNum(unitCost) ?? 0;
  const qtyBase = qtyN * buy.factor;
  const purchaseTotal = Math.round(qtyN * costN);
  const showPurchase = reason === "restock" && costN > 0 && qtyN > 0;

  async function submit() {
    const n = qtyBase;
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
        unit_cost: reason === "restock" ? Math.round((costN / buy.factor) * 100) / 100 : 0,
        note,
        purchase_unit: buy.label,
        purchase_factor: buy.factor,
        purchase: showPurchase && recordPurchase
          ? { record: true, amount: purchaseTotal, vendor, payment_method: payMethod }
          : undefined,
      });
      toast.success(
        showPurchase && recordPurchase ? "Stok diperbarui & pembelian dicatat" : "Stok diperbarui",
      );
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
          {["g", "ml", "pcs"].includes(item.unit) && (
            <div className="space-y-1.5">
              <Label className="text-xs">Diisi per</Label>
              <BuyUnitPicker base={familyBase} value={buy} onChange={setBuy} />
            </div>
          )}
          <div className="space-y-1">
            <Label>
              {reason === "manual" ? "Hitungan fisik" : "Jumlah"} <span className="text-rose-600">*</span>
            </Label>
            <SuffixInput
              value={qty}
              onChange={setQty}
              placeholder={reason === "manual" ? "mis. 12" : "mis. 5"}
              suffix={buy.label}
            />
            {buy.factor !== 1 && qtyBase > 0 && (
              <p className="text-[11px] font-medium text-primary">
                = {fmtNum(qtyBase)} {item.unit}
              </p>
            )}
            {reason === "manual" && (
              <p className="text-xs text-muted-foreground">
                Sistem akan mencatat selisih dari stok saat ini.
              </p>
            )}
          </div>
          {reason === "restock" && (
            <div className="space-y-1">
              <Label>
                Harga beli <span className="font-normal text-muted-foreground">(opsional)</span>
              </Label>
              <SuffixInput value={unitCost} onChange={setUnitCost} placeholder="0" prefix="Rp" suffix={`/${buy.label}`} />
              {costN > 0 && buy.factor !== 1 && (
                <p className="text-[11px] font-medium text-primary">
                  = Rp{fmtNum(costN / buy.factor)} / {item.unit}
                </p>
              )}
            </div>
          )}
          {showPurchase && (
            <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">Catat sebagai pembelian</p>
                  <p className="text-xs text-muted-foreground">
                    Total <b>Rp{formatIDR(purchaseTotal)}</b> masuk ke Pengeluaran (Pembelian stok). Tidak mengurangi
                    laba dua kali — biayanya sudah dihitung sebagai HPP saat barang terjual.
                  </p>
                </div>
                <Switch checked={recordPurchase} onCheckedChange={setRecordPurchase} />
              </div>
              {recordPurchase && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs">Supplier (opsional)</Label>
                    <Input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="mis. Toko Biji Kopi Jaya" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Dibayar dengan</Label>
                    <div className="grid grid-cols-4 gap-1">
                      {[
                        { v: "Cash", l: "Tunai" },
                        { v: "Transfer", l: "Transfer" },
                        { v: "QRIS", l: "QRIS" },
                        { v: "Belum dibayar", l: "Belum" },
                      ].map((m) => (
                        <Button
                          key={m.v}
                          type="button"
                          size="sm"
                          variant={payMethod === m.v ? "default" : "outline"}
                          onClick={() => setPayMethod(m.v)}
                        >
                          {m.l}
                        </Button>
                      ))}
                    </div>
                  </div>
                </>
              )}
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
  onConvert,
  onSaved,
}: {
  item: InventoryItem;
  onClose: () => void;
  onConvert: () => void;
  onSaved: (item: InventoryItem) => void;
}) {
  const [unit, setUnit] = useState(item.unit || "pcs");
  const [threshold, setThreshold] = useState(
    item.low_stock_threshold != null ? String(item.low_stock_threshold) : "",
  );
  const [cost, setCost] = useState(item.cost_price > 0 ? String(Math.round(item.cost_price)) : "");
  const [saving, setSaving] = useState<"save" | "stop" | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [confirmConvert, setConfirmConvert] = useState(false);
  const customUnit = !TRACK_UNITS.includes(unit);

  async function save(track: boolean) {
    const n = threshold.trim() === "" ? null : Number(threshold.replace(",", "."));
    if (n != null && (Number.isNaN(n) || n < 0)) {
      toast.error("“Ingatkan bila tinggal” harus angka ≥ 0");
      return;
    }
    const costDigits = cost.replace(/[^0-9]/g, "");
    const costN = costDigits === "" ? null : Number(costDigits);
    // Kirim hanya bila diubah — harga beli rata-rata (pecahan) tak tertimpa pembulatan.
    const costChanged = track && costN != null && costN !== Math.round(item.cost_price);
    setSaving(track ? "save" : "stop");
    try {
      const updated = await setTracking(item.id, {
        track_stock: track,
        unit: unit.trim() || "pcs",
        low_stock_threshold: n,
        ...(costChanged ? { cost_price: costN } : {}),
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

        {confirmConvert ? (
          <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
            <p className="font-semibold">Ubah {item.name} jadi menu resep?</p>
            <p className="text-muted-foreground">
              Sisa stok <span className="font-semibold text-foreground">{stockQtyLabel(item)}</span> akan dinolkan saat
              resep disimpan (tercatat di kartu stok). Setelah itu tiap terjual memotong stok bahan baku.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setConfirmConvert(false)}>
                Batal
              </Button>
              <Button size="sm" onClick={onConvert}>
                Lanjut isi resep
              </Button>
            </div>
          </div>
        ) : confirmStop ? (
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
              <Label>Ingatkan bila tinggal</Label>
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
            <div className="space-y-1.5">
              <Label>Harga beli / {unit || "pcs"} (modal)</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">Rp</span>
                <Input
                  inputMode="numeric"
                  value={cost ? Number(cost.replace(/[^0-9]/g, "") || 0).toLocaleString("id-ID") : ""}
                  onChange={(e) => setCost(e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="mis. 2.900"
                  className="pl-10"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Dipakai menghitung modal & untung penjualan berikutnya. Laporan penjualan yang sudah lewat tidak berubah.
                Terima stok dengan harga beli juga memperbarui angka ini (rata-rata).
              </p>
            </div>
          </div>
        )}

        {!confirmStop && !confirmConvert && (
          <button
            type="button"
            onClick={() => (item.stock_qty !== 0 ? setConfirmConvert(true) : onConvert())}
            disabled={saving !== null}
            className="flex w-full items-center gap-3 rounded-xl border p-3 text-left text-sm transition hover:bg-accent"
          >
            <Blend className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="flex-1">
              <span className="block font-semibold">Ubah jadi menu resep</span>
              <span className="block text-xs text-muted-foreground">Untuk menu racikan — stok dihitung dari bahan baku.</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        )}

        {!confirmStop && !confirmConvert && (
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

  // Untung per menu: menu ber-resep (HPP dari takaran bahan) + item jual yang
  // dilacak stoknya (HPP = harga beli rata-rata). Item tanpa harga beli dilewati.
  const marginRows = useMemo(() => {
    const fromStock = items
      .filter((it) => it.track_stock && it.is_sellable && (it.price ?? 0) > 0 && it.cost_price > 0)
      .map((it) => ({ item_id: it.id, name: it.name, item_price: it.price ?? 0, hpp_per_portion: it.cost_price }));
    return [...recipeMenus, ...fromStock].sort((a, b) => a.name.localeCompare(b.name));
  }, [items, recipeMenus]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatCard label="Item terlacak" value={String(summary.tracked)} />
        <StatCard label="Menipis" value={String(summary.low)} tone="low" />
        <StatCard label="Habis" value={String(summary.out)} tone="out" />
        <StatCard label="Nilai stok" value={formatIDR(summary.value)} />
      </div>

      {marginRows.length > 0 && (
        <Card>
          <CardContent className="py-3">
            <h3 className="mb-2 text-sm font-semibold">Modal (HPP) & untung per menu</h3>
            <div className="space-y-1.5">
              {marginRows.map((m) => {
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
  // Satuan hitung per baris (default: satuan beli tersimpan) — orang menimbang
  // "1,2 kg", bukan 1200 g. Disimpan ke item agar sesi berikutnya ingat.
  const [units, setUnits] = useState<Record<string, PurchaseUnit>>({});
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

  async function saveLine(itemId: string, raw: string, u: PurchaseUnit) {
    const n = parseNum(raw);
    if (n == null || !Number.isFinite(n)) return;
    try {
      await saveOpnameLine({
        item_id: itemId,
        counted_qty: n * u.factor,
        purchase_unit: u.factor !== 1 ? u.label : undefined,
        purchase_factor: u.factor,
      });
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
            <h3 className="font-semibold">Hitung ulang stok (opname)</h3>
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
          const u = units[l.item_id] ?? savedBuyUnit(l);
          const options = [
            ...purchaseUnits(["g", "ml"].includes(l.unit) ? l.unit : "pcs"),
            ...(u.key === "pack" ? [u] : []),
          ];
          const draft =
            drafts[l.item_id] ?? (l.counted_qty != null ? String(Number((l.counted_qty / u.factor).toFixed(3))) : "");
          const draftN = parseNum(draft);
          const variance = draftN == null || Number.isNaN(draftN) ? null : draftN * u.factor - l.system_qty;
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
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  <div className="flex items-center gap-1.5">
                    <Input
                      className="w-24"
                      inputMode="decimal"
                      placeholder="fisik"
                      value={draft}
                      onChange={(e) =>
                        setDrafts((d) => ({ ...d, [l.item_id]: e.target.value }))
                      }
                      onBlur={(e) => {
                        if (e.target.value.trim() !== "") saveLine(l.item_id, e.target.value, u);
                      }}
                    />
                    {options.length > 1 && (
                      <select
                        value={u.key}
                        onChange={(e) => {
                          const nu = options.find((o) => o.key === e.target.value) ?? u;
                          setUnits((m) => ({ ...m, [l.item_id]: nu }));
                          if (draft.trim() !== "") saveLine(l.item_id, draft, nu);
                        }}
                        className="h-9 rounded-md border bg-background px-2 text-sm"
                        title="Satuan hitungan"
                      >
                        {options.map((o) => (
                          <option key={o.key} value={o.key}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  {u.factor !== 1 && draftN != null && draftN > 0 && (
                    <span className="text-[11px] font-medium text-primary">
                      = {fmtNum(draftN * u.factor)} {l.unit}
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

"use client";

import { confirmAction } from "@/components/ui/confirm-dialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  Blend,
  Package,
  ChevronRight,
  ListChecks,
  Plus,
  PlusCircle,
  Boxes,
  ClipboardCheck,
  CheckCircle2,
  Minus,
  History,
  PackagePlus,
  PowerOff,
  Search,
  Settings2,
  MoreVertical,
  HelpCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { StockItemDetail, type AdjustMode } from "./stock-item-detail";
import { BuyUnitPicker, IngredientCreateForm, parseNum, SuffixInput, type BuyUnit } from "@/components/inventory/ingredient-form";
import {
  adjustStock,
  cancelOpname,
  closeOpname,
  currentOpname,
  getInventorySettings,
  listInventoryItems,
  listRecipeMenus,
  openOpname,
  saveOpnameLine,
  setTracking,
  isFreshTracked,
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
} from "@/lib/inventory";

export default function InventoryPage() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  // Tampilan: daftar stok | hitung stok (opname). ?tab=opname dipertahankan.
  const [view, setView] = useState<"list" | "opname">(tabParam === "opname" ? "opname" : "list");
  // Daftar resep = dialog sekunder (tautan "N menu memakai resep"). ?tab=recipe → langsung terbuka.
  const [recipesOpen, setRecipesOpen] = useState(
    tabParam === "recipe" || tabParam === "menu" || tabParam === "resep",
  );
  const [filter, setFilter] = useState<StockFilter>("all");
  const [helpOpen, setHelpOpen] = useState(false);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [addIngredientOpen, setAddIngredientOpen] = useState(false);
  const recipeHref = (id: string, name: string, price = 0) =>
    `/admin/inventory/resep/${id}?name=${encodeURIComponent(name)}${price ? `&price=${price}` : ""}&back=${encodeURIComponent(
      `/admin/inventory?tab=resep`,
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
  const [adjustMode, setAdjustMode] = useState<AdjustMode>("restock");
  // Detail item = layar sendiri (?item=<id>), paritas _StockItemScreen mobile.
  const detailId = searchParams.get("item");
  const detailItem = useMemo(() => (detailId ? items.find((i) => i.id === detailId) ?? null : null), [detailId, items]);
  const openDetail = (it: InventoryItem) => router.push(`${pathname}?item=${it.id}`);
  const closeDetail = () => router.push(pathname);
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

  const allStock = useMemo(() => {
    const rank = (e: InventoryItem) => (isFreshTracked(e) ? 2 : e.status === "out" ? 0 : e.status === "low" ? 1 : 3);
    return [...ingredients, ...tracked].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }, [ingredients, tracked]);
  const counts = useMemo(
    () =>
      Object.fromEntries(FILTERS.map(([k]) => [k, allStock.filter((e) => inStockFilter(e, k)).length])) as Record<
        StockFilter,
        number
      >,
    [allStock],
  );
  const freshCount = counts.fresh;
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allStock.filter((e) => inStockFilter(e, filter) && (!q || e.name.toLowerCase().includes(q)));
  }, [allStock, filter, search]);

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
      {detailItem ? (
        <StockItemDetail
          item={detailItem}
          canAdjust={canAdjust}
          onBack={closeDetail}
          onAdjust={(mode) => {
            setAdjustMode(mode);
            setAdjustTarget(detailItem);
          }}
          onSettings={() =>
            detailItem.kind === "ingredient" ? setEditIngredientTarget(detailItem) : setTrackTarget(detailItem)
          }
          onConvert={() => router.push(recipeHref(detailItem.id, detailItem.name, detailItem.price ?? 0))}
          usedIn={recipeMenus.filter((m) => m.ingredient_ids.includes(detailItem.id))}
          onOpenRecipe={(id, name) => {
            const m = recipeMenus.find((x) => x.item_id === id);
            router.push(recipeHref(id, name, m?.item_price ?? 0));
          }}
          onUntrack={async () => {
            if (
              !(await confirmAction({ title: `Berhenti lacak ${detailItem.name}?`, description: "Stoknya tidak lagi dihitung dan tidak muncul di daftar Stok. Riwayat tetap tersimpan.", confirmLabel: "Berhenti lacak", destructive: true }))
            )
              return;
            try {
              const updated = await setTracking(detailItem.id, { track_stock: false });
              toast.success(`${detailItem.name} tidak dilacak lagi`);
              setItems((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
              closeDetail();
            } catch {
              toast.error("Gagal");
            }
          }}
        />
      ) : (
      <>
      <PageHeader
        right={
          <div className="flex items-center gap-2">
            {canAdjust && ingredients.length > 0 && view !== "opname" && (
              <Button onClick={() => setReceiveOpen(true)} title="Catat barang masuk, stok bertambah & harga beli tersimpan">
                <PackagePlus className="mr-2 h-4 w-4" /> Terima barang
              </Button>
            )}
            <Button variant="outline" size="icon" title="Cara kerja stok" onClick={() => setHelpOpen(true)}>
              <HelpCircle className="h-4 w-4" />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" title="Lainnya">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 p-1.5">
                {canOpname && (
                  <DropdownMenuItem className="py-2" onClick={() => setView("opname")}>
                    <span className="mr-3 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted"><ClipboardCheck className="h-4 w-4" /></span>
                    <span className="flex min-w-0 flex-col">
                      <span>Hitung stok (opname)</span>
                      <span className="truncate text-xs text-muted-foreground">Cocokkan dengan hitungan fisik</span>
                    </span>
                  </DropdownMenuItem>
                )}
                {canAdjust && (
                  <>
                    <DropdownMenuItem className="py-2" onClick={() => setAddIngredientOpen(true)}>
                      <span className="mr-3 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted"><Plus className="h-4 w-4" /></span>
                    <span className="flex min-w-0 flex-col">
                      <span>Tambah bahan</span>
                      <span className="truncate text-xs text-muted-foreground">Mis. biji kopi, susu, cup</span>
                    </span>
                    </DropdownMenuItem>
                    <DropdownMenuItem className="py-2" onClick={() => router.push("/admin/inventory/lacak")}>
                      <span className="mr-3 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted"><PlusCircle className="h-4 w-4" /></span>
                    <span className="flex min-w-0 flex-col">
                      <span>Lacak produk</span>
                      <span className="truncate text-xs text-muted-foreground">Stok per unit, mis. air mineral</span>
                    </span>
                    </DropdownMenuItem>
                    <DropdownMenuItem className="py-2" onClick={() => router.push("/admin/inventory/lacak?mode=recipe")}>
                      <span className="mr-3 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted"><ListChecks className="h-4 w-4" /></span>
                    <span className="flex min-w-0 flex-col">
                      <span>Atur resep menu</span>
                      <span className="truncate text-xs text-muted-foreground">Takaran bahan per porsi</span>
                    </span>
                    </DropdownMenuItem>
                  </>
                )}
                {canSettings && (canAdjust || canOpname) && <DropdownMenuSeparator />}
                {canSettings && (
                  <DropdownMenuItem className="py-2" onClick={() => setShowSettings(true)}>
                    <span className="mr-3 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted"><Settings2 className="h-4 w-4" /></span>
                    <span className="flex min-w-0 flex-col">
                      <span>Pengaturan stok</span>
                      <span className="truncate text-xs text-muted-foreground">Stok minus, menu habis, modul</span>
                    </span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      />

      <ReceiveDialog
        open={receiveOpen}
        onOpenChange={setReceiveOpen}
        items={ingredients}
        onDone={() => void loadCore()}
      />

      {view === "opname" ? (
        <div className="space-y-3">
          <Button variant="ghost" size="sm" className="-ml-2" onClick={() => setView("list")}>
            ← Kembali ke daftar stok
          </Button>
          <OpnamePanel
            view={opname}
            canOpname={canOpname}
            onChange={(v) => setOpname(v)}
            onClosed={() => loadCore()}
          />
        </div>
      ) : (
        <>
          {freshCount > 0 && canAdjust && ingredients.some(isFreshTracked) && (
            <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3">
              <Boxes className="h-5 w-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{freshCount} item belum diisi stok awalnya</div>
                <div className="text-xs text-muted-foreground">Catat jumlah yang ada sekarang supaya potong stok akurat.</div>
              </div>
              <Button variant="ghost" size="sm" className="text-primary" onClick={() => setReceiveOpen(true)}>
                Isi sekarang
              </Button>
            </div>
          )}

          {opname.session?.status === "open" && canOpname && (
            <button
              type="button"
              onClick={() => setView("opname")}
              className="flex w-full items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-left text-sm font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
            >
              <ClipboardCheck className="h-4 w-4" /> Hitung stok sedang berjalan, lanjutkan
              <ChevronRight className="ml-auto h-4 w-4" />
            </button>
          )}

          {/* Chip filter cuma muncul kalau ada yg menipis/habis; "belum diisi" diurus banner. */}
          {(filter !== "all" || counts.low > 0 || counts.out > 0) && (<>
          <div className="flex flex-wrap gap-2">
            {FILTERS.filter(([k]) => k !== "fresh" && (k === "all" || counts[k] > 0 || filter === k)).map(([k, label, tone]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                title={FILTER_HINT[k]}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-sm font-semibold transition",
                  filter === k ? tone.on : cn("bg-card", tone.off),
                )}
              >
                {label} {counts[k]}
              </button>
            ))}
          </div>

          <p className="-mt-1 px-0.5 text-xs text-muted-foreground">{FILTER_HINT[filter]}</p>
          </>)}

          {allStock.length > 5 && (
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Cari stok…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
          )}

          {allStock.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-sm text-muted-foreground">
                Belum ada bahan atau produk yang dilacak.
              </CardContent>
            </Card>
          ) : shown.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-sm text-muted-foreground">Tidak ada item di sini.</CardContent>
            </Card>
          ) : (
            <Card className="divide-y overflow-hidden p-0">
              {shown.map((it) => (
                <SimpleStockRow key={it.id} it={it} onOpen={() => openDetail(it)} />
              ))}
            </Card>
          )}

          <div className="space-y-2">
            {recipeMenus.length > 0 && (
              <div className="text-center">
                <Button variant="link" size="sm" onClick={() => setRecipesOpen(true)}>
                  {recipeMenus.length} menu memakai resep · Lihat
                </Button>
              </div>
            )}
            {canAdjust && untracked.length > 0 && (
              <LinkRow
                icon={<PlusCircle className="h-4 w-4" />}
                title="Lacak produk lain"
                sub="Hitung stok produk jadi per unit"
                right={`${untracked.length} belum dilacak`}
                onClick={() => router.push("/admin/inventory/lacak")}
              />
            )}
          </div>
        </>
      )}
      </>
      )}

      {adjustTarget && (
        <AdjustDialog
          item={adjustTarget}
          initialReason={adjustMode}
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
          onSaved={(updated) => {
            setItems((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            setTrackTarget(null);
          }}
        />
      )}
      {ingredientDialog}
      <Dialog open={recipesOpen} onOpenChange={setRecipesOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Resep menu</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Takaran bahan per porsi. Tiap menu terjual, bahan di resepnya terpotong otomatis.
          </p>
          <div className="max-h-[55vh] divide-y overflow-y-auto rounded-xl border">
            {recipeMenus.map((m) => (
              <button
                key={m.item_id}
                type="button"
                onClick={() => router.push(recipeHref(m.item_id, m.name, m.item_price))}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-accent/40"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{m.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {m.line_count} bahan ·{" "}
                    {m.hpp_per_portion > 0
                      ? `Modal ${formatIDR(Math.round(m.hpp_per_portion))}/porsi`
                      : "Modal belum terhitung"}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
          {canAdjust && (
            <Button variant="outline" onClick={() => router.push("/admin/inventory/lacak?mode=recipe")}>
              <Plus className="mr-2 h-4 w-4" /> Pasang resep ke menu lain
            </Button>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cara kerja stok</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {HELP_POINTS.map(([t, b]) => (
              <div key={t}>
                <div className="text-sm font-semibold">{t}</div>
                <p className="text-sm text-muted-foreground">{b}</p>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button onClick={() => setHelpOpen(false)}>Mengerti</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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

type StockFilter = "all" | "fresh" | "low" | "out";
const FILTERS: [StockFilter, string, { on: string; off: string }][] = [
  ["all", "Semua", { on: "border-primary bg-primary text-primary-foreground", off: "text-muted-foreground" }],
  ["fresh", "Belum diisi", { on: "border-slate-600 bg-slate-600 text-white", off: "text-slate-600 dark:text-slate-300" }],
  ["low", "Menipis", { on: "border-amber-500 bg-amber-500 text-white", off: "text-amber-700 dark:text-amber-300" }],
  ["out", "Habis", { on: "border-rose-600 bg-rose-600 text-white", off: "text-rose-700 dark:text-rose-300" }],
];
const FILTER_HINT: Record<StockFilter, string> = {
  all: "Ketuk item untuk lihat riwayat & ubah stok.",
  fresh: "Stok awal belum dicatat, isi lewat Terima barang.",
  low: "Sudah di bawah batas minimum, saatnya belanja.",
  out: "Stok 0 atau minus, segera isi ulang.",
};

const HELP_POINTS: [string, string][] = [
  ["Daftar stok", "Semua bahan & produk yang dilacak beserta sisanya. Klik item untuk lihat riwayat, ubah stok, atau catat rusak."],
  ["Terima barang", "Catat barang yang baru dibeli/datang. Stok bertambah & harga beli tersimpan untuk hitung modal."],
  ["Resep menu", "Takaran bahan per porsi. Tiap menu terjual, bahan di resepnya terpotong otomatis."],
  ["Hitung stok (opname)", "Cocokkan stok di aplikasi dengan hitungan fisik. Selisihnya disesuaikan otomatis."],
  ["Filter", "Belum diisi = stok awal belum dicatat. Menipis = di bawah batas minimum. Habis = sudah 0 atau minus."],
];

function inStockFilter(e: InventoryItem, f: StockFilter) {
  if (f === "fresh") return isFreshTracked(e);
  if (f === "low") return !isFreshTracked(e) && e.status === "low";
  if (f === "out") return !isFreshTracked(e) && e.status === "out";
  return true;
}

// Baris ringkas: nama + jenis/status di kiri, sisa stok berwarna di kanan.
function SimpleStockRow({ it, onOpen }: { it: InventoryItem; onOpen: () => void }) {
  const fresh = isFreshTracked(it);
  const kind = it.kind === "ingredient" ? "Bahan" : "Produk";
  const tone = fresh || it.status === "ok" ? "" : it.status === "out" ? "text-rose-600" : "text-amber-600";
  const label = fresh ? "Belum diisi" : statusMeta(it.status).label;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      className="flex cursor-pointer items-center gap-3 px-4 py-3 transition hover:bg-accent/40"
    >
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{it.name}</div>
        <div className={cn("mt-0.5 text-xs font-medium text-muted-foreground", tone)}>
          {it.status === "ok" || fresh ? kind : `${kind} · ${label}`}
        </div>
      </div>
      {fresh ? (
        <div className="shrink-0 text-xs font-medium text-muted-foreground">Belum diisi</div>
      ) : (
        <div className={cn("shrink-0 text-sm font-bold tabular-nums", tone)}>{stockQtyLabel(it)}</div>
      )}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </div>
  );
}

function LinkRow({
  icon,
  title,
  sub,
  right,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  sub?: string;
  right: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left transition enabled:hover:bg-accent/40"
    >
      <span className="text-muted-foreground">{icon}</span>
      <span className="flex flex-1 flex-col">
        <span className="text-sm font-semibold">{title}</span>
        {sub && <span className="truncate text-xs text-muted-foreground">{sub}</span>}
      </span>
      <span className="text-xs font-semibold text-muted-foreground">{right}</span>
      {onClick && <ChevronRight className="h-4 w-4 text-muted-foreground" />}
    </button>
  );
}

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
// ---------- A. Setup belum selesai: satu kartu checklist (paritas _setupCard mobile) ----------
// Pilihan satuan saat terima barang: satuan beli bahan (mis. karton = 24 pcs)
// + satuan umum se-keluarga. [satuan, jumlah satuan dasar per 1 satuan].
function receiveUnits(it: InventoryItem): [string, number][] {
  // Sama dgn "Biasanya beli per" di form bahan + kemasan tersimpan; tersimpan dulu.
  const base = it.unit === "g" || it.unit === "ml" ? it.unit : "pcs";
  const saved = savedBuyUnit(it);
  const out: [string, number][] = purchaseUnits(base).map((p) => [p.label, p.factor]);
  if (!out.some((o) => o[0] === saved.label)) out.push([saved.label, saved.factor]); // kemasan
  return out;
}

function fmtQty(v: number) {
  return (Math.round(v * 100) / 100).toLocaleString("id-ID");
}

function ReceiveDialog({
  open,
  onOpenChange,
  items,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  items: InventoryItem[];
  onDone: () => void;
}) {
  const [qty, setQty] = useState<Record<string, string>>({});
  const [cost, setCost] = useState<Record<string, string>>({});
  // Satuan input per bahan (kg/g/l/ml/pcs/satuan beli) - paritas _ReceiveScreen mobile.
  const [unitSel, setUnitSel] = useState<Record<string, string>>({});
  const [q, setQ] = useState("");
  const [saving, setSaving] = useState(false);
  const selOf = (it: InventoryItem) => {
    const opts = receiveUnits(it);
    const cur = unitSel[it.id] ?? savedBuyUnit(it).label;
    return opts.find((o) => o[0] === cur) ?? opts[0];
  };
  useEffect(() => {
    if (open) {
      setQty({});
      setCost({});
      setUnitSel({});
      setQ("");
    }
  }, [open]);
  const filled = items.filter((it) => (parseNum(qty[it.id] ?? "") ?? 0) > 0);
  const shown = q.trim() ? items.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase())) : items;

  async function save() {
    setSaving(true);
    let ok = 0;
    let err = "";
    for (const it of filled) {
      try {
        const f = selOf(it)[1];
        await adjustStock({
          item_id: it.id,
          delta: (parseNum(qty[it.id] ?? "") ?? 0) * f,
          reason: "restock",
          unit_cost: (parseNum(cost[it.id] ?? "") ?? 0) / f,
          note: "Terima barang",
        });
        ok++;
      } catch {
        err ||= it.name;
      }
    }
    setSaving(false);
    if (err) toast.error(`${ok} dari ${filled.length} tersimpan`, { description: `Gagal: ${err}` });
    else toast.success(`${ok} bahan diterima`);
    if (ok > 0) {
      onDone();
      if (!err) onOpenChange(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Terima barang</DialogTitle>
          <DialogDescription>Isi jumlah yang datang. Kosongkan yang tidak.</DialogDescription>
        </DialogHeader>
        {items.length > 6 && (
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Cari bahan…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
          </div>
        )}
        <div className="-mx-1 min-h-0 flex-1 divide-y overflow-y-auto px-1">
          {shown.map((it) => {
            const opts = receiveUnits(it);
            const sel = selOf(it);
            const n = parseNum(qty[it.id] ?? "") ?? 0;
            return (
              <div key={it.id} className="space-y-2 py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="truncate text-sm font-semibold">{it.name}</div>
                  <div className="shrink-0 text-xs text-muted-foreground">
                    {isFreshTracked(it) ? "Belum diisi" : `Stok ${stockQtyLabel(it)}`}
                  </div>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="flex max-w-full shrink-0 overflow-x-auto sm:min-w-[186px]">
                  {/* Segmen satuan: tinggi 44px, lebar segmen sama, kapsul meluncur. */}
                  <div
                    className="relative flex h-11 shrink-0 rounded-lg bg-muted p-[3px]"
                    style={{ width: opts.length * 60 + 6 }}
                  >
                    <span
                      aria-hidden
                      className="absolute bottom-[3px] top-[3px] w-[60px] rounded-md bg-card shadow-sm transition-transform duration-200 ease-out"
                      style={{ transform: `translateX(${Math.max(0, opts.findIndex((o) => o[0] === sel[0])) * 60}px)` }}
                    />
                    {opts.map(([u]) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setUnitSel((p) => ({ ...p, [it.id]: u }))}
                        className={cn(
                          "relative z-10 w-[60px] truncate px-1 text-sm font-semibold transition-colors",
                          u === sel[0] ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-1 items-center gap-2">
                  <div className="relative flex-1">
                  <Input
                    inputMode="decimal"
                    value={qty[it.id] ?? ""}
                    onChange={(e) => setQty((p) => ({ ...p, [it.id]: e.target.value }))}
                    placeholder="Jumlah"
                    className="h-11 pr-14"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                    {sel[0]}
                  </span>
                  </div>
                  <div className="relative flex-1">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">Rp</span>
                    <Input
                      inputMode="numeric"
                      value={cost[it.id] ?? ""}
                      onChange={(e) => setCost((p) => ({ ...p, [it.id]: e.target.value.replace(/[^0-9]/g, "") }))}
                      placeholder={`Harga / ${sel[0]}`}
                      className="h-11 pl-9"
                    />
                  </div>
                </div>
                </div>
                {n > 0 && sel[1] !== 1 && (
                  <div className="text-[11px] text-muted-foreground">
                    = {fmtQty(n * sel[1])} {it.unit}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="text-[11px] text-muted-foreground">Harga beli opsional, dipakai untuk hitung modal per porsi.</div>
        <DialogFooter>
          <Button disabled={filled.length === 0 || saving} onClick={save} className="w-full sm:w-auto">
            {saving ? "Menyimpan…" : filled.length ? `Simpan ${filled.length} bahan` : "Simpan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Hero ringkasan stok - PARITAS _stockHero inventory_screen.dart mobile.
// Nilai stok = Σ max(qty,0) × harga beli; Habis tak termasuk "Belum diisi".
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

// ---------- Edit bahan baku (nama, satuan, harga beli, ambang) - mirror mobile _EditIngredientSheet ----------
const INGREDIENT_UNIT_OPTIONS: { value: string; label: string }[] = [
  { value: "g", label: "Berat: gram (mg, ons, kg)" },
  { value: "ml", label: "Volume: ml (sdt, sdm, cup, liter)" },
  { value: "pcs", label: "Hitungan: pcs (buah, butir, lusin)" },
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
  // stok / belum dipakai resep - backend yang menolak; di sini cuma peringatan.
  const familyChanged = !unitsInFamily(item.unit).includes(unit.trim().toLowerCase());

  async function remove() {
    if (
      !(await confirmAction({ title: `Hapus ${item.name}?`, description: "Bahan hilang dari daftar stok. Riwayat mutasi dan HPP penjualan lama tetap tersimpan.", confirmLabel: "Hapus", destructive: true }))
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
          <DialogTitle>Edit bahan: {item.name}</DialogTitle>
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
            {/* Label & bantuan = _EditIngredientSheet mobile. */}
            <Label>Harga beli</Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">Rp</span>
              <Input
                inputMode="numeric"
                value={cost}
                onChange={(e) => setCost(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="mis. 120"
                className="pl-10 pr-14"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">/{unit}</span>
            </div>
          </div>
          <div className="space-y-1">
            <Label>Ingatkan bila tinggal</Label>
            <div className="relative">
              <Input
                inputMode="decimal"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value.replace(/[^0-9.,]/g, ""))}
                placeholder="mis. 200"
                className="pr-14"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{unit}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Di bawah angka ini bahan ditandai &quot;Menipis&quot; &amp; masuk daftar belanja.
            </p>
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
  initialReason = "restock",
  onClose,
  onSaved,
}: {
  item: InventoryItem;
  initialReason?: "restock" | "waste" | "manual";
  onClose: () => void;
  onSaved: (item: InventoryItem) => void;
}) {
  const [reason, setReason] = useState<"restock" | "waste" | "manual">(initialReason);
  const [qty, setQty] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  // Catat sbg pembelian (default nyala) - masuk Pengeluaran "Pembelian stok",
  // tak mengurangi laba (biaya sudah lewat HPP saat terjual).
  const [recordPurchase, setRecordPurchase] = useState(true);
  const [vendor, setVendor] = useState("");
  const [payMethod, setPayMethod] = useState("Cash");
  // Satuan beli (kg/liter/kemasan…) → dikonversi ke satuan dasar item.
  const familyBase = ["g", "ml"].includes(item.unit) ? item.unit : "pcs";
  // Default = satuan beli terakhir (diingat per item) - cegah "2" tercatat 2 g.
  const [buy, setBuy] = useState<BuyUnit>(() => savedBuyUnit(item));
  const qtyN = parseNum(qty) ?? 0;
  const costN = parseNum(unitCost) ?? 0;
  const qtyBase = qtyN * buy.factor;
  const purchaseTotal = Math.round(qtyN * costN);
  const showPurchase = reason === "restock" && costN > 0 && qtyN > 0;

  const hasQty = qty.trim() !== "" && parseNum(qty) != null;
  // manual = set nilai absolut → hitung delta dari selisih (paritas _delta mobile)
  const delta = reason === "manual" ? qtyBase - item.stock_qty : reason === "waste" ? -qtyBase : qtyBase;
  const after = item.stock_qty + (hasQty ? delta : 0);
  const MODE_LABEL = { restock: "Terima", waste: "Rusak/Buang", manual: "Koreksi" } as const;
  const qLabel = `${fmtNum(qtyN)} ${buy.label}`;
  const cta = !hasQty
    ? "Simpan"
    : reason === "waste"
      ? `Catat ${qLabel} keluar`
      : reason === "manual"
        ? `Setel stok jadi ${qLabel}`
        : `Tambah ${qLabel}`;
  const step = (by: number) => setQty(fmtNum(Math.max(0, (parseNum(qty) ?? 0) + by)));

  async function submit() {
    const n = qtyBase;
    // Koreksi boleh 0 (stok fisik habis); lainnya wajib > 0.
    if (!hasQty || !Number.isFinite(n) || n < 0 || (reason !== "manual" && n <= 0)) {
      toast.error("Isi jumlah dulu");
      return;
    }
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
          <DialogTitle>{item.name}</DialogTitle>
          <DialogDescription>
            Stok saat ini: <b>{stockQtyLabel(item)}</b>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3.5">
          {/* Segmented minimalis (paritas _modeCards mobile). */}
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-[3px] dark:bg-white/5">
            {(["restock", "waste", "manual"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setReason(k)}
                className={cn(
                  "rounded-md py-1.5 text-xs font-semibold transition",
                  reason === k ? "bg-white text-slate-900 shadow-sm dark:bg-white/15 dark:text-white" : "text-slate-500",
                )}
              >
                {MODE_LABEL[k]}
              </button>
            ))}
          </div>
          {["g", "ml", "pcs"].includes(item.unit) && (
            <div className="flex items-center gap-3">
              <Label className="shrink-0 text-xs">Diisi per</Label>
              <div className="min-w-0 flex-1">
                <BuyUnitPicker base={familyBase} value={buy} onChange={setBuy} />
              </div>
            </div>
          )}
          {/* Jumlah besar + stepper */}
          <div className="rounded-xl border border-slate-200 bg-white px-2 pb-2 pt-2.5 text-center dark:border-white/10 dark:bg-white/[0.03]">
            <div className="text-xs text-slate-500">
              {reason === "manual" ? "Hitungan fisik" : reason === "waste" ? "Jumlah keluar" : "Jumlah masuk"}
            </div>
            <div className="mt-1 flex items-center gap-2">
              <button type="button" onClick={() => step(-1)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10">
                <Minus className="h-4 w-4" />
              </button>
              <div className="flex min-w-0 flex-1 items-baseline justify-center gap-1.5">
                <input
                  autoFocus
                  inputMode="decimal"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  placeholder="0"
                  className="w-full min-w-0 bg-transparent text-center text-[28px] font-bold tabular-nums outline-none placeholder:text-slate-200"
                />
                <span className="shrink-0 text-sm font-semibold text-slate-400">{buy.label}</span>
              </div>
              <button type="button" onClick={() => step(1)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10">
                <Plus className="h-4 w-4" />
              </button>
            </div>
            {buy.factor !== 1 && qtyBase > 0 && (
              <p className="text-[11px] font-medium text-primary">
                = {fmtNum(qtyBase)} {item.unit}
              </p>
            )}
          </div>
          {/* Pratinjau halus */}
          <p className={cn("-mt-1.5 px-0.5 text-xs", after < 0 ? "text-rose-600" : "text-slate-500")}>
            Stok {fmtNum(item.stock_qty)} → {fmtNum(Math.max(0, after))} {item.unit}
          </p>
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
                    laba dua kali, biayanya sudah dihitung sebagai HPP saat barang terjual.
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
          <div className="space-y-1.5">
            <Label>Catatan (opsional)</Label>
            {reason === "waste" && (
              <div className="flex flex-wrap gap-1.5">
                {["Kedaluwarsa", "Tumpah/jatuh", "Rusak", "Dipakai sendiri"].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setNote(note === r ? "" : r)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-bold transition",
                      note === r
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-200 bg-white text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200",
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder={reason === "waste" ? "atau tulis alasan lain" : "mis. nota #123"}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={submit} disabled={saving}>
            {saving ? "Menyimpan..." : cta}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Pengaturan lacak (satuan, ambang, berhenti lacak) ----------------

const TRACK_UNITS = ["pcs", "porsi", "cup", "botol", "gelas", "pack", "kaleng", "slice"];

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
  const [cost, setCost] = useState(item.cost_price > 0 ? String(Math.round(item.cost_price)) : "");
  const [saving, setSaving] = useState<"save" | "stop" | null>(null);
  const customUnit = !TRACK_UNITS.includes(unit);

  async function save(track: boolean) {
    const n = threshold.trim() === "" ? null : Number(threshold.replace(",", "."));
    if (n != null && (Number.isNaN(n) || n < 0)) {
      toast.error("“Ingatkan bila tinggal” harus angka ≥ 0");
      return;
    }
    const costDigits = cost.replace(/[^0-9]/g, "");
    const costN = costDigits === "" ? null : Number(costDigits);
    // Kirim hanya bila diubah - harga beli rata-rata (pecahan) tak tertimpa pembulatan.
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

  const [customMode, setCustomMode] = useState(customUnit);
  const custom = customMode || customUnit;

  // Urutan & isi = _TrackSettingsSheet mobile: harga beli → ambang → satuan.
  // Ubah jadi resep / berhenti lacak ada di halaman detail item.
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pengaturan lacak</DialogTitle>
          <DialogDescription>
            {item.name} · stok {stockQtyLabel(item)}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Harga beli</Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">Rp</span>
              <Input
                inputMode="numeric"
                value={cost ? Number(cost.replace(/[^0-9]/g, "") || 0).toLocaleString("id-ID") : ""}
                onChange={(e) => setCost(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="mis. 2.900"
                className="pl-10 pr-16"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">/{unit || "pcs"}</span>
            </div>
            <p className="text-xs text-muted-foreground">Untuk modal & untung penjualan berikutnya.</p>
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
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{unit || "pcs"}</span>
            </div>
            <p className="text-xs text-muted-foreground">Jadi &quot;Menipis&quot; saat stok ≤ angka ini.</p>
          </div>
          <div className="space-y-1.5">
            <Label>Satuan</Label>
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {[...TRACK_UNITS, "Lainnya"].map((u) => {
                const on = u === "Lainnya" ? custom : !custom && unit === u;
                return (
                  <button
                    key={u}
                    type="button"
                    onClick={() => {
                      if (u === "Lainnya") {
                        setCustomMode(true);
                        if (!customUnit) setUnit("");
                      } else {
                        setCustomMode(false);
                        setUnit(u);
                      }
                    }}
                    className={cn(
                      "shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition",
                      on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                    )}
                  >
                    {u}
                  </button>
                );
              })}
            </div>
            {custom ? (
              <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="mis. bungkus" className="h-9" />
            ) : null}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving !== null}>
            Batal
          </Button>
          <Button onClick={() => save(true)} disabled={saving !== null}>
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Movements (kartu stok) ----------------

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
                    stok/bahan otomatis. Data stok, resep, dan bahan baku tetap tersimpan, aktif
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
  // Satuan hitung per baris (default: satuan beli tersimpan) - orang menimbang
  // "1,2 kg", bukan 1200 g. Disimpan ke item agar sesi berikutnya ingat.
  const [units, setUnits] = useState<Record<string, PurchaseUnit>>({});
  const [confirm, setConfirm] = useState<null | "close" | "cancel">(null);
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

  // Selisih per baris dari draft/tersimpan (fisik − sistem) - utk ringkasan tutup.
  const diffOf = (l: OpnameView["lines"][number]) => {
    const u = units[l.item_id] ?? savedBuyUnit(l);
    const raw = drafts[l.item_id] ?? (l.counted_qty != null ? String(l.counted_qty / u.factor) : "");
    const n = parseNum(raw);
    return raw.trim() === "" || n == null || Number.isNaN(n) ? null : n * u.factor - l.system_qty;
  };
  const changes = view.lines
    .map((l) => ({ name: l.item_name, unit: l.unit, d: diffOf(l) }))
    .filter((c) => c.d != null && c.d !== 0) as { name: string; unit: string; d: number }[];

  // Paritas _confirmClose mobile: wajib ≥ 1 hitungan, lalu ringkasan selisih.
  function askClose() {
    if (!view.lines.some((l) => diffOf(l) != null)) {
      toast.warning("Isi minimal satu hitungan fisik dulu");
      return;
    }
    setConfirm("close");
  }

  async function finish() {
    setConfirm(null);
    setBusy(true);
    try {
      const v = await closeOpname();
      const adjusted = (v?.lines ?? []).filter((l) => (l.variance ?? 0) !== 0).length;
      toast.success("Opname selesai", { description: adjusted === 0 ? "Tidak ada selisih" : `${adjusted} item disesuaikan` });
      onClosed();
    } catch {
      toast.error("Gagal menutup sesi");
    } finally {
      setBusy(false);
    }
  }

  async function abort() {
    setConfirm(null);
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
            <h3 className="font-semibold">Mulai sesi opname</h3>
            <p className="mx-auto max-w-sm text-sm text-muted-foreground">
              Sistem akan mencatat stok saat ini sebagai pembanding. Kamu tetap bisa berjualan selama
              opname: selisih dihitung saat ditutup.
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
            <Button variant="outline" size="sm" onClick={() => setConfirm("cancel")} disabled={busy}>
              Batalkan
            </Button>
            <Button size="sm" onClick={askClose} disabled={busy}>
              Tutup opname & sesuaikan
            </Button>
          </div>
        </CardContent>
      </Card>
      <p className="px-1 text-xs text-muted-foreground">
        Hitung fisik tiap item, lalu Tutup. Selisih terhadap sistem akan disesuaikan otomatis.
      </p>

      <Dialog open={confirm != null} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{confirm === "cancel" ? "Batalkan opname?" : "Tutup opname?"}</DialogTitle>
            <DialogDescription>
              {confirm === "cancel"
                ? "Hitungan yang sudah kamu masukkan akan dibuang. Stok tidak berubah."
                : changes.length === 0
                  ? "Semua cocok, tidak ada selisih. Stok tetap."
                  : `${changes.length} item disesuaikan ke hasil hitung fisik:`}
            </DialogDescription>
          </DialogHeader>
          {confirm === "close" && changes.length > 0 ? (
            <div className="max-h-[45vh] space-y-1.5 overflow-y-auto">
              {changes.map((c) => (
                <div key={c.name} className="flex items-center gap-3 text-sm">
                  <span className="min-w-0 flex-1">{c.name}</span>
                  <span className={cn("font-bold tabular-nums", c.d > 0 ? "text-blue-600" : "text-rose-600")}>
                    {c.d > 0 ? "+" : "−"}
                    {fmtNum(Math.abs(c.d))} {c.unit}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              {confirm === "cancel" ? "Kembali" : "Batal"}
            </Button>
            {confirm === "cancel" ? (
              <Button variant="destructive" onClick={abort}>
                Ya, batalkan
              </Button>
            ) : (
              <Button onClick={finish}>Ya, sesuaikan</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
                  <div className="text-sm font-medium">{l.item_name}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                    Sistem: {fmtNum(l.system_qty)} {l.unit}
                    {/* Badge selisih (paritas mobile): Cocok / +N / −N. */}
                    {variance != null ? (
                      <span
                        className={cn(
                          "rounded px-1.5 py-px text-[11px] font-bold",
                          variance === 0
                            ? "bg-emerald-500/10 text-emerald-600"
                            : variance > 0
                              ? "bg-blue-500/10 text-blue-600"
                              : "bg-rose-500/10 text-rose-600",
                        )}
                      >
                        {variance === 0
                          ? "Cocok"
                          : `${variance > 0 ? "+" : "−"}${fmtNum(Math.abs(variance))} ${l.unit}`}
                      </span>
                    ) : null}
                  </div>
                </div>
                {/* Samakan dgn sistem (fisik = sistem) - paritas mobile. */}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0 text-muted-foreground"
                  title="Samakan dgn sistem"
                  onClick={() => {
                    const v = fmtNum(l.system_qty / u.factor);
                    setDrafts((dd) => ({ ...dd, [l.item_id]: v }));
                    void saveLine(l.item_id, v, u);
                  }}
                >
                  <CheckCircle2 className="h-4 w-4" />
                </Button>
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

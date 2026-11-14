"use client";
/* eslint-disable @next/next/no-img-element */
// Detail resource — mirror resource_detail_screen.dart mobile: satu kolom,
// kartu header (thumbnail + nama + kategori + status + toggle Aktif), lalu
// seksi GALERI / OPSI HARGA / ADDON (baris) + mode edit Tampilan. Panel
// "Pengaturan lanjutan" mirror mobile: Fasilitas/Tentang, granularitas slot &
// override DP (simpan langsung), edit info dasar, hapus. Smart Point dihapus
// dari surface ini (kelola device di menu Smart Point tersendiri).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  ArrowLeft,
  Check,
  GripVertical,
  ArrowUpDown,
  Plus,
  Trash2,
  Edit3,
  Star,
  Clock,
  Gamepad2,
  Trophy,
  Camera,
  Briefcase,
  Loader2,
  Settings2,
  CheckCircle2,
  ChevronRight,
  Image as ImageIcon,
  Store,
  X,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  ManageItemDialog,
  type ResourceItemConfig,
} from "@/components/resources/manage-item-dialog";
import { SingleImageUpload } from "@/components/upload/single-image-upload";
import { BulkImageUpload } from "@/components/upload/bulk-image-upload";
import ResourceDetailLoading from "./loading";
import { CategoryChipPicker } from "@/components/resources/category-chip-picker";

const STATUS_ACTIVE = "available";
const STATUS_INACTIVE = "maintenance";

type ResourceDetail = {
  id: string;
  name: string;
  category?: string;
  status?: string;
  description?: string;
  about?: string;
  image_url?: string;
  gallery?: string[];
  items?: ResourceItemConfig[];
  slot_interval_minutes?: number;
  dp_enabled?: boolean;
  dp_percentage?: number;
};

export default function ResourceDetailPage() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.tenant as string;
  const resourceId = params.id as string;

  const [resource, setResource] = useState<ResourceDetail | null>(null);
  const [businessCategory, setBusinessCategory] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [isEditMode, setIsEditMode] = useState(false);
  const [isUpdatingResource, setIsUpdatingResource] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ResourceItemConfig | null>(null);
  const [addItemType, setAddItemType] = useState<"main" | "addon">("main");
  const [togglingActive, setTogglingActive] = useState(false);
  const [description, setDescription] = useState("");
  const [about, setAbout] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [gallery, setGallery] = useState<string[]>([]);
  const [category, setCategory] = useState("");
  const [knownCategories, setKnownCategories] = useState<string[]>([]);
  // Kategori yang sudah dipakai resource lain → chip pilihan (seperti kategori menu).
  useEffect(() => {
    api
      .get("/admin/resources/list")
      .then((res) => {
        const items: { category?: string }[] = Array.isArray(res.data?.items) ? res.data.items : [];
        const set = new Set(items.map((r) => (r.category || "").trim().toUpperCase()).filter(Boolean));
        setKnownCategories([...set].sort());
      })
      .catch(() => {});
  }, []);
  // Granularitas jam-mulai booking (menit antar-slot), terpisah dari durasi paket.
  // 0 = Auto (ikut durasi paket / back-to-back).
  const [slotInterval, setSlotInterval] = useState<number>(0);
  // Override DP per-resource (menimpa kebijakan global). dpEnabled + dpPercentage.
  const [dpEnabled, setDpEnabled] = useState(false);
  const [dpPercentage, setDpPercentage] = useState<number>(0);
  const [savingAdvanced, setSavingAdvanced] = useState(false);

  const fetchData = useCallback(
    async (useCache = true) => {
      try {
        if (useCache) {
          const cachedAll = localStorage.getItem(
            `cache_resources_all:${tenantSlug}`,
          );
          if (cachedAll) {
            const parsed = JSON.parse(cachedAll);
            const found = parsed.resources?.find(
              (item: ResourceDetail) => item.id === resourceId,
            );
            if (found) {
              setResource(found);
              setBusinessCategory(parsed.business_category || "");
              setDescription(found.description || "");
              setAbout(found.about || "");
              setImageUrl(found.image_url || "");
              setGallery(found.gallery || []);
              setCategory(found.category || "");
              setLoading(false);
            }
          }
        }

        const res = await api.get(`/resources-all/${resourceId}`);
        const data = res.data;
        setResource(data);
        setDescription(data.description || "");
        setAbout(data.about || "");
        setImageUrl(data.image_url || "");
        setGallery(data.gallery || []);
        setCategory(data.category || "");
        setSlotInterval(
          Number(data.slot_interval_minutes) >= 0 ? Number(data.slot_interval_minutes) : 0,
        );
        setDpEnabled(data.dp_enabled === true);
        setDpPercentage(Number(data.dp_percentage) || 0);
      } catch (err: unknown) {
        if (
          typeof err === "object" &&
          err !== null &&
          "response" in err &&
          (err as { response?: { status?: number } }).response?.status === 404
        ) {
          toast.error("Resource tidak ditemukan");
          router.push("/admin/resources");
        }
      } finally {
        setLoading(false);
      }
    },
    [resourceId, router, tenantSlug],
  );

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // ?new=1 → resource baru dibuat; buka dialog "Tambah Paket" sekali setelah
  // data siap, lalu bersihkan query agar tak terbuka lagi saat refresh. Query
  // dibaca dari window (bukan useSearchParams) agar tak butuh Suspense boundary.
  const [promptHandled, setPromptHandled] = useState(false);
  useEffect(() => {
    if (promptHandled || !resource) return;
    if (typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("new") !== "1") return;
    setPromptHandled(true);
    setEditingItem(null);
    setAddItemType("main");
    setDialogOpen(true);
    router.replace(`/admin/resources/${resourceId}`);
  }, [resource, promptHandled, router, resourceId]);

  const { mainItems, addonItems } = useMemo(() => {
    const allItems = resource?.items || [];
    return {
      mainItems: allItems
        .filter((item) =>
          ["main_option", "main", "console_option"].includes(
            item.item_type || "",
          ),
        ),
      addonItems: allItems.filter((item) =>
        ["add_on", "addon"].includes(item.item_type || ""),
      ),
    };
  }, [resource]);

  // Mode atur urutan paket — urutan ini dipakai di halaman publik & form booking.
  // Pola sama dgn halaman Resource: drag pakai pointer events (mouse + sentuh),
  // baris lain bergeser halus (FLIP), urutan disimpan otomatis saat dilepas.
  const [orderDraft, setOrderDraft] = useState<typeof mainItems | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const [dragId, setDragId] = useState<string | null>(null);
  const [pointerY, setPointerY] = useState(0);
  const grabOffset = useRef(0);
  const dragStart = useRef<typeof mainItems | null>(null);
  const lastTops = useRef(new Map<string, number>());

  const layoutTop = (el: HTMLDivElement) =>
    (listRef.current?.getBoundingClientRect().top ?? 0) + el.offsetTop;

  const onDragStart = (e: React.PointerEvent<HTMLElement>, id: string) => {
    if (savingOrder || !orderDraft) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const el = rowRefs.current.get(id);
    grabOffset.current = el ? e.clientY - layoutTop(el) : 0;
    dragStart.current = orderDraft;
    setPointerY(e.clientY);
    setDragId(id);
  };

  const onDragMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragId) return;
    const y = e.clientY;
    setPointerY(y);
    setOrderDraft((list) => {
      if (!list) return list;
      const others = list.filter((r) => r.id !== dragId);
      let idx = 0;
      for (const r of others) {
        const el = rowRefs.current.get(r.id);
        if (!el) continue;
        if (layoutTop(el) + el.offsetHeight / 2 < y) idx += 1;
      }
      const cur = list.findIndex((r) => r.id === dragId);
      if (cur === idx) return list;
      const next = [...others];
      next.splice(idx, 0, list[cur]);
      return next;
    });
  };

  useLayoutEffect(() => {
    if (!orderDraft) return;
    const tops = new Map<string, number>();
    rowRefs.current.forEach((el, id) => {
      const top = el.offsetTop;
      tops.set(id, top);
      if (id === dragId) {
        const dy = pointerY - grabOffset.current - layoutTop(el);
        el.style.transition = "none";
        el.style.transform = `translateY(${dy}px)`;
        return;
      }
      const prev = lastTops.current.get(id);
      if (prev !== undefined && prev !== top) {
        el.style.transition = "none";
        el.style.transform = `translateY(${prev - top}px)`;
        void el.offsetHeight; // paksa reflow sebelum animasi
        el.style.transition = "transform 180ms ease";
        el.style.transform = "";
      } else if (!dragId) {
        el.style.transition = "transform 180ms ease";
        el.style.transform = "";
      }
    });
    lastTops.current = tops;
  });

  const onDragEnd = async () => {
    if (!dragId || !orderDraft) return;
    setDragId(null);
    const prev = dragStart.current;
    dragStart.current = null;
    const ids = orderDraft.map((r) => r.id);
    if (!prev || prev.map((r) => r.id).join() === ids.join()) return;
    setSavingOrder(true);
    try {
      await api.put(`/resources-all/${resourceId}/items/reorder`, { ids });
    } catch {
      setOrderDraft(prev);
      toast.error("Gagal menyimpan urutan paket");
    } finally {
      setSavingOrder(false);
    }
  };

  const toggleReorder = () => {
    if (orderDraft) {
      setOrderDraft(null);
      void fetchData(false);
    } else {
      lastTops.current = new Map();
      setOrderDraft(mainItems);
    }
  };

  const handleUpdateMarketing = async () => {
    setIsUpdatingResource(true);
    try {
      await api.put(`/resources-all/${resourceId}`, {
        ...resource,
        description,
        about,
        image_url: imageUrl,
        gallery,
        category: category.trim().toUpperCase(),
        slot_interval_minutes: slotInterval,
      });
      toast.success("Tampilan resource berhasil diperbarui");
      setIsEditMode(false);
      void fetchData(false);
    } catch {
      toast.error("Gagal memperbarui tampilan resource");
    } finally {
      setIsUpdatingResource(false);
    }
  };

  // Simpan setelan lanjutan (slot & override DP) langsung saat diubah — PUT
  // objek penuh dgn field ditimpa, mirror mobile saveBasics. onDone utk toast.
  const saveAdvanced = async (
    patch: Partial<ResourceDetail>,
    successMsg: string,
  ) => {
    if (!resource) return;
    setSavingAdvanced(true);
    try {
      await api.put(`/resources-all/${resourceId}`, {
        ...resource,
        slot_interval_minutes: slotInterval,
        dp_enabled: dpEnabled,
        dp_percentage: dpPercentage,
        ...patch,
      });
      setResource((r) => (r ? { ...r, ...patch } : r));
      toast.success(successMsg);
    } catch {
      toast.error("Gagal menyimpan pengaturan");
    } finally {
      setSavingAdvanced(false);
    }
  };

  // Toggle Aktif/Nonaktif — PUT objek penuh dgn status dibalik (mirror mobile).
  const active = (resource?.status || "").toLowerCase() === STATUS_ACTIVE;
  const handleToggleActive = async () => {
    if (!resource || togglingActive) return;
    const next = active ? STATUS_INACTIVE : STATUS_ACTIVE;
    setResource({ ...resource, status: next });
    setTogglingActive(true);
    try {
      await api.put(`/resources-all/${resourceId}`, { ...resource, status: next });
    } catch {
      setResource((r) => (r ? { ...r, status: active ? STATUS_ACTIVE : STATUS_INACTIVE } : r));
      toast.error("Gagal mengubah status");
    } finally {
      setTogglingActive(false);
    }
  };

  const handleSetDefault = async (item: ResourceItemConfig) => {
    try {
      await api.put(`/resources-all/items/${item.id}`, {
        ...item,
        is_default: true,
      });
      toast.success("Paket utama berhasil diperbarui");
      void fetchData(false);
    } catch {
      toast.error("Gagal memperbarui paket utama");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Hapus item ini secara permanen?")) return;
    try {
      await api.delete(`/resources-all/items/${id}`);
      toast.success("Item berhasil dihapus");
      void fetchData(false);
    } catch {
      toast.error("Gagal menghapus item");
    }
  };

  // Hapus seluruh resource (mirror "Hapus resource" di Pengaturan lanjutan
  // mobile) — tidak bisa dibatalkan.
  const handleDeleteResource = async () => {
    if (
      !confirm(
        `Hapus resource "${resource?.name || ""}" secara permanen? Tindakan ini tidak bisa dibatalkan.`,
      )
    )
      return;
    try {
      await api.delete(`/resources-all/${resourceId}`);
      toast.success("Resource dihapus");
      router.push("/admin/resources");
    } catch {
      toast.error("Gagal menghapus resource");
    }
  };

  const openAdd = (type: "main" | "addon") => {
    setEditingItem(null);
    setAddItemType(type);
    setDialogOpen(true);
  };
  const openEdit = (item: ResourceItemConfig) => {
    setEditingItem(item);
    setDialogOpen(true);
  };

  const formatIDR = (val: number) => new Intl.NumberFormat("id-ID").format(val);

  const priceUnitLabel = (unit?: string) => {
    switch (unit) {
      case "hour":
        return "jam";
      case "session":
        return "sesi";
      case "day":
        return "hari";
      case "week":
        return "minggu";
      case "month":
        return "bulan";
      case "year":
        return "tahun";
      case "pcs":
        return "pcs";
      default:
        return unit || "unit";
    }
  };

  const durationLabel = (minutes?: number) => {
    const value = Number(minutes || 0);
    if (!value) return "";
    if (value % 525600 === 0) return `${value / 525600} tahun`;
    if (value % 43200 === 0) return `${value / 43200} bulan`;
    if (value % 10080 === 0) return `${value / 10080} minggu`;
    if (value % 1440 === 0) return `${value / 1440} hari`;
    if (value % 60 === 0) return `${value / 60} jam`;
    return `${value} menit`;
  };

  const categoryIcon = {
    gaming_hub: <Gamepad2 className="h-6 w-6" />,
    creative_space: <Camera className="h-6 w-6" />,
    sport_center: <Trophy className="h-6 w-6" />,
    social_space: <Briefcase className="h-6 w-6" />,
  }[businessCategory] || <Store className="h-6 w-6" />;

  if (loading && !resource) return <ResourceDetailLoading />;

  return (
    <div className="mx-auto max-w-[760px] animate-in space-y-4 px-3 pb-24 pt-3 font-plus-jakarta fade-in duration-500 md:px-4">
      {/* Top bar — back + judul + edit Tampilan. */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            onClick={() => router.push("/admin/resources")}
            className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-0 hover:bg-slate-100 dark:border-white/15 dark:bg-slate-900"
          >
            <ArrowLeft size={18} strokeWidth={2.5} />
          </Button>
          <h1 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-white">
            Detail resource
          </h1>
        </div>
        <Button
          variant="ghost"
          onClick={() => setIsEditMode((v) => !v)}
          className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium dark:border-white/15 dark:bg-slate-900"
        >
          {isEditMode ? (
            <>
              <X size={14} className="mr-1 text-rose-500" /> Tutup
            </>
          ) : (
            <>
              <Settings2 size={14} className="mr-1 text-[var(--bookinaja-600)]" /> Tampilan
            </>
          )}
        </Button>
      </div>

      {/* Header card — thumbnail + nama + kategori + status + toggle. */}
      <Card className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/15 dark:bg-[#0f0f17]">
        <div className="flex items-center gap-4">
          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-100 dark:border-white/10">
            {imageUrl ? (
              <img src={imageUrl} alt={resource?.name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[var(--bookinaja-100)] to-[var(--bookinaja-50)] text-[var(--bookinaja-500)] dark:from-[rgba(74,141,255,0.22)] dark:to-[rgba(74,141,255,0.06)] dark:text-[var(--bookinaja-200)]">
                {categoryIcon}
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-bold text-slate-950 dark:text-white">
              {resource?.name || "Tanpa nama"}
            </h2>
            <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
              {resource?.category || "Tanpa kategori"}
            </div>
            <div className="mt-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
                  active
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                    : "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-300",
                )}
              >
                <span className={cn("h-1.5 w-1.5 rounded-full", active ? "bg-emerald-500" : "bg-slate-400")} />
                {active ? "Aktif" : "Nonaktif"}
              </span>
            </div>
          </div>
          <Switch
            checked={active}
            disabled={togglingActive}
            onCheckedChange={() => void handleToggleActive()}
            className="data-checked:!bg-emerald-500"
          />
        </div>
      </Card>

      {/* Mode edit Tampilan — banner, kategori, slot, fasilitas, galeri. */}
      {isEditMode ? (
        <Card className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/15 dark:bg-[#0f0f17] md:p-5">
          <SingleImageUpload
            label="Banner utama"
            value={imageUrl}
            onChange={setImageUrl}
            endpoint="/resources-all/upload-cover"
          />
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Kategori</div>
            <CategoryChipPicker value={category} onChange={setCategory} options={knownCategories} />
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Jadi chip filter di katalog landing. Pilih kategori yang sudah ada agar unit sejenis tergabung.
            </p>
          </div>
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Fasilitas</div>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="min-h-[80px] rounded-lg border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed dark:border-white/10 dark:bg-slate-800/50"
              placeholder="Contoh: Netflix, PS5 Pro & PS4, Dolby Speaker, TV 4K 30 inch"
            />
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Pisahkan tiap fasilitas dengan koma. Tampil sebagai daftar & tagline di halaman unit.
            </p>
          </div>
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Tentang unit ini
              <span className="ml-1 font-normal text-slate-400">(opsional)</span>
            </div>
            <Textarea
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              className="min-h-[100px] rounded-lg border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed dark:border-white/10 dark:bg-slate-800/50"
              placeholder="Ceritakan suasana, keunggulan, atau hal yang bikin unit ini spesial..."
            />
          </div>
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Galeri</div>
            <BulkImageUpload
              values={gallery}
              onChange={setGallery}
              endpoint="/resources-all/upload-gallery"
            />
          </div>
          <Button
            onClick={handleUpdateMarketing}
            disabled={isUpdatingResource}
            className="h-11 w-full rounded-xl bg-[var(--bookinaja-600)] text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
          >
            {isUpdatingResource ? <Loader2 size={16} className="animate-spin" /> : "Simpan Tampilan"}
          </Button>
        </Card>
      ) : (
        <>
          {/* GALERI */}
          <Section
            title="GALERI"
            count={gallery.length}
            desc="Foto tambahan yang tampil di halaman resource untuk customer."
            onAdd={() => setIsEditMode(true)}
          >
            {gallery.length > 0 ? (
              <div className="grid grid-cols-4 gap-2 p-3 sm:grid-cols-6">
                {gallery.map((img, i) => (
                  <div key={i} className="aspect-square overflow-hidden rounded-lg border border-slate-100 dark:border-white/10">
                    <img src={img} alt="galeri" className="h-full w-full object-cover" />
                  </div>
                ))}
              </div>
            ) : (
              <EmptyRow
                icon={<ImageIcon className="h-5 w-5" />}
                text="Belum ada foto galeri. Ketuk untuk menambah."
                onClick={() => setIsEditMode(true)}
              />
            )}
          </Section>

          {/* OPSI HARGA */}
          <Section
            title="OPSI HARGA"
            count={mainItems.length}
            desc="Paket/tarif yang bisa dibooking customer."
            onAdd={() => openAdd("main")}
            extra={
              mainItems.length > 1 ? (
                <button
                  type="button"
                  onClick={toggleReorder}
                  disabled={savingOrder}
                  className={cn(
                    "inline-flex items-center gap-1 text-xs font-semibold",
                    orderDraft
                      ? "text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-200)]"
                      : "text-slate-500 hover:text-slate-700 dark:text-slate-400",
                  )}
                >
                  {orderDraft ? <Check size={13} /> : <ArrowUpDown size={13} />}
                  {orderDraft ? "Selesai" : "Atur urutan"}
                </button>
              ) : null
            }
          >
            {orderDraft ? (
              <div className="p-3">
                <p className="mb-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-white/5 dark:text-slate-300">
                  Seret ikon ⋮⋮ untuk mengubah urutan. Urutan ini juga dipakai di halaman booking publik.
                  {savingOrder ? " Menyimpan…" : ""}
                </p>
                <div ref={listRef} className="relative space-y-2">
                  {orderDraft.map((item, idx) => {
                    const dragging = dragId === item.id;
                    return (
                      <div
                        key={item.id}
                        ref={(el) => {
                          if (el) rowRefs.current.set(item.id, el);
                          else rowRefs.current.delete(item.id);
                        }}
                        className={cn(
                          "flex select-none items-center gap-3 rounded-xl border bg-white p-3 transition-shadow dark:bg-slate-950",
                          dragging
                            ? "relative z-10 border-[var(--bookinaja-300)] shadow-lg"
                            : "border-slate-200 dark:border-slate-800",
                        )}
                      >
                        <span className="w-6 shrink-0 text-center text-xs font-semibold text-slate-400">{idx + 1}</span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">{item.name}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">Rp {formatIDR(item.price)}</div>
                        </div>
                        <button
                          type="button"
                          aria-label="Seret untuk mengubah urutan"
                          className={cn(
                            "flex h-10 w-10 shrink-0 touch-none items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5",
                            dragging ? "cursor-grabbing" : "cursor-grab",
                          )}
                          onPointerDown={(e) => onDragStart(e, item.id)}
                          onPointerMove={onDragMove}
                          onPointerUp={() => void onDragEnd()}
                          onPointerCancel={() => void onDragEnd()}
                        >
                          <GripVertical className="h-5 w-5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : mainItems.length > 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-white/5">
                {mainItems.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => openEdit(item)}
                    className="flex cursor-pointer items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {item.name}
                        </span>
                        {item.is_default ? (
                          <Badge className="rounded-full border-0 bg-[var(--bookinaja-50)] px-2 py-0.5 text-[10px] font-semibold text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.15)] dark:text-[var(--bookinaja-200)]">
                            Default
                          </Badge>
                        ) : null}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Per {priceUnitLabel(item.price_unit)}
                        {(item.unit_duration || 0) > 0 ? ` · ${durationLabel(item.unit_duration)}` : ""}
                      </div>
                    </div>
                    <div className="text-sm font-semibold text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-200)]">
                      Rp {formatIDR(item.price)}
                    </div>
                    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                      {!item.is_default ? (
                        <button
                          type="button"
                          onClick={() => handleSetDefault(item)}
                          title="Jadikan default"
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[var(--bookinaja-600)] dark:hover:bg-white/5"
                        >
                          <Star size={14} />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => handleDelete(item.id)}
                        title="Hapus"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <ChevronRight size={16} className="shrink-0 text-slate-300 dark:text-slate-600" />
                  </div>
                ))}
              </div>
            ) : (
              <EmptyRow
                icon={<Plus className="h-5 w-5" />}
                text="Belum ada opsi harga. Tambahkan minimal 1 agar bisa dibooking."
                onClick={() => openAdd("main")}
              />
            )}
          </Section>

          {/* ADDON */}
          <Section
            title="ADDON"
            count={addonItems.length}
            desc="Tambahan opsional saat booking."
            onAdd={() => openAdd("addon")}
          >
            {addonItems.length > 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-white/5">
                {addonItems.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => openEdit(item)}
                    className="flex cursor-pointer items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                      {item.name}
                    </span>
                    <span className="text-sm font-semibold text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-200)]">
                      Rp {formatIDR(item.price)}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(item.id);
                      }}
                      title="Hapus"
                      className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
                    >
                      <Trash2 size={14} />
                    </button>
                    <ChevronRight size={16} className="shrink-0 text-slate-300 dark:text-slate-600" />
                  </div>
                ))}
              </div>
            ) : (
              <EmptyRow
                icon={<Plus className="h-5 w-5" />}
                text="Belum ada addon. Ketuk untuk menambah (opsional)."
                onClick={() => openAdd("addon")}
              />
            )}
          </Section>

          {/* PENGATURAN LANJUTAN — info dasar & hapus (mirror mobile). */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 px-1">
              <Settings2 size={14} className="text-slate-400 dark:text-slate-500" />
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">
                Pengaturan lanjutan
              </span>
            </div>
            <Card className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/15 dark:bg-[#0f0f17]">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Fasilitas</div>
                <div className="text-sm text-slate-500 dark:text-slate-400">
                  {description || "—"}
                </div>
              </div>
              {about ? (
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Tentang</div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">{about}</div>
                </div>
              ) : null}

              {/* Granularitas slot mulai — simpan langsung saat dipilih. */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Granularitas slot mulai</div>
                <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  <b>Auto</b> = fleksibel: customer bisa mulai tiap 15 menit kapan pun slot kosong, lepas dari durasi. Set manual (30/60) kalau mau slot lebih sedikit.
                </p>
                <div className="flex gap-2">
                  {[0, 15, 30, 60].map((v) => (
                    <button
                      key={v}
                      type="button"
                      disabled={savingAdvanced}
                      onClick={() => {
                        if (v === slotInterval) return;
                        setSlotInterval(v);
                        void saveAdvanced(
                          { slot_interval_minutes: v },
                          v === 0 ? "Granularitas slot: Auto" : `Granularitas slot: ${v} menit`,
                        );
                      }}
                      className={cn(
                        "h-11 flex-1 rounded-xl border px-4 text-sm font-semibold transition disabled:opacity-60",
                        slotInterval === v
                          ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900"
                          : "border-slate-200 bg-slate-50 text-slate-600 dark:border-white/10 dark:bg-slate-900/50 dark:text-slate-300",
                      )}
                    >
                      {v === 0 ? "Auto" : `${v} mnt`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="h-px bg-slate-100 dark:bg-white/5" />

              {/* Override DP — pakai % custom untuk resource ini (menimpa global). */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Override DP</div>
                    <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Gunakan % custom untuk resource ini
                    </div>
                  </div>
                  <Switch
                    checked={dpEnabled}
                    disabled={savingAdvanced}
                    onCheckedChange={(v) => {
                      setDpEnabled(v);
                      void saveAdvanced(
                        { dp_enabled: v },
                        v ? "Override DP aktif" : "Override DP nonaktif",
                      );
                    }}
                  />
                </div>
                {dpEnabled ? (
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      inputMode="numeric"
                      value={dpPercentage === 0 ? "" : String(dpPercentage)}
                      onChange={(e) => {
                        const pct = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                        setDpPercentage(pct);
                      }}
                      onBlur={() =>
                        void saveAdvanced(
                          { dp_percentage: dpPercentage },
                          `DP resource: ${dpPercentage}%`,
                        )
                      }
                      placeholder="0-100"
                      className="h-11 flex-1 rounded-xl border-slate-200 bg-slate-50 px-4 text-sm font-semibold dark:border-white/10 dark:bg-slate-900/50"
                    />
                    <span className="text-base font-bold text-slate-700 dark:text-slate-200">%</span>
                  </div>
                ) : null}
              </div>

              <Button
                variant="outline"
                onClick={() => setIsEditMode(true)}
                className="h-11 w-full rounded-xl border-slate-200 text-slate-700 dark:border-white/15 dark:text-slate-200"
              >
                <Edit3 size={16} className="mr-2" /> Edit info dasar
              </Button>
              <Button
                variant="outline"
                onClick={() => void handleDeleteResource()}
                className="h-11 w-full rounded-xl border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-500/30 dark:text-rose-300 dark:hover:bg-rose-500/10"
              >
                <Trash2 size={16} className="mr-2" /> Hapus resource
              </Button>
            </Card>
          </section>
        </>
      )}

      <ManageItemDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingItem={editingItem}
        defaultType={addItemType}
        resourceId={resourceId}
        resourceName={resource?.name || "Unit"}
        businessCategory={businessCategory}
        onSuccess={() => fetchData(false)}
      />
    </div>
  );
}

// Seksi dgn header (judul + jumlah + Tambah) + deskripsi + konten (kartu).
function Section({
  title,
  count,
  desc,
  onAdd,
  extra,
  children,
}: {
  title: string;
  count: number;
  desc: string;
  onAdd: () => void;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">
            {title}
          </span>
          <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">{count}</span>
        </div>
        <div className="flex items-center gap-3">
        {extra}
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--bookinaja-600)] hover:text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-200)]"
        >
          <Plus size={14} /> Tambah
        </button>
        </div>
      </div>
      <p className="px-1 text-xs text-slate-500 dark:text-slate-400">{desc}</p>
      <Card className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/15 dark:bg-[#0f0f17]">
        {children}
      </Card>
    </section>
  );
}

function EmptyRow({
  icon,
  text,
  onClick,
}: {
  icon: React.ReactNode;
  text: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-center gap-2 px-4 py-6 text-sm text-slate-400 transition hover:bg-slate-50 dark:text-slate-500 dark:hover:bg-white/[0.03]"
    >
      <span className="text-slate-300 dark:text-slate-600">{icon}</span>
      {text}
    </button>
  );
}

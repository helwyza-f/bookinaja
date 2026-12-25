"use client";
/* eslint-disable @next/next/no-img-element */
// Detail resource - mirror resource_detail_screen.dart mobile: satu kolom,
// kartu header (thumbnail + nama + kategori + status + toggle Aktif), lalu
// seksi GALERI / OPSI HARGA / ADDON (baris). Ketuk foto = ganti cover,
// ketuk nama/pensil = dialog "Edit info", Tambah galeri = langsung pilih foto. Panel
// "Pengaturan lanjutan" mirror mobile: Fasilitas/Tentang, granularitas slot &
// override DP (simpan langsung), edit info dasar, hapus. Smart Point dihapus
// dari surface ini (kelola device di menu Smart Point tersendiri).
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
  Pencil,
  Loader2,
  Settings2,
  ChevronRight,
  Image as ImageIcon,
  ImagePlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  ManageItemDialog,
  type ResourceItemConfig,
} from "@/components/resources/manage-item-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { uploadFileInChunks } from "@/lib/chunk-upload";
import { prepareImageForUpload } from "@/lib/image-upload-prep";
import ResourceDetailLoading from "./loading";
import { CategoryChipPicker } from "@/components/resources/category-chip-picker";
import { PackageList } from "@/components/resources/package-list";
import { packageGroupOf } from "@/lib/package-groups";
import { readableName } from "@/lib/package-offers";
import { fetchOtherRooms, joinNames, roomsWithGroup } from "@/lib/package-twins";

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
  metadata?: { group_images?: Record<string, string>; [key: string]: unknown } | null;
};

export default function ResourceDetailPage() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.tenant as string;
  const resourceId = params.id as string;

  const [resource, setResource] = useState<ResourceDetail | null>(null);
  const [businessCategory, setBusinessCategory] = useState<string>("");
  const [loading, setLoading] = useState(true);
  // Dialog "Edit info" (paritas _BasicsSheet mobile): nama, kategori, fasilitas, tentang.
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoDraft, setInfoDraft] = useState({ name: "", category: "", description: "", about: "" });
  const [isUpdatingResource, setIsUpdatingResource] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ResourceItemConfig | null>(null);
  const [addItemType, setAddItemType] = useState<"main" | "addon">("main");
  const [addGroup, setAddGroup] = useState("");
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

  // Mode atur urutan paket - urutan ini dipakai di halaman publik & form booking.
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

  // PUT objek penuh (endpoint = full overwrite) dgn field lokal terkini + patch.
  const putResource = async (patch: Partial<ResourceDetail>) => {
    if (!resource) throw new Error("resource belum dimuat");
    const body: ResourceDetail = {
      ...resource,
      description,
      about,
      image_url: imageUrl,
      gallery,
      category,
      slot_interval_minutes: slotInterval,
      dp_enabled: dpEnabled,
      dp_percentage: dpPercentage,
      ...patch,
    };
    await api.put(`/resources-all/${resourceId}`, body);
    setResource(body);
    if (patch.description !== undefined) setDescription(patch.description);
    if (patch.about !== undefined) setAbout(patch.about);
    if (patch.image_url !== undefined) setImageUrl(patch.image_url);
    if (patch.gallery !== undefined) setGallery(patch.gallery);
    if (patch.category !== undefined) setCategory(patch.category);
  };

  // Upload 1 gambar (chunk; fallback multipart utk server lama) → URL.
  const uploadImage = async (file: File, endpoint: string): Promise<string> => {
    const prepared = await prepareImageForUpload(file, "default").catch(() => file);
    if (prepared.size > 5 * 1024 * 1024) throw new Error("Ukuran gambar maks 5MB");
    const res = await uploadFileInChunks(endpoint, prepared, () => {}).catch(async (error: unknown) => {
      const status = (error as { response?: { status?: number } })?.response?.status;
      if (status === 404 || status === 405) {
        const fd = new FormData();
        fd.append("image", prepared);
        const legacy = await api.post(endpoint, fd, { headers: { "Content-Type": "multipart/form-data" } });
        return legacy.data;
      }
      throw error;
    });
    return res.url as string;
  };

  // Ketuk foto header → ganti cover (paritas _pickCover mobile).
  const handlePickCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("File harus berupa gambar");
      return;
    }
    setUploadingCover(true);
    const t = toast.loading("Mengunggah foto…");
    try {
      const url = await uploadImage(file, "/resources-all/upload-cover");
      await putResource({ image_url: url });
      toast.success("Foto diperbarui", { id: t });
    } catch (err) {
      toast.error(err instanceof Error && err.message.includes("5MB") ? err.message : "Gagal upload foto", { id: t });
    } finally {
      setUploadingCover(false);
    }
  };

  // Tambah galeri → langsung pilih foto (bisa banyak), unggah, simpan.
  const handleAddGallery = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith("image/"));
    e.target.value = "";
    if (files.length === 0) return;
    setUploadingGallery(true);
    const t = toast.loading(`Mengunggah ${files.length} foto…`);
    try {
      const urls: string[] = [];
      for (const f of files) urls.push(await uploadImage(f, "/resources-all/upload-gallery"));
      await putResource({ gallery: [...gallery, ...urls] });
      toast.success(urls.length > 1 ? `${urls.length} foto ditambahkan` : "Foto ditambahkan", { id: t });
    } catch {
      toast.error("Gagal menambah foto", { id: t });
    } finally {
      setUploadingGallery(false);
    }
  };

  // Foto kategori paket (metadata.group_images). URL kosong = hapus.
  const saveGroupPhoto = async (group: string, url: string) => {
    const images = { ...resource?.metadata?.group_images };
    if (url) images[group] = url;
    else delete images[group];
    try {
      await putResource({ metadata: { ...resource?.metadata, group_images: images } });
      toast.success(url ? "Foto kategori tersimpan" : "Foto kategori dihapus");
      return true;
    } catch {
      toast.error("Gagal menyimpan foto kategori");
      return false;
    }
  };

  const handlePickGroupPhoto = async (group: string, file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("File harus berupa gambar");
      return;
    }
    let url: string;
    try {
      url = await uploadImage(file, "/resources-all/upload-cover");
    } catch (err) {
      toast.error(err instanceof Error && err.message.includes("5MB") ? err.message : "Gagal upload foto");
      return;
    }
    // Tidak ditunggu: tanda "mengunggah" di kategori ini sudah selesai.
    if (await saveGroupPhoto(group, url)) void offerPhotoToOtherRooms(group, url);
  };

  // Kategori yang sama di ruang lain biasanya memakai foto yang sama.
  const offerPhotoToOtherRooms = async (group: string, url: string) => {
    const rooms = roomsWithGroup(await fetchOtherRooms(resourceId).catch(() => []), group);
    if (rooms.length === 0) return;
    const names = joinNames(rooms.map((r) => readableName(r.name)));
    const ok = await confirmAction({
      title: `Pakai foto ini di ${names} juga?`,
      description: `Kategori ${readableName(group)} juga ada di sana.`,
      confirmLabel: "Pakai juga",
      cancelLabel: "Di sini saja",
    });
    if (!ok) return;
    try {
      for (const room of rooms) {
        // Ambil yang terbaru: PUT menimpa seluruh data ruang.
        const { data } = await api.get(`/resources-all/${room.id}`);
        const images = { ...data.metadata?.group_images, [group]: url };
        await api.put(`/resources-all/${room.id}`, { ...data, metadata: { ...data.metadata, group_images: images } });
      }
      toast.success(`Foto dipasang di ${names} juga`);
    } catch {
      toast.error(`Gagal memasang foto di ${names}`);
    }
  };

  const handleRemoveGallery = async (url: string) => {
    if (!(await confirmAction({ title: "Hapus foto ini dari galeri?", confirmLabel: "Hapus", destructive: true }))) return;
    try {
      await putResource({ gallery: gallery.filter((g) => g !== url) });
      toast.success("Foto dihapus");
    } catch {
      toast.error("Gagal menghapus foto");
    }
  };

  const openInfo = () => {
    setInfoDraft({
      name: resource?.name || "",
      category,
      description,
      about,
    });
    setInfoOpen(true);
  };

  const saveInfo = async () => {
    const name = infoDraft.name.trim().toUpperCase();
    if (!name) {
      toast.error("Nama resource wajib diisi");
      return;
    }
    setIsUpdatingResource(true);
    try {
      await putResource({
        name,
        category: infoDraft.category.trim().toUpperCase(),
        description: infoDraft.description.trim(),
        about: infoDraft.about.trim(),
      });
      toast.success("Info tersimpan");
      setInfoOpen(false);
    } catch {
      toast.error("Gagal menyimpan");
    } finally {
      setIsUpdatingResource(false);
    }
  };

  // Simpan setelan lanjutan (slot & override DP) langsung saat diubah - PUT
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

  // Toggle Aktif/Nonaktif - PUT objek penuh dgn status dibalik (mirror mobile).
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

  const handleDelete = async (id: string) => {
    const name = [...mainItems, ...addonItems].find((i) => i.id === id)?.name || "item ini";
    if (!(await confirmAction({ title: `Hapus ${name}?`, description: "Tindakan ini tidak bisa dibatalkan.", confirmLabel: "Hapus", destructive: true }))) return;
    try {
      await api.delete(`/resources-all/items/${id}`);
      toast.success("Item berhasil dihapus");
      void fetchData(false);
    } catch {
      toast.error("Gagal menghapus item");
    }
  };

  // Hapus seluruh resource (mirror "Hapus resource" di Pengaturan lanjutan
  // mobile) - tidak bisa dibatalkan.
  const handleDeleteResource = async () => {
    if (
      !(await confirmAction({ title: `Hapus ${resource?.name || "resource ini"}?`, description: "Resource ini dihapus permanen dan tidak bisa dikembalikan.", confirmLabel: "Hapus", destructive: true }))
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

  const openAdd = (type: "main" | "addon", group = "") => {
    setEditingItem(null);
    setAddItemType(type);
    setAddGroup(group);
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

  if (loading && !resource) return <ResourceDetailLoading />;

  return (
    <div className="mx-auto max-w-[760px] animate-in space-y-4 px-3 pb-24 pt-3 font-plus-jakarta fade-in duration-500 md:px-4">
      {/* Top bar - back + judul + edit Tampilan. */}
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
          onClick={openInfo}
          aria-label="Edit info"
          title="Edit info"
          className="h-9 w-9 rounded-lg border border-slate-200 bg-slate-50 p-0 dark:border-white/15 dark:bg-slate-900"
        >
          <Pencil size={16} className="text-slate-600 dark:text-slate-300" />
        </Button>
      </div>

      {/* Header card - thumbnail + nama + kategori + status + toggle. */}
      <Card className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/15 dark:bg-[#0f0f17]">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => coverInputRef.current?.click()}
            disabled={uploadingCover}
            title="Ganti foto"
            className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-100 dark:border-white/10"
          >
            {uploadingCover ? (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/40">
                <Loader2 className="h-5 w-5 animate-spin text-white" />
              </div>
            ) : null}
            {imageUrl ? (
              <img src={imageUrl} alt={resource?.name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[var(--bookinaja-100)] to-[var(--bookinaja-50)] text-[var(--bookinaja-500)] dark:from-[rgba(74,141,255,0.22)] dark:to-[rgba(74,141,255,0.06)] dark:text-[var(--bookinaja-200)]">
                <ImagePlus className="h-6 w-6" />
              </div>
            )}
          </button>
          <div className="min-w-0 flex-1">
            <button type="button" onClick={openInfo} className="block max-w-full text-left">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-lg font-bold text-slate-950 dark:text-white">
                  {resource?.name || "Tanpa nama"}
                </span>
                <Pencil size={14} className="shrink-0 text-slate-400" />
              </span>
              <span className="mt-0.5 block truncate text-xs text-slate-500 dark:text-slate-400">
                {resource?.category || "Tanpa kategori"}
              </span>
            </button>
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

          {/* GALERI */}
          <Section
            title="GALERI"
            count={gallery.length}
            desc="Foto tambahan yang tampil di halaman resource untuk customer."
            onAdd={() => galleryInputRef.current?.click()}
          >
            {gallery.length > 0 ? (
              <div className="grid grid-cols-4 gap-2 p-3 sm:grid-cols-6">
                {gallery.map((img) => (
                  <div key={img} className="relative aspect-square overflow-hidden rounded-lg border border-slate-100 dark:border-white/10">
                    <img src={img} alt="galeri" className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => void handleRemoveGallery(img)}
                      aria-label="Hapus foto"
                      className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-950/80 text-white hover:bg-rose-600"
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
                {uploadingGallery ? (
                  <div className="flex aspect-square items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-white/10">
                    <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                  </div>
                ) : null}
              </div>
            ) : (
              <EmptyRow
                icon={uploadingGallery ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImageIcon className="h-5 w-5" />}
                text={uploadingGallery ? "Mengunggah foto…" : "Belum ada foto galeri. Ketuk untuk menambah."}
                onClick={() => galleryInputRef.current?.click()}
              />
            )}
          </Section>

          {/* OPSI HARGA */}
          <Section
            title="OPSI HARGA"
            count={mainItems.length}
            desc={
              mainItems.some(packageGroupOf)
                ? 'Paket yang bisa dibooking customer, per kategori. Foto kategori tampil di halaman depan bergaya "Paket dulu".'
                : "Paket/tarif yang bisa dibooking customer."
            }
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
              <PackageList
                items={mainItems}
                groupImages={resource?.metadata?.group_images ?? {}}
                describe={(item) =>
                  `Per ${priceUnitLabel(item.price_unit)}${(item.unit_duration || 0) > 0 ? ` · ${durationLabel(item.unit_duration)}` : ""}`
                }
                onEdit={openEdit}
                onDelete={(id) => void handleDelete(id)}
                onAddToGroup={(group) => openAdd("main", group)}
                onPickPhoto={handlePickGroupPhoto}
                onRemovePhoto={async (group) => void (await saveGroupPhoto(group, ""))}
              />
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

          {/* PENGATURAN LANJUTAN - info dasar & hapus (mirror mobile). */}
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
                  {description || "-"}
                </div>
              </div>
              {about ? (
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Tentang</div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">{about}</div>
                </div>
              ) : null}

              {/* Granularitas slot mulai - simpan langsung saat dipilih. */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Granularitas slot mulai</div>
                <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  <b>Auto</b> = customer bisa mulai tiap 15 menit selama slot kosong. Paket di bawah 15 menit mengikuti durasinya. Pilih 30 atau 60 kalau mau pilihan jam lebih sedikit.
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

              {/* Override DP - pakai % custom untuk resource ini (menimpa global). */}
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
                onClick={openInfo}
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

      <ManageItemDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingItem={editingItem}
        defaultType={addItemType}
        defaultGroup={addGroup}
        resourceId={resourceId}
        resourceName={resource?.name || "Unit"}
        businessCategory={businessCategory}
        groupOptions={[...new Set(mainItems.map(packageGroupOf).filter(Boolean))]}
        onSuccess={() => fetchData(false)}
      />

      <input ref={coverInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => void handlePickCover(e)} />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => void handleAddGallery(e)}
      />

      <Dialog open={infoOpen} onOpenChange={(v) => !isUpdatingResource && setInfoOpen(v)}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] w-[94vw] flex-col overflow-hidden rounded-2xl p-4 sm:max-w-[520px] sm:p-6">
          <DialogHeader>
            <DialogTitle>Edit info</DialogTitle>
          </DialogHeader>
          <div className="-mx-1 flex-1 space-y-4 overflow-y-auto px-1">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Nama resource</div>
              <Input
                value={infoDraft.name}
                onChange={(e) => setInfoDraft((d) => ({ ...d, name: e.target.value }))}
                placeholder="mis. STUDIO 1"
                className="h-11 rounded-xl"
              />
            </div>
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Kategori</div>
              <CategoryChipPicker
                value={infoDraft.category}
                onChange={(v) => setInfoDraft((d) => ({ ...d, category: v }))}
                options={knownCategories}
              />
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Jadi chip filter di katalog. Pilih kategori yang sudah ada agar unit sejenis tergabung.
              </p>
            </div>
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Fasilitas</div>
              <Textarea
                value={infoDraft.description}
                onChange={(e) => setInfoDraft((d) => ({ ...d, description: e.target.value }))}
                className="min-h-[80px] rounded-xl text-sm leading-relaxed"
                placeholder="mis. AC, Shower, Parkir luas"
              />
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Pisahkan tiap fasilitas dengan koma. Tampil sebagai daftar & tagline singkat di halaman unit.
              </p>
            </div>
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Tentang unit ini <span className="font-normal text-slate-400">(opsional)</span>
              </div>
              <Textarea
                value={infoDraft.about}
                onChange={(e) => setInfoDraft((d) => ({ ...d, about: e.target.value }))}
                className="min-h-[100px] rounded-xl text-sm leading-relaxed"
                placeholder="Deskripsi naratif, bukan daftar"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setInfoOpen(false)} disabled={isUpdatingResource}>
              Batal
            </Button>
            <Button onClick={() => void saveInfo()} disabled={isUpdatingResource}>
              {isUpdatingResource ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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

"use client";
/* eslint-disable @next/next/no-img-element */
// Daftar resource admin - mirror mobile resources_screen.dart. List ringkas
// (baris + thumbnail), toggle Aktif/Nonaktif cepat, chip filter kategori, dan
// banner peringatan saat resource belum punya opsi harga (belum bisa dibooking).
// Detail/pengelolaan opsi harga & addon di /admin/resources/[id].
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Layers,
  Trash2,
  Gamepad2,
  Camera,
  Trophy,
  Briefcase,
  ChevronRight,
  Tag,
  PlusCircle,
  Info,
  AlertTriangle,
  GripVertical,
} from "lucide-react";
import { ResourceActionsMenu } from "@/components/resources/resource-actions-menu";
import { AddResourceDialog } from "@/components/resources/add-resources-dialog";
import {
  AdminSurfaceEmpty,
  AdminSurfaceError,
} from "@/components/dashboard/admin-surface-state";
import api from "@/lib/api";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

// Status aktif/nonaktif = available/maintenance (sama dgn kStatusActive mobile).
const STATUS_ACTIVE = "available";
const STATUS_INACTIVE = "maintenance";

type ResourceRow = {
  id: string;
  name: string;
  category?: string;
  status?: string;
  description?: string;
  image_url?: string;
  main_option_count?: number;
  addon_count?: number;
  created_at?: string;
};

function isActive(status?: string) {
  return (status || "").toLowerCase() === STATUS_ACTIVE;
}

function ResourceListSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <Card
          key={i}
          className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950"
        >
          <div className="flex items-center gap-3">
            <Skeleton className="h-12 w-12 rounded-xl dark:bg-slate-800" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-1/3 dark:bg-slate-800" />
              <Skeleton className="h-3 w-1/4 dark:bg-slate-800" />
            </div>
            <Skeleton className="h-6 w-11 rounded-full dark:bg-slate-800" />
          </div>
          <div className="mt-3 flex gap-2">
            <Skeleton className="h-6 w-16 rounded-full dark:bg-slate-800" />
            <Skeleton className="h-6 w-16 rounded-full dark:bg-slate-800" />
          </div>
        </Card>
      ))}
    </div>
  );
}

export default function ResourcesPage() {
  const router = useRouter();
  const { tenantCategory } = useAdminSession();
  const [resources, setResources] = useState<ResourceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [deleteTarget, setDeleteTarget] = useState<ResourceRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Mode atur urutan - urutan ini dipakai juga di halaman publik.
  const [reordering, setReordering] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);

  // Drag & drop pakai pointer events (mouse + sentuh, tanpa library). Baris
  // yang diseret mengikuti pointer (translateY); baris lain bergeser halus
  // (FLIP). Urutan disimpan sekali saat dilepas.
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const [dragId, setDragId] = useState<string | null>(null);
  const [pointerY, setPointerY] = useState(0);
  const grabOffset = useRef(0);
  const dragStart = useRef<ResourceRow[] | null>(null);
  const lastTops = useRef(new Map<string, number>());

  // Posisi layout (tanpa transform) relatif viewport.
  const layoutTop = (el: HTMLDivElement) =>
    (listRef.current?.getBoundingClientRect().top ?? 0) + el.offsetTop;

  const onDragStart = (e: React.PointerEvent<HTMLElement>, id: string) => {
    if (savingOrder) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const el = rowRefs.current.get(id);
    grabOffset.current = el ? e.clientY - layoutTop(el) : 0;
    dragStart.current = resources;
    setPointerY(e.clientY);
    setDragId(id);
  };

  const onDragMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragId) return;
    const y = e.clientY;
    setPointerY(y);
    setResources((list) => {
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

  // Setelah tiap render saat mode urut: baris diseret ikut pointer; baris lain
  // dianimasikan dari posisi lama ke posisi baru.
  useLayoutEffect(() => {
    if (!reordering) return;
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
    if (!dragId) return;
    setDragId(null);
    const prev = dragStart.current;
    dragStart.current = null;
    const ids = resources.map((r) => r.id);
    if (!prev || prev.map((r) => r.id).join() === ids.join()) return;
    setSavingOrder(true);
    try {
      await api.put("/resources-all/reorder", { ids });
    } catch {
      setResources(prev);
      toast.error("Gagal menyimpan urutan");
    } finally {
      setSavingOrder(false);
    }
  };

  const businessCategory = tenantCategory || "";
  const labels = (() => {
    switch (businessCategory) {
      case "gaming_hub":
        return { title: "Gaming Resources", icon: <Gamepad2 size={18} /> };
      case "sport_center":
        return { title: "Sports Resources", icon: <Trophy size={18} /> };
      case "creative_space":
        return { title: "Creative Resources", icon: <Camera size={18} /> };
      case "social_space":
        return { title: "Social Resources", icon: <Briefcase size={18} /> };
      default:
        return { title: "Resources", icon: <Layers size={18} /> };
    }
  })();

  const fetchResources = async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await api.get("/admin/resources/list");
      const items = Array.isArray(res.data?.items) ? res.data.items : [];
      setResources(items);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchResources();
  }, []);

  // Toggle Aktif/Nonaktif - mirror mobile: ambil detail penuh lalu PUT dengan
  // status dibalik (PUT /resources-all = full overwrite, jadi objek harus utuh).
  const handleToggle = async (item: ResourceRow) => {
    if (busyIds[item.id]) return;
    const next = isActive(item.status) ? STATUS_INACTIVE : STATUS_ACTIVE;
    // Optimistic.
    setResources((prev) =>
      prev.map((r) => (r.id === item.id ? { ...r, status: next } : r)),
    );
    setBusyIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      const { data } = await api.get(`/resources-all/${item.id}`);
      await api.put(`/resources-all/${item.id}`, { ...data, status: next });
    } catch {
      setResources((prev) =>
        prev.map((r) =>
          r.id === item.id ? { ...r, status: item.status } : r,
        ),
      );
      toast.error("Gagal mengubah status");
    } finally {
      setBusyIds((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/resources-all/${deleteTarget.id}`);
      toast.success(`${deleteTarget.name} berhasil dihapus`);
      setDeleteTarget(null);
      void fetchResources();
    } catch {
      toast.error("Gagal menghapus resource");
    } finally {
      setDeleting(false);
    }
  };

  // Kategori unik (uppercased) untuk chip filter - mirror controller mobile.
  const categories = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of resources) {
      const cat = (r.category || "").trim();
      if (cat) map.set(cat.toLowerCase(), cat.toUpperCase());
    }
    return Array.from(map.values());
  }, [resources]);

  const filtered = useMemo(() => {
    if (!categoryFilter) return resources;
    return resources.filter(
      (r) => (r.category || "").toLowerCase() === categoryFilter.toLowerCase(),
    );
  }, [resources, categoryFilter]);

  return (
    <div className="mx-auto max-w-[900px] space-y-4 px-3 pb-24 pt-3 font-plus-jakarta md:px-4">
      {/* Header - judul + tombol buat (mirror appbar + FAB mobile). */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
              {labels.icon}
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
                Resources
              </div>
              <h1 className="mt-0.5 text-[1.35rem] font-semibold leading-none text-slate-950 dark:text-white sm:text-[1.45rem]">
                {labels.title}
              </h1>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Unit/tempat yang dibooking, mis. ruangan, lapangan, atau konsol.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {reordering ? (
              <Button className="h-11 rounded-xl px-5" onClick={() => setReordering(false)}>
                Selesai
              </Button>
            ) : (
              <>
                <AddResourceDialog
                  category={businessCategory}
                  existingCategories={resources.map((r) => r.category || "")}
                  onRefresh={fetchResources}
                />
                <ResourceActionsMenu
                  onReorder={
                    resources.length > 1
                      ? () => {
                          setCategoryFilter("");
                          setReordering(true);
                        }
                      : undefined
                  }
                />
              </>
            )}
          </div>
        </div>
        {reordering ? (
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-white/5 dark:text-slate-300">
            Seret ikon ⋮⋮ untuk mengubah urutan. Urutan ini juga dipakai di halaman booking publik.
            {savingOrder ? " Menyimpan…" : ""}
          </p>
        ) : null}

        {/* Chip filter kategori. */}
        {!loading && !reordering && categories.length > 0 ? (
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            <CategoryChip
              label="Semua"
              active={categoryFilter === ""}
              onClick={() => setCategoryFilter("")}
            />
            {categories.map((cat) => (
              <CategoryChip
                key={cat}
                label={cat}
                active={categoryFilter.toLowerCase() === cat.toLowerCase()}
                onClick={() => setCategoryFilter(cat)}
              />
            ))}
          </div>
        ) : null}
      </div>

      {loading ? (
        <ResourceListSkeleton />
      ) : error ? (
        <AdminSurfaceError
          title="Gagal memuat resource"
          description="Daftar resource tidak berhasil dimuat. Coba muat ulang."
          action={
            <Button
              onClick={() => void fetchResources()}
              variant="outline"
              className="rounded-xl"
            >
              Coba lagi
            </Button>
          }
        />
      ) : resources.length === 0 ? (
        <AdminSurfaceEmpty
          title="Belum ada resource"
          description="Resource adalah unit/tempat yang dibooking, mis. ruangan, lapangan, atau konsol. Tambahkan yang pertama untuk mulai."
          action={
            <AddResourceDialog
              category={businessCategory}
              existingCategories={resources.map((r) => r.category || "")}
              onRefresh={fetchResources}
            />
          }
          className="min-h-[42vh]"
        />
      ) : filtered.length === 0 ? (
        <AdminSurfaceEmpty
          title="Tidak ada hasil"
          description="Tidak ada resource pada kategori ini. Coba kategori lain."
          className="min-h-[32vh]"
        />
      ) : (
        <div ref={listRef} className={reordering ? "relative space-y-2" : "space-y-3"}>
          {filtered.map((item, index) => {
            const active = isActive(item.status);
            const busy = Boolean(busyIds[item.id]);
            const mainCount = Number(item.main_option_count || 0);
            const addonCount = Number(item.addon_count || 0);
            if (reordering) {
              const dragging = dragId === item.id;
              return (
                <div
                  key={item.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(item.id, el);
                    else rowRefs.current.delete(item.id);
                  }}
                  className={cn(
                    "flex select-none items-center gap-3 rounded-2xl border bg-white p-3 transition-shadow dark:bg-slate-950",
                    dragging
                      ? "relative z-10 border-[var(--bookinaja-300)] shadow-lg"
                      : "border-slate-200 dark:border-slate-800",
                  )}
                >
                  <span className="w-6 shrink-0 text-center text-xs font-semibold text-slate-400">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-slate-950 dark:text-white">
                      {item.name || "Tanpa nama"}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {item.category || "Tanpa kategori"}
                    </div>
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
            }
            return (
              <Card
                key={item.id}
                onClick={() => router.push(`/admin/resources/${item.id}`)}
                className="group cursor-pointer rounded-2xl border border-slate-200 bg-white p-4 transition-colors hover:border-[var(--bookinaja-200)] dark:border-slate-800 dark:bg-slate-950"
              >
                <div className="flex items-center gap-3">
                  {/* Thumbnail - gambar bila ada, selain itu placeholder
                      gradient tint aksen + ikon kategori (biar tak polos). */}
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-100 dark:border-white/10">
                    {item.image_url ? (
                      <img
                        src={item.image_url}
                        alt={item.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[var(--bookinaja-100)] to-[var(--bookinaja-50)] text-[var(--bookinaja-500)] dark:from-[rgba(74,141,255,0.22)] dark:to-[rgba(74,141,255,0.06)] dark:text-[var(--bookinaja-200)]">
                        {labels.icon}
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-bold text-slate-950 dark:text-white">
                      {item.name || "Tanpa nama"}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                      {item.category || "Tanpa kategori"}
                    </div>
                  </div>


                  {/* Toggle Aktif/Nonaktif */}
                  <span
                    className="shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Switch
                      checked={active}
                      disabled={busy}
                      onCheckedChange={() => void handleToggle(item)}
                      className="data-checked:!bg-emerald-500"
                    />
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {active ? (
                    <Pill tone="live">Aktif</Pill>
                  ) : (
                    <Pill tone="muted">Nonaktif</Pill>
                  )}
                  <CountChip
                    icon={<Tag size={13} />}
                    label={`${mainCount} opsi`}
                    warn={mainCount === 0}
                  />
                  <CountChip
                    icon={<PlusCircle size={13} />}
                    label={`${addonCount} addon`}
                  />
                  <div className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTarget(item);
                      }}
                      className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                      aria-label="Hapus resource"
                    >
                      <Trash2 size={15} />
                    </button>
                    <ChevronRight size={18} className="text-slate-300 dark:text-slate-600" />
                  </div>
                </div>

                {/* Banner peringatan - belum bisa dibooking tanpa opsi harga. */}
                {mainCount === 0 ? (
                  <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-amber-50 px-2.5 py-2 dark:bg-amber-400/10">
                    <Info size={15} className="shrink-0 text-amber-600 dark:text-amber-300" />
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-200">
                      Belum bisa dibooking, tambahkan minimal 1 opsi harga.
                    </span>
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}

      {/* Dialog konfirmasi hapus. */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md rounded-3xl border-slate-200 bg-white p-0 shadow-xl dark:border-slate-800 dark:bg-slate-950">
          <DialogHeader className="space-y-4 px-6 pb-5 pt-6">
            <div className="flex items-start gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <DialogTitle className="text-left text-xl font-semibold text-slate-950 dark:text-white">
                  Hapus resource
                </DialogTitle>
                <DialogDescription className="text-left text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  {deleteTarget
                    ? `Resource ${deleteTarget.name} akan dihapus permanen dan tidak bisa dikembalikan.`
                    : "Resource akan dihapus permanen dan tidak bisa dikembalikan."}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <DialogFooter className="mt-0 flex flex-row gap-3 border-t border-slate-200 bg-white px-6 py-4 dark:border-slate-800 dark:bg-slate-950 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1 rounded-xl border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              className="h-11 flex-1 rounded-xl bg-rose-600 text-white hover:bg-rose-700"
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting ? "Menghapus..." : "Hapus"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CategoryChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
        active
          ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-950"
          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300",
      )}
    >
      {label}
    </button>
  );
}

function Pill({
  tone,
  children,
}: {
  tone: "live" | "muted";
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold",
        tone === "live"
          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
          : "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-300",
      )}
    >
      {children}
    </span>
  );
}

function CountChip({
  icon,
  label,
  warn = false,
}: {
  icon: React.ReactNode;
  label: string;
  warn?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[11px] font-medium",
        warn ? "text-amber-600 dark:text-amber-300" : "text-slate-400 dark:text-slate-500",
      )}
    >
      {icon}
      {label}
    </span>
  );
}

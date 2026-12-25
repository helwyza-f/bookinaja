"use client";
/* eslint-disable @next/next/no-img-element */
// Daftar paket di detail resource. Kalau paketnya berkategori, tampil per
// kategori (foto, jumlah, harga mulai) sama seperti yang dilihat customer.
import { useRef, useState } from "react";
import { ChevronDown, ChevronRight, ImagePlus, Loader2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { packageGroupOf, shortPackageName } from "@/lib/package-groups";
import { packagePoints, readableName } from "@/lib/package-offers";
import { cn } from "@/lib/utils";
import type { ResourceItemConfig } from "./manage-item-dialog";

const rupiah = (value: number) => `Rp ${new Intl.NumberFormat("id-ID").format(value)}`;

export function PackageList({
  items,
  groupImages,
  describe,
  onEdit,
  onDelete,
  onAddToGroup,
  onPickPhoto,
  onRemovePhoto,
}: {
  items: ResourceItemConfig[];
  groupImages: Record<string, string>;
  /** "Per sesi · 20 menit" */
  describe: (item: ResourceItemConfig) => string;
  onEdit: (item: ResourceItemConfig) => void;
  onDelete: (id: string) => void;
  onAddToGroup: (group: string) => void;
  onPickPhoto: (group: string, file: File) => Promise<void>;
  onRemovePhoto: (group: string) => Promise<void>;
}) {
  const names = [...new Set(items.map(packageGroupOf))].sort((a, b) => Number(!a) - Number(!b));
  const grouped = names.some(Boolean);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const target = useRef("");

  const run = async (group: string, work: Promise<void>) => {
    setBusy(group);
    await work.finally(() => setBusy(""));
  };

  const row = (item: ResourceItemConfig) => {
    const points = packagePoints(item);
    return (
      <div key={item.id} className="flex items-center gap-1 pr-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]">
        <button type="button" onClick={() => onEdit(item)} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left">
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {grouped ? readableName(shortPackageName(item)) : item.name}
              </span>
              {item.is_default ? (
                <Badge className="rounded-full border-0 bg-[var(--bookinaja-50)] px-2 py-0.5 text-[10px] font-semibold text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.15)] dark:text-[var(--bookinaja-200)]">
                  Default
                </Badge>
              ) : null}
            </span>
            <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{describe(item)}</span>
            {points.length ? (
              <span className="mt-1 block text-xs leading-relaxed text-slate-600 dark:text-slate-300">{points.join(" · ")}</span>
            ) : grouped ? (
              <span className="mt-1 block text-xs text-slate-400">Isi paket belum ditulis</span>
            ) : null}
          </span>
          <span className="shrink-0 text-sm font-semibold text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-200)]">{rupiah(item.price)}</span>
        </button>
        <button
          type="button"
          onClick={() => onDelete(item.id)}
          aria-label={`Hapus ${item.name}`}
          title="Hapus"
          className="rounded-md p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
        >
          <Trash2 size={14} />
        </button>
        <ChevronRight size={16} aria-hidden className="shrink-0 text-slate-300 dark:text-slate-600" />
      </div>
    );
  };

  if (!grouped) return <div className="divide-y divide-slate-100 dark:divide-white/5">{items.map(row)}</div>;

  return (
    <div className="divide-y divide-slate-200 dark:divide-white/10">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void run(target.current, onPickPhoto(target.current, file));
        }}
      />
      {names.map((name, index) => {
        const list = items.filter((item) => packageGroupOf(item) === name);
        const label = name ? readableName(name) : "Tanpa kategori";
        const open = toggled[name] ?? index === 0;
        const photo = name ? groupImages[name] : undefined;
        const pick = () => {
          target.current = name;
          fileRef.current?.click();
        };
        return (
          <div key={name || "-"}>
            <div className="flex items-center gap-3 px-4 py-3">
              {name ? (
                <button
                  type="button"
                  onClick={pick}
                  disabled={Boolean(busy)}
                  aria-label={photo ? `Ganti foto ${label}` : `Tambah foto ${label}`}
                  title={photo ? "Ganti foto" : "Tambah foto"}
                  className={cn(
                    "relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl text-slate-400",
                    photo ? "bg-slate-100 dark:bg-white/10" : "border border-dashed border-slate-300 hover:border-slate-400 dark:border-white/20",
                  )}
                >
                  {photo ? <img src={photo} alt="" className="h-full w-full object-cover" /> : <ImagePlus size={18} />}
                  {busy === name ? (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                      <Loader2 className="h-5 w-5 animate-spin text-white" />
                    </span>
                  ) : null}
                </button>
              ) : null}
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setToggled((t) => ({ ...t, [name]: !open }))}
                className="flex min-w-0 flex-1 items-center gap-3 py-1 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-slate-900 dark:text-white">{label}</span>
                  <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                    {list.length} paket · mulai {rupiah(Math.min(...list.map((item) => item.price)))}
                  </span>
                </span>
                <ChevronDown size={18} aria-hidden className={cn("shrink-0 text-slate-400 transition-transform", open && "rotate-180")} />
              </button>
            </div>
            {open ? (
              <div className="divide-y divide-slate-100 border-t border-slate-100 bg-slate-50/50 dark:divide-white/5 dark:border-white/5 dark:bg-white/[0.02]">
                {list.map(row)}
                {name ? (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-xs font-semibold">
                    <button type="button" onClick={() => onAddToGroup(name)} className="inline-flex items-center gap-1 py-1 text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-200)]">
                      <Plus size={14} /> Tambah paket {label}
                    </button>
                    <button type="button" onClick={pick} disabled={Boolean(busy)} className="py-1 text-slate-600 hover:text-slate-900 dark:text-slate-300">
                      {photo ? "Ganti foto" : "Tambah foto"}
                    </button>
                    {photo ? (
                      <button type="button" onClick={() => void run(name, onRemovePhoto(name))} disabled={Boolean(busy)} className="py-1 text-slate-500 hover:text-rose-600 dark:text-slate-400">
                        Hapus foto
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

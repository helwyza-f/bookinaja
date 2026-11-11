"use client";

// Pemilih pelanggan dari daftar CRM (cari nama/nomor) — paritas
// _CustomerPickerSheet mobile. Dipakai di Booking baru & Kasir.

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import api from "@/lib/api";

export type PickableCustomer = {
  id: string;
  name: string;
  phone: string;
  tier?: string;
  total_visits?: number;
  last_visit?: string | null;
};

type SortKey = "frequent" | "recent" | "name";
const SORTS: { key: SortKey; label: string }[] = [
  { key: "frequent", label: "Sering datang" },
  { key: "recent", label: "Terakhir datang" },
  { key: "name", label: "A–Z" },
];

const AVATAR_TONES = [
  "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
];

function toneFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_TONES[Math.abs(h) % AVATAR_TONES.length];
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts[1]?.[0] || "")).toUpperCase();
}

// 6285368418235 / 085368418235 → 0853-6841-8235
function formatPhone(raw: string) {
  let d = (raw || "").replace(/\D/g, "");
  if (!d) return "-";
  if (d.startsWith("62")) d = "0" + d.slice(2);
  return d.replace(/^(\d{4})(\d{4})(\d+)$/, "$1-$2-$3");
}

function lastVisitLabel(iso?: string | null) {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const days = Math.floor((Date.now() - t) / 86_400_000);
  if (days <= 0) return "hari ini";
  if (days === 1) return "kemarin";
  if (days < 30) return `${days} hr lalu`;
  if (days < 365) return `${Math.floor(days / 30)} bln lalu`;
  return `${Math.floor(days / 365)} thn lalu`;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-[var(--bookinaja-100)] px-0.5 text-inherit dark:bg-[var(--bookinaja-500)]/25">
        {text.slice(i, i + q.length)}
      </mark>
      {text.slice(i + q.length)}
    </>
  );
}

export function CustomerPickerDialog({
  open,
  onOpenChange,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (customer: PickableCustomer) => void;
}) {
  const [all, setAll] = useState<PickableCustomer[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("frequent");
  const [cursor, setCursor] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const loading = open && !loaded;

  useEffect(() => {
    if (!open || loaded) return;
    api
      .get("/customers")
      .then((res) => setAll((res.data || []) as PickableCustomer[]))
      .catch(() => setAll([]))
      .finally(() => setLoaded(true));
  }, [open, loaded]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, "").replace(/^62/, "0");
    const rows = q
      ? all.filter((c) => {
          if ((c.name || "").toLowerCase().includes(q)) return true;
          if (!qDigits) return false;
          const p = (c.phone || "").replace(/\D/g, "").replace(/^62/, "0");
          return p.includes(qDigits.replace(/^0/, ""));
        })
      : all;
    const byName = (a: PickableCustomer, b: PickableCustomer) =>
      (a.name || "").localeCompare(b.name || "", "id", { sensitivity: "base" });
    const time = (c: PickableCustomer) => (c.last_visit ? new Date(c.last_visit).getTime() || 0 : 0);
    return [...rows].sort((a, b) => {
      if (sort === "frequent") return (b.total_visits || 0) - (a.total_visits || 0) || time(b) - time(a) || byName(a, b);
      if (sort === "recent") return time(b) - time(a) || byName(a, b);
      return byName(a, b);
    });
  }, [all, query, sort]);

  const pick = (c: PickableCustomer) => {
    onSelect(c);
    onOpenChange(false);
  };

  // Navigasi keyboard: ↑/↓ pindah sorotan, Enter pilih.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!filtered.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = Math.max(0, Math.min(filtered.length - 1, cursor + (e.key === "ArrowDown" ? 1 : -1)));
      setCursor(next);
      listRef.current?.querySelector<HTMLElement>(`[data-idx="${next}"]`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      const c = filtered[cursor];
      if (c) pick(c);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) {
          setQuery("");
          setCursor(0);
        }
        onOpenChange(v);
      }}
    >
      <DialogContent className="flex max-h-[85vh] max-w-md flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="px-5 pb-3 pt-5">
          <DialogTitle className="text-base font-semibold">Pilih pelanggan</DialogTitle>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {loading ? "Memuat…" : `${all.length} pelanggan tersimpan`}
          </p>
        </DialogHeader>

        <div className="space-y-2.5 border-b border-slate-100 px-5 pb-3 dark:border-white/5">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setCursor(0);
              }}
              onKeyDown={onKeyDown}
              placeholder="Cari nama atau nomor WA"
              className="h-10 rounded-xl pl-9 pr-9"
            />
            {query ? (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
          <div className="flex gap-1.5">
            {SORTS.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => {
                  setSort(s.key);
                  setCursor(0);
                  listRef.current?.scrollTo({ top: 0 });
                }}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-semibold transition",
                  sort === s.key
                    ? "bg-[var(--bookinaja-600)] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/[0.06] dark:text-slate-300 dark:hover:bg-white/10",
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div
          ref={listRef}
          className="h-[min(56vh,440px)] overflow-y-auto overscroll-contain px-2 py-2 [scrollbar-color:rgb(203_213_225)_transparent] [scrollbar-width:thin] dark:[scrollbar-color:rgb(51_65_85)_transparent]"
        >
          {loading ? (
            <div className="space-y-1 px-1">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 rounded-xl px-2 py-2">
                  <div className="h-9 w-9 animate-pulse rounded-full bg-slate-100 dark:bg-white/5" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 w-1/3 animate-pulse rounded bg-slate-100 dark:bg-white/5" />
                    <div className="h-2.5 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-white/5" />
                  </div>
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-1 px-6 text-center">
              <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {query ? "Tidak ada yang cocok" : "Belum ada pelanggan"}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {query
                  ? "Tutup lalu isi nama & nomor WA langsung di form untuk pelanggan baru."
                  : "Pelanggan tersimpan otomatis setelah transaksi pertama."}
              </div>
            </div>
          ) : (
            filtered.map((c, idx) => {
              const name = c.name?.trim() || "Tanpa nama";
              const visits = c.total_visits || 0;
              const last = lastVisitLabel(c.last_visit);
              const active = idx === cursor;
              return (
                <button
                  key={c.id}
                  data-idx={idx}
                  type="button"
                  onMouseEnter={() => setCursor(idx)}
                  onClick={() => pick(c)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition",
                    active ? "bg-slate-100 dark:bg-white/[0.06]" : "hover:bg-slate-50 dark:hover:bg-white/[0.04]",
                  )}
                >
                  <div
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                      toneFor(c.id || name),
                    )}
                  >
                    {initials(name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      <Highlight text={name} query={query} />
                    </div>
                    <div className="truncate text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {formatPhone(c.phone)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    {visits > 0 ? (
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">{visits}× datang</div>
                    ) : (
                      <div className="text-xs font-medium text-slate-400">Baru</div>
                    )}
                    {last ? <div className="text-[11px] text-slate-400">{last}</div> : null}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="hidden border-t border-slate-100 px-5 py-2 text-[11px] text-slate-400 sm:block dark:border-white/5">
          ↑ ↓ untuk memilih · Enter untuk pakai
        </div>
      </DialogContent>
    </Dialog>
  );
}

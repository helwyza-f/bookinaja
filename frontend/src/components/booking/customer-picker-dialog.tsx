"use client";

// Pemilih pelanggan dari daftar CRM (cari nama/nomor) — paritas
// _CustomerPickerSheet mobile. Dipakai di Booking baru & tempat lain yang perlu
// mengisi customer dari daftar.

import { useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import api from "@/lib/api";

export type PickableCustomer = {
  id: string;
  name: string;
  phone: string;
  tier?: string;
  total_visits?: number;
};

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
    if (!q) return all;
    return all.filter(
      (c) =>
        (c.name || "").toLowerCase().includes(q) ||
        (c.phone || "").toLowerCase().includes(q),
    );
  }, [all, query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-slate-100 px-5 py-4 dark:border-white/5">
          <DialogTitle className="text-base font-semibold">Pilih pelanggan</DialogTitle>
        </DialogHeader>
        <div className="border-b border-slate-100 p-4 dark:border-white/5">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama atau nomor"
              className="h-11 pl-10 pr-9"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        </div>
        <div className="max-h-[55vh] overflow-y-auto p-2">
          {loading ? (
            <div className="px-3 py-10 text-center text-sm text-slate-400">Memuat pelanggan…</div>
          ) : filtered.length === 0 ? (
            <div className="px-3 py-10 text-center text-sm text-slate-400">
              {query ? "Tidak ada pelanggan cocok." : "Belum ada pelanggan."}
            </div>
          ) : (
            filtered.map((c) => {
              const initial = (c.name || "").trim().charAt(0).toUpperCase() || "?";
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onSelect(c);
                    onOpenChange(false);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-slate-50 dark:hover:bg-white/5"
                >
                  <div
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold",
                      "bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-[var(--bookinaja-500)]/15 dark:text-[var(--bookinaja-300)]",
                    )}
                  >
                    {initial}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {c.name || "Tanpa nama"}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {c.phone || "-"}
                      {c.total_visits ? ` · ${c.total_visits}x kunjungan` : ""}
                    </div>
                  </div>
                  {c.tier ? (
                    <span className="shrink-0 rounded-full bg-[var(--bookinaja-50)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--bookinaja-600)] dark:bg-white/10 dark:text-[var(--bookinaja-300)]">
                      {c.tier}
                    </span>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

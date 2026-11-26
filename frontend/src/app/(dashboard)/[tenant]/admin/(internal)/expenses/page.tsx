"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { format, isValid, parseISO, startOfMonth } from "date-fns";
import { id as localeID } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { hasPermission, type AdminSessionUser } from "@/lib/admin-access";
import { ExpenseDialog, type ExpenseRecord } from "@/components/expenses/expense-dialog";
import { ReportHero } from "../reports/report-shell";
import { toast } from "sonner";
import {
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  Plus,
  ReceiptText,
  Search,
  SlidersHorizontal,
} from "lucide-react";

/**
 * Biaya operasional — paritas layar mobile (expenses_screen.dart):
 * pil rentang tanggal → hero total → per kategori (bar) → cari + ikon filter
 * (urutkan & kategori) → daftar satu kartu. Klik baris → detail (edit/hapus).
 */

type SortKey = "newest" | "oldest" | "largest";

const defaultFrom = () => format(startOfMonth(new Date()), "yyyy-MM-dd");
const defaultTo = () => format(new Date(), "yyyy-MM-dd");
const idr = (v: number) => new Intl.NumberFormat("id-ID").format(v || 0);

function rangeLabel(from: string, to: string) {
  const f = parseISO(from);
  const t = parseISO(to);
  if (!isValid(f) || !isValid(t)) return "-";
  if (format(f, "yyyy-MM") === format(t, "yyyy-MM")) return `${format(f, "d")}–${format(t, "d MMM yyyy", { locale: localeID })}`;
  if (format(f, "yyyy") === format(t, "yyyy"))
    return `${format(f, "d MMM", { locale: localeID })} – ${format(t, "d MMM yyyy", { locale: localeID })}`;
  return `${format(f, "d MMM yyyy", { locale: localeID })} – ${format(t, "d MMM yyyy", { locale: localeID })}`;
}

function shortDate(v: string) {
  const d = parseISO(v);
  return isValid(d) ? format(d, "d MMM yyyy", { locale: localeID }) : "-";
}

function SectionLabel({ label, count }: { label: string; count?: number }) {
  return (
    <div className="mb-2 flex items-center gap-2 px-0.5">
      <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">{label}</span>
      {count != null ? (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-white/10">{count}</span>
      ) : null}
    </div>
  );
}

export default function ExpensesPage() {
  const [items, setItems] = useState<ExpenseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<SortKey>("newest");
  const [from, setFrom] = useState(defaultFrom());
  const [to, setTo] = useState(defaultTo());
  const [rangeOpen, setRangeOpen] = useState(false);
  const [draftRange, setDraftRange] = useState<DateRange | undefined>();
  const [open, setOpen] = useState(false);
  const [adminUser, setAdminUser] = useState<AdminSessionUser | null>(null);
  const canCreate = hasPermission(adminUser, "expenses.create");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Kategori & cari disaring lokal (sama dgn mobile) → filter instan dan
      // daftar kategori tak menyusut saat satu dipilih.
      const [meRes, res] = await Promise.all([
        api.get("/auth/me"),
        api.get("/expenses", { params: { limit: 500, from, to } }),
      ]);
      setAdminUser(meRes.data?.user || null);
      setItems(Array.isArray(res.data) ? res.data : []);
    } catch {
      toast.error("Gagal memuat pengeluaran");
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const usedCategories = useMemo(
    () => [...new Set(items.map((e) => (e.category || "").trim()).filter(Boolean))].sort(),
    [items],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((e) => {
      if (category !== "all" && (e.category || "").trim() !== category) return false;
      if (!q) return true;
      return [e.title, e.category, e.vendor, e.notes].filter(Boolean).join(" ").toLowerCase().includes(q);
    });
    const ts = (e: ExpenseRecord) => parseISO(e.expense_date).getTime() || 0;
    list.sort((a, b) =>
      sort === "largest" ? Number(b.amount) - Number(a.amount) : sort === "oldest" ? ts(a) - ts(b) : ts(b) - ts(a),
    );
    return list;
  }, [items, search, category, sort]);

  const total = filtered.reduce((s, e) => s + Number(e.amount || 0), 0);

  const byCategory = useMemo(() => {
    const m = new Map<string, { amount: number; n: number }>();
    for (const e of filtered) {
      const k = (e.category || "").trim() || "Lainnya";
      const v = m.get(k) || { amount: 0, n: 0 };
      m.set(k, { amount: v.amount + Number(e.amount || 0), n: v.n + 1 });
    }
    return [...m.entries()].map(([k, v]) => ({ k, ...v })).sort((a, b) => b.amount - a.amount);
  }, [filtered]);

  const filterActive = category !== "all" || sort !== "newest";

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 pb-24 pt-4 font-plus-jakarta">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-950 dark:text-white">Biaya operasional</h1>
        <Button
          onClick={() => setOpen(true)}
          disabled={!canCreate}
          className="h-10 rounded-xl bg-[var(--bookinaja-600)] px-4 font-semibold text-white hover:bg-[var(--bookinaja-700)]"
        >
          <Plus className="mr-1.5 h-4 w-4" /> Catat
        </Button>
      </div>

      {/* Pil rentang tanggal */}
      <Popover
        open={rangeOpen}
        onOpenChange={(v) => {
          setRangeOpen(v);
          if (v) setDraftRange({ from: parseISO(from), to: parseISO(to) });
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950 dark:text-white"
          >
            <CalendarIcon className="h-4 w-4 text-slate-500" />
            {rangeLabel(from, to)}
            <ChevronDown className="h-4 w-4 text-slate-400" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-2">
          <Calendar mode="range" selected={draftRange} onSelect={setDraftRange} numberOfMonths={1} />
          <Button
            className="mt-2 w-full"
            disabled={!draftRange?.from}
            onClick={() => {
              if (!draftRange?.from) return;
              setFrom(format(draftRange.from, "yyyy-MM-dd"));
              setTo(format(draftRange.to ?? draftRange.from, "yyyy-MM-dd"));
              setRangeOpen(false);
            }}
          >
            Terapkan
          </Button>
        </PopoverContent>
      </Popover>

      <ReportHero
        caption={category === "all" ? "Total pengeluaran" : `Total · ${category}`}
        value={`Rp ${idr(total)}`}
        sub={`${filtered.length} catatan · ${rangeLabel(from, to)}`}
        loading={loading}
      />

      {/* Per kategori — hanya bila >1 kategori & belum difilter kategori. */}
      {!loading && category === "all" && byCategory.length > 1 ? (
        <section>
          <SectionLabel label="Per kategori" />
          <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 dark:divide-white/5 dark:border-white/10 dark:bg-slate-950">
            {byCategory.slice(0, 5).map((r) => (
              <button
                key={r.k}
                type="button"
                onClick={() => setCategory(r.k)}
                className="block w-full py-2.5 text-left"
              >
                <div className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate text-slate-900 dark:text-white">{r.k}</span>
                  <span className="text-xs text-slate-400">{r.n} ·</span>
                  <span className="font-semibold text-slate-900 dark:text-white">Rp {idr(r.amount)}</span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                  <div className="h-full rounded-full bg-rose-500" style={{ width: `${total > 0 ? (r.amount / total) * 100 : 0}%` }} />
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Cari + ikon filter (urutkan & kategori) */}
      {items.length > 0 || search || filterActive ? (
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul, vendor, catatan…"
              className="h-10 rounded-xl pl-9"
            />
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Urutkan & filter"
                className={cn(
                  "relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition",
                  filterActive
                    ? "border-blue-600 bg-blue-50 text-blue-600 dark:bg-blue-500/10"
                    : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950",
                )}
              >
                <SlidersHorizontal className="h-4 w-4" />
                {filterActive ? (
                  <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-blue-600 ring-2 ring-white dark:ring-slate-950" />
                ) : null}
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="max-h-96 w-60 overflow-y-auto p-1.5">
              {[
                {
                  head: "Urutkan",
                  opts: [
                    ["newest", "Terbaru"],
                    ["oldest", "Terlama"],
                    ["largest", "Nominal terbesar"],
                  ].map(([k, l]) => ({ label: l, on: sort === k, act: () => setSort(k as SortKey) })),
                },
                {
                  head: "Kategori",
                  opts: [
                    { label: "Semua kategori", on: category === "all", act: () => setCategory("all") },
                    ...usedCategories.map((c) => ({ label: c, on: category === c, act: () => setCategory(c) })),
                  ],
                },
              ].map((g) => (
                <div key={g.head} className="py-1">
                  <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{g.head}</p>
                  {g.opts.map((o) => (
                    <button
                      key={o.label}
                      type="button"
                      onClick={o.act}
                      className={cn(
                        "flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-sm transition",
                        o.on
                          ? "bg-blue-50 font-semibold text-blue-600 dark:bg-blue-500/10 dark:text-blue-300"
                          : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/5",
                      )}
                    >
                      {o.label}
                      {o.on ? <Check className="h-4 w-4 text-blue-600" /> : null}
                    </button>
                  ))}
                </div>
              ))}
            </PopoverContent>
          </Popover>
        </div>
      ) : null}

      {loading ? (
        <Skeleton className="h-48 w-full rounded-2xl" />
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center dark:border-white/10 dark:bg-slate-950">
          <ReceiptText className="h-9 w-9 text-slate-300" />
          <p className="mt-3 font-semibold text-slate-950 dark:text-white">
            {search || filterActive ? "Tidak ada hasil" : "Belum ada pengeluaran"}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {search || filterActive ? "Coba ubah filter atau kata kunci." : "Catat biaya bisnis agar arus pengeluaran rapi."}
          </p>
          {!search && !filterActive && canCreate ? (
            <Button onClick={() => setOpen(true)} className="mt-4 rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]">
              <Plus className="mr-1.5 h-4 w-4" /> Catat pengeluaran
            </Button>
          ) : null}
        </div>
      ) : (
        <section>
          <SectionLabel label="Daftar" count={filtered.length} />
          <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 dark:divide-white/5 dark:border-white/10 dark:bg-slate-950">
            {filtered.map((e) => (
              <Link
                key={e.id}
                href={`/admin/expenses/${e.id}`}
                prefetch={false}
                className="-mx-4 flex items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">{e.title || "(Tanpa judul)"}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-400">
                    {[e.category, shortDate(e.expense_date), (e.vendor || "").trim()].filter(Boolean).join(" · ")}
                    {e.receipt_url ? <ReceiptText className="h-3 w-3 shrink-0" /> : null}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-semibold text-slate-950 dark:text-white">Rp {idr(Number(e.amount || 0))}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <ExpenseDialog open={open} onOpenChange={setOpen} editingExpense={null} onSuccess={fetchData} />
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search, TicketPercent } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

type PromoItem = {
  id: string;
  code: string;
  name: string;
  discount_type: "percentage" | "fixed";
  discount_value: number;
  valid_weekdays?: number[];
  time_start?: string | null;
  time_end?: string | null;
  resource_ids?: string[];
  is_active: boolean;
  usage_count?: number;
};

const formatIDR = (value?: number | null) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

export default function PromoSettingsPage() {
  const router = useRouter();
  const [items, setItems] = useState<PromoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "inactive">("all");

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get("/admin/settings/promos");
      setItems(res.data?.items || []);
    } catch {
      toast.error("Gagal memuat promo tenant");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const activeCount = useMemo(
    () => items.filter((item) => item.is_active).length,
    [items],
  );

  const filteredItems = useMemo(() => {
    const searchTerm = search.trim().toLowerCase();
    return items.filter((item) => {
      const matchesSearch =
        searchTerm === "" ||
        item.code.toLowerCase().includes(searchTerm) ||
        item.name.toLowerCase().includes(searchTerm);
      const matchesStatus =
        status === "all" ||
        (status === "active" ? item.is_active : !item.is_active);
      return matchesSearch && matchesStatus;
    });
  }, [items, search, status]);

  const toggleStatus = async (item: PromoItem) => {
    try {
      await api.patch(`/admin/settings/promos/${item.id}/status`, {
        is_active: !item.is_active,
      });
      setItems((current) =>
        current.map((entry) =>
          entry.id === item.id ? { ...entry, is_active: !entry.is_active } : entry,
        ),
      );
      toast.success(item.is_active ? "Promo dinonaktifkan." : "Promo diaktifkan.");
    } catch {
      toast.error("Gagal memperbarui status promo");
    }
  };

  const summaryRule = (item: PromoItem) => {
    const chips: string[] = [];
    chips.push(
      item.discount_type === "percentage"
        ? `${item.discount_value}% off`
        : formatIDR(item.discount_value),
    );
    if (item.valid_weekdays?.length) chips.push(`${item.valid_weekdays.length} hari`);
    if (item.time_start && item.time_end) chips.push(`${item.time_start} - ${item.time_end}`);
    if (item.resource_ids?.length) chips.push(`${item.resource_ids.length} resource`);
    return chips;
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-16">
      {/* Toolbar: cari + tambah */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari kode / nama promo"
            className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm outline-none transition focus:border-[var(--bookinaja-400)] dark:border-white/10 dark:bg-white/[0.03]"
          />
        </div>
        <Button onClick={() => router.push("/admin/settings/promo/new")} className="shrink-0">
          <Plus className="mr-1.5 h-4 w-4" />
          Promo baru
        </Button>
      </div>

      {/* Filter status */}
      <div className="flex gap-2">
        {[
          { value: "all", label: "Semua" },
          { value: "active", label: "Aktif" },
          { value: "inactive", label: "Nonaktif" },
        ].map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setStatus(option.value as "all" | "active" | "inactive")}
            className={cn(
              "rounded-full border px-4 py-1.5 text-sm font-semibold transition",
              status === option.value
                ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]"
                : "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 py-14 text-center dark:border-white/15">
          <TicketPercent className="h-11 w-11 text-slate-400" />
          <div>
            <div className="text-base font-bold text-slate-900 dark:text-white">
              {items.length === 0 ? "Belum ada promo" : "Tidak ada hasil"}
            </div>
            <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500 dark:text-slate-400">
              {items.length === 0
                ? "Buat promo pertama untuk menarik lebih banyak pelanggan."
                : "Tidak ada promo yang cocok dengan filter ini."}
            </p>
          </div>
          {items.length === 0 && (
            <Button onClick={() => router.push("/admin/settings/promo/new")}>
              <Plus className="mr-1.5 h-4 w-4" />
              Promo pertama
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="px-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
            {items.length} promo · {activeCount} aktif
          </p>
          {filteredItems.map((item) => {
            const chips = summaryRule(item);
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => router.push(`/admin/settings/promo/${item.id}`)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    router.push(`/admin/settings/promo/${item.id}`);
                  }
                }}
                className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-[var(--bookinaja-300)] dark:border-white/10 dark:bg-[#0f0f17]"
              >
                <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
                  <span className="text-sm font-extrabold leading-none">
                    {item.discount_type === "percentage"
                      ? `${item.discount_value}%`
                      : formatIDR(item.discount_value).replace("Rp ", "")}
                  </span>
                  <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide opacity-70">
                    {item.discount_type === "percentage" ? "off" : "rp"}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-slate-950 dark:text-white">
                      {item.name}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:bg-white/10 dark:text-slate-300">
                      {item.code}
                    </span>
                    <span>{chips.slice(1).join(" · ") || "Berlaku untuk semua"}</span>
                    <span className="text-slate-400">· dipakai {item.usage_count || 0}x</span>
                  </div>
                </div>
                <Switch
                  checked={item.is_active}
                  onClick={(event) => event.stopPropagation()}
                  onCheckedChange={(checked) => {
                    if (checked !== item.is_active) void toggleStatus(item);
                  }}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

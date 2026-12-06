"use client";

// Daftar pemegang kartu loyalti tenant (pengganti tombol "Kartu" lama yang
// hanya membuka halaman scan). Sumber: GET /admin/loyalty/cards.
// Klik baris → profil pelanggan (atur stempel & riwayat ada di sana).

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Gift, Search } from "lucide-react";
import api from "@/lib/api";
import { Input } from "@/components/ui/input";

type CardRow = {
  id: string;
  customer_id: string;
  customer_name: string;
  customer_phone?: string | null;
  counter: number;
  target?: number | null;
  updated_at: string;
};

const PAGE = 100;

export default function LoyaltyCardsPage() {
  const [rows, setRows] = useState<CardRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [q, setQ] = useState("");

  const load = async (offset: number) => {
    const res = await api.get<{ items: CardRow[] }>("/admin/loyalty/cards", { params: { limit: PAGE, offset } });
    const items = res.data?.items || [];
    setRows((prev) => (offset === 0 ? items : [...prev, ...items]));
    setHasMore(items.length === PAGE);
  };

  useEffect(() => {
    api
      .get<{ items: CardRow[] }>("/admin/loyalty/cards", { params: { limit: PAGE, offset: 0 } })
      .then((res) => {
        const items = res.data?.items || [];
        setRows(items);
        setHasMore(items.length === PAGE);
      })
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, []);

  const needle = q.trim().toLowerCase();
  const shown = needle
    ? rows.filter((r) => r.customer_name?.toLowerCase().includes(needle) || (r.customer_phone || "").includes(needle))
    : rows;

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-16">
      <Link
        href="/admin/settings/loyalty"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" /> Program Loyalti
      </Link>
      <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white">Pemegang kartu</h1>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama atau nomor HP" className="pl-9" />
      </div>

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-white/5" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-400 dark:border-white/10">
          {rows.length === 0 ? "Belum ada pelanggan yang punya kartu." : "Tidak ada yang cocok."}
        </div>
      ) : (
        <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-[#0f0f17]">
          {shown.map((r) => {
            const target = r.target && r.target > 0 ? r.target : null;
            const counter = Math.round(r.counter || 0);
            const ready = target !== null && counter >= target;
            return (
              <Link
                key={r.id}
                href={`/admin/customers?id=${r.customer_id}`}
                className="flex items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">{r.customer_name || "Pelanggan"}</div>
                  {r.customer_phone ? <div className="truncate text-xs text-slate-500">{r.customer_phone}</div> : null}
                </div>
                {ready ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                    <Gift className="h-3 w-3" /> Hadiah siap
                  </span>
                ) : null}
                <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                  {target !== null ? `${Math.min(counter, target)}/${target}` : counter.toLocaleString("id-ID")}
                </span>
              </Link>
            );
          })}
        </div>
      )}

      {hasMore && !needle ? (
        <button
          type="button"
          onClick={() => void load(rows.length)}
          className="w-full rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300"
        >
          Muat lagi
        </button>
      ) : null}
    </div>
  );
}

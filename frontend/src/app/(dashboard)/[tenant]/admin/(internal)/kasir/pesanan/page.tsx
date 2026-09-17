"use client";

// Hub Pesanan kasir — bon Terbuka (belum dibayar) & Riwayat (final). Mirror
// `kasir_open_orders.dart` mobile. Web sales-orders API sudah lama dipakai
// mobile (GET /sales-orders/open, /sales-orders?status=), ini murni gap UI web.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, ReceiptText, RefreshCw } from "lucide-react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";

const formatIDR = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

type OrderRow = {
  id: string;
  order_number: string;
  grand_total: number;
  paid_amount: number;
  balance_due: number;
  status: string;
  payment_status: string;
  channel: string;
  table_label?: string;
  customer_name?: string;
  created_at?: string | null;
};

const fmtDateTime = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const months = ["", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${d.getDate()} ${months[d.getMonth() + 1]}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export default function KasirPesananPage() {
  const [tab, setTab] = useState<"open" | "history">("open");
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (t: "open" | "history") => {
    setLoading(true);
    try {
      const res =
        t === "open"
          ? await api.get("/sales-orders/open?limit=100")
          : await api.get("/sales-orders?limit=50&kind=menu,direct_sale");
      setRows(Array.isArray(res.data?.items) ? res.data.items : []);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(tab);
  }, [tab, load]);

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 md:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Link
            href="/admin/kasir"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Kasir
          </Link>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
            Pesanan
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void load(tab)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5"
          aria-label="Refresh"
        >
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
        </button>
      </div>

      <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-white/10 dark:bg-white/[0.03]">
        {(
          [
            { v: "open", label: "Terbuka" },
            { v: "history", label: "Riwayat" },
          ] as const
        ).map((t) => (
          <button
            key={t.v}
            type="button"
            onClick={() => setTab(t.v)}
            className={cn(
              "rounded-lg px-4 py-1.5 text-xs font-bold transition",
              tab === t.v ? "bg-blue-600 text-white" : "text-slate-500 hover:text-slate-800 dark:hover:text-white",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center text-sm text-slate-400 dark:border-white/10">
          <ReceiptText className="mx-auto mb-2 h-6 w-6 text-slate-300 dark:text-slate-600" />
          {tab === "open" ? "Tidak ada bon terbuka." : "Belum ada riwayat pesanan."}
        </div>
      ) : (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-[#0f0f17]">
          {rows.map((r) => (
            <Link
              key={r.id}
              href={`/admin/kasir/pesanan/${r.id}`}
              className="flex items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  {r.order_number}
                  {r.customer_name ? ` · ${r.customer_name}` : ""}
                  {r.table_label ? ` · Meja ${r.table_label}` : ""}
                </div>
                <div className="text-xs text-slate-400">{fmtDateTime(r.created_at)}</div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                  {formatIDR(r.grand_total)}
                </span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-bold",
                    r.status === "open" || r.payment_status === "unpaid"
                      ? "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
                      : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
                  )}
                >
                  {r.status === "open" || r.payment_status === "unpaid" ? "Belum dibayar" : "Lunas"}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

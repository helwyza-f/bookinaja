"use client";

// Detail satu bon kasir — mirror `kasir_order_detail.dart` mobile. Bon terbuka
// bisa dibayar tunai atau dibatalkan di sini. GET/POST /sales-orders/:id/*.
import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";

const formatIDR = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

type OrderItem = {
  item_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
};

type OrderEvent = {
  event_type: string;
  description: string;
  amount: number;
  method_code: string;
  created_at?: string | null;
};

type Order = {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  grand_total: number;
  paid_amount: number;
  balance_due: number;
  channel: string;
  table_label?: string;
  customer_name?: string;
  customer_phone?: string;
  notes?: string;
  payment_method_label?: string;
  created_at?: string | null;
  completed_at?: string | null;
  items: OrderItem[];
  events: OrderEvent[];
};

const fmtDateTime = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const months = ["", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${d.getDate()} ${months[d.getMonth() + 1]}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const EVENT_LABEL: Record<string, string> = {
  created: "Pesanan dibuat",
  item_added: "Item ditambah",
  payment: "Pembayaran",
  payment_submitted: "Bukti bayar diunggah",
  payment_rejected: "Pembayaran ditolak",
  closed: "Ditutup",
  cancelled: "Dibatalkan",
};

export default function KasirPesananDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"pay" | "cancel" | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/sales-orders/${id}`);
      setOrder(res.data || null);
    } catch {
      setOrder(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const canCancel = (o: Order) => {
    const hasMoneyIn = o.paid_amount > 0 || o.payment_status === "partial_paid" || o.payment_status === "settled";
    if (hasMoneyIn) return false;
    return o.status === "open" || o.status === "pending_payment";
  };

  const settleCash = async () => {
    if (!order) return;
    setBusy("pay");
    try {
      await api.post(`/sales-orders/${order.id}/settle-cash`, { payment_method: "cash" });
      toast.success(`Lunas — ${formatIDR(order.balance_due || order.grand_total)}`);
      await load();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal menyelesaikan pembayaran");
    } finally {
      setBusy(null);
    }
  };

  const cancelOrder = async () => {
    if (!order) return;
    if (!window.confirm(`Batalkan pesanan ${order.order_number}?`)) return;
    setBusy("cancel");
    try {
      await api.post(`/sales-orders/${order.id}/cancel`);
      toast.success("Pesanan dibatalkan");
      await load();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal membatalkan pesanan");
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-xl p-4 text-center text-sm text-rose-500 md:p-6">
        Pesanan tidak ditemukan.
      </div>
    );
  }

  const unpaid = order.status === "open" || order.payment_status === "unpaid";

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4 pb-28 md:p-6">
      <Link
        href="/admin/kasir/pesanan"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" /> Pesanan
      </Link>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-base font-bold text-slate-900 dark:text-white">{order.order_number}</div>
            <div className="mt-0.5 text-xs text-slate-400">{fmtDateTime(order.created_at)}</div>
          </div>
          <span
            className={cn(
              "rounded-full px-2.5 py-1 text-[11px] font-bold",
              unpaid
                ? "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
                : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
            )}
          >
            {unpaid ? "Belum dibayar" : "Lunas"}
          </span>
        </div>
        {order.customer_name || order.table_label ? (
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {order.customer_name || ""}
            {order.customer_name && order.table_label ? " · " : ""}
            {order.table_label ? `Meja ${order.table_label}` : ""}
          </div>
        ) : null}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="border-b border-slate-100 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:border-white/5">
          Item
        </div>
        <div className="divide-y divide-slate-100 dark:divide-white/5">
          {order.items.map((it, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-2.5">
              <span className="w-8 shrink-0 text-sm font-bold text-blue-600 dark:text-blue-300">
                {it.quantity}×
              </span>
              <span className="min-w-0 flex-1 truncate text-sm text-slate-900 dark:text-white">
                {it.item_name}
              </span>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatIDR(it.subtotal)}
              </span>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm font-bold dark:border-white/5">
          <span>Total</span>
          <span className="tabular-nums">{formatIDR(order.grand_total)}</span>
        </div>
        {order.paid_amount > 0 ? (
          <div className="flex items-center justify-between px-4 pb-3 text-xs text-slate-500 dark:text-slate-400">
            <span>Terbayar</span>
            <span className="tabular-nums">{formatIDR(order.paid_amount)}</span>
          </div>
        ) : null}
      </div>

      {order.events?.length > 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]">
          <div className="border-b border-slate-100 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:border-white/5">
            Riwayat
          </div>
          <div className="divide-y divide-slate-100 dark:divide-white/5">
            {order.events.map((e, i) => (
              <div key={i} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div>
                  <div className="text-slate-900 dark:text-white">
                    {e.description || EVENT_LABEL[e.event_type] || e.event_type}
                  </div>
                  <div className="text-xs text-slate-400">{fmtDateTime(e.created_at)}</div>
                </div>
                {e.amount ? (
                  <span className="shrink-0 font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatIDR(e.amount)}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {unpaid ? (
        <div className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17] md:sticky md:rounded-2xl md:border">
          <div className="mx-auto flex max-w-xl gap-2">
            {canCancel(order) ? (
              <button
                type="button"
                onClick={() => void cancelOrder()}
                disabled={busy !== null}
                className="flex h-12 flex-1 items-center justify-center rounded-xl border border-rose-200 text-sm font-bold text-rose-600 disabled:opacity-50 dark:border-rose-500/30 dark:text-rose-300"
              >
                {busy === "cancel" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Batalkan"}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void settleCash()}
              disabled={busy !== null}
              className="flex h-12 flex-[2] items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-bold text-white disabled:opacity-50"
            >
              {busy === "pay" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Bayar cash {formatIDR(order.balance_due || order.grand_total)}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

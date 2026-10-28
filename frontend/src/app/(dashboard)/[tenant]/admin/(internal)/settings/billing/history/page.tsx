"use client";

// Riwayat pembayaran langganan — mirror SubscriptionHistoryScreen mobile.
// Daftar order (GET /billing/orders); tiap baris → detail pembayaran.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronRight,
  CloudOff,
  QrCode,
  ReceiptText,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  type BillingOrder,
  formatOrderDate,
  orderIntervalLabel,
  orderMethodLabel,
  orderPlanLabel,
  orderStatus,
  orderStatusToneClass,
  parseBillingOrder,
} from "@/lib/billing-orders";

export default function BillingHistoryPage() {
  const [orders, setOrders] = useState<BillingOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/billing/orders", { params: { limit: 50 } });
      const rows = Array.isArray(res.data?.orders) ? res.data.orders : [];
      setOrders(rows.map(parseBillingOrder));
      setFailed(false);
    } catch {
      setFailed(true);
      toast.error("Gagal memuat riwayat pembayaran");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto max-w-xl px-1 pb-20">
      <div className="mb-3 flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" className="rounded-xl">
          <Link href="/admin/settings/billing" aria-label="Kembali">
            <ArrowLeft size={20} />
          </Link>
        </Button>
        <h1 className="text-lg font-extrabold tracking-tight text-slate-950 dark:text-white">
          Riwayat Pembayaran
        </h1>
      </div>

      <p className="mb-4 px-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
        Pantau pembayaran, pengajuan yang sedang diverifikasi, dan transaksi sebelumnya.
      </p>

      {loading && orders.length === 0 ? (
        <Card className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0f1117]">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </Card>
      ) : failed && orders.length === 0 ? (
        <Card className="rounded-2xl border border-slate-200 bg-white py-12 text-center dark:border-white/10 dark:bg-[#0f1117]">
          <CloudOff className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 text-sm font-bold text-slate-900 dark:text-white">Riwayat gagal dimuat</p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Periksa koneksi, lalu coba lagi.</p>
          <Button variant="ghost" onClick={() => void load()} className="mt-3 text-[var(--bookinaja-600)]">
            Coba lagi
          </Button>
        </Card>
      ) : orders.length === 0 ? (
        <Card className="rounded-2xl border border-slate-200 bg-white py-12 text-center dark:border-white/10 dark:bg-[#0f1117]">
          <ReceiptText className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 text-sm font-bold text-slate-900 dark:text-white">Belum ada pembayaran</p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Transaksi langganan akan muncul di sini.</p>
        </Card>
      ) : (
        <Card className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#0f1117]">
          {orders.map((order) => {
            const manual = order.paymentMethod === "manual_qris";
            const st = orderStatus(order.status);
            return (
              <Link
                key={order.id || order.orderId}
                href={`/admin/settings/billing/history/${encodeURIComponent(order.orderId)}`}
                className="flex items-start gap-3 p-3.5 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-300">
                  {manual ? <QrCode className="h-5 w-5" /> : <Wallet className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                      {orderPlanLabel(order.plan)} · {orderIntervalLabel(order.interval)}
                    </span>
                    <span className={cn("ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold", orderStatusToneClass[st.tone])}>
                      {st.label}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-400">
                    {orderMethodLabel(order)} · {formatOrderDate(order.createdAt)}
                  </div>
                  <div className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                    Rp{order.amount.toLocaleString("id-ID")}
                  </div>
                </div>
                <ChevronRight className="mt-2 h-5 w-5 shrink-0 text-slate-300 dark:text-slate-600" />
              </Link>
            );
          })}
        </Card>
      )}
    </div>
  );
}

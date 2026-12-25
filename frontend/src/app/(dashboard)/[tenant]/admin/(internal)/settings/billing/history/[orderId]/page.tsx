"use client";
/* eslint-disable @next/next/no-img-element */

// Detail pembayaran langganan - mirror SubscriptionPaymentDetailScreen mobile.
// Order di-resolve dari daftar (/billing/orders) karena tak ada endpoint single.
// Bisa batalkan pengajuan manual QRIS yang masih pending/menunggu verifikasi.
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  Maximize2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  type BillingOrder,
  canCancelOrder,
  formatOrderDate,
  orderIntervalLabel,
  orderMethodLabel,
  orderPlanLabel,
  orderStatus,
  orderStatusToneClass,
  parseBillingOrder,
} from "@/lib/billing-orders";

export default function BillingPaymentDetailPage() {
  const params = useParams();
  const router = useRouter();
  const orderId = decodeURIComponent(String(params.orderId || ""));

  const [order, setOrder] = useState<BillingOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [proofOpen, setProofOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/billing/orders", { params: { limit: 50 } });
      const rows = Array.isArray(res.data?.orders) ? res.data.orders : [];
      const found = rows.map(parseBillingOrder).find((o: BillingOrder) => o.orderId === orderId);
      if (found) {
        setOrder(found);
        setNotFound(false);
      } else {
        setNotFound(true);
      }
    } catch {
      toast.error("Gagal memuat detail pembayaran");
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCancel = async () => {
    if (!order) return;
    if (
      !(await confirmAction({ title: "Batalkan pembayaran?", description: "Pengajuan ini tidak bisa diverifikasi lagi. Bukti tetap tersimpan di riwayat.", cancelLabel: "Kembali", confirmLabel: "Ya, batalkan", destructive: true }))
    )
      return;
    setCancelling(true);
    try {
      await api.post(`/billing/subscription/${encodeURIComponent(order.orderId)}/cancel`, {});
      toast.success("Pembayaran dibatalkan");
      router.push("/admin/settings/billing/history");
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Gagal membatalkan pembayaran";
      toast.error(message);
    } finally {
      setCancelling(false);
    }
  };

  const st = order ? orderStatus(order.status) : null;

  return (
    <div className="mx-auto max-w-xl px-1 pb-20">
      <div className="mb-3 flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" className="rounded-xl">
          <Link href="/admin/settings/billing/history" aria-label="Kembali">
            <ArrowLeft size={20} />
          </Link>
        </Button>
        <h1 className="text-lg font-extrabold tracking-tight text-slate-950 dark:text-white">
          Detail Pembayaran
        </h1>
      </div>

      {loading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : notFound || !order || !st ? (
        <Card className="rounded-2xl border border-slate-200 bg-white py-12 text-center dark:border-white/10 dark:bg-[#0f1117]">
          <p className="text-sm font-bold text-slate-900 dark:text-white">Pembayaran tidak ditemukan</p>
          <Button asChild variant="ghost" className="mt-3 text-[var(--bookinaja-600)]">
            <Link href="/admin/settings/billing/history">Kembali ke riwayat</Link>
          </Button>
        </Card>
      ) : (
        <div className="space-y-3">
          <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0f1117]">
            <div className="flex items-start justify-between gap-3">
              <span className="text-lg font-extrabold text-slate-950 dark:text-white">
                {orderPlanLabel(order.plan)} · {orderIntervalLabel(order.interval)}
              </span>
              <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold", orderStatusToneClass[st.tone])}>
                {st.label}
              </span>
            </div>
            <div className="mt-2 text-2xl font-black tracking-tight text-slate-950 dark:text-white">
              Rp{order.amount.toLocaleString("id-ID")}
            </div>
            <div className="mt-3 space-y-1.5">
              <DetailRow label="Metode" value={orderMethodLabel(order)} />
              <DetailRow label="Tanggal" value={formatOrderDate(order.createdAt)} />
              <DetailRow label="ID transaksi" value={order.orderId} />
            </div>
          </Card>

          {order.status === "rejected" && order.reviewNote.trim() ? (
            <Card className="rounded-2xl border border-rose-200 bg-rose-50 p-4 dark:border-rose-500/20 dark:bg-rose-500/10">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-300" />
                <span className="text-sm font-bold text-rose-700 dark:text-rose-300">Alasan penolakan</span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{order.reviewNote}</p>
            </Card>
          ) : null}

          {order.payerNote.trim() ? (
            <Card className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f1117]">
              <p className="text-sm font-bold text-slate-900 dark:text-white">Catatan pembayaran</p>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">{order.payerNote}</p>
            </Card>
          ) : null}

          {order.proofUrl.trim() ? (
            <Card className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f1117]">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900 dark:text-white">Bukti pembayaran</span>
                <button
                  type="button"
                  onClick={() => setProofOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  Lihat penuh
                </button>
              </div>
              <button
                type="button"
                onClick={() => setProofOpen(true)}
                className="mt-2 block w-full overflow-hidden rounded-xl border border-slate-100 dark:border-white/10"
              >
                <img src={order.proofUrl} alt="Bukti pembayaran" className="max-h-60 w-full object-contain" />
              </button>
            </Card>
          ) : null}

          {canCancelOrder(order) ? (
            <Button
              variant="outline"
              onClick={handleCancel}
              disabled={cancelling}
              className="h-12 w-full rounded-xl border-rose-300 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-500/30 dark:text-rose-300 dark:hover:bg-rose-500/10"
            >
              {cancelling ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Membatalkan…
                </>
              ) : (
                <>
                  <X className="mr-2 h-4 w-4" /> Batalkan pembayaran
                </>
              )}
            </Button>
          ) : null}
        </div>
      )}

      {/* Lightbox bukti pembayaran */}
      {proofOpen && order?.proofUrl ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-5"
          onClick={() => setProofOpen(false)}
        >
          <button
            type="button"
            onClick={() => setProofOpen(false)}
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
            aria-label="Tutup"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={order.proofUrl}
            alt="Bukti pembayaran"
            className="max-h-full max-w-full object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      ) : null}
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="w-24 shrink-0 text-xs text-slate-400">{label}</span>
      <span className="min-w-0 flex-1 break-words text-xs font-medium text-slate-700 dark:text-slate-200">
        {value}
      </span>
    </div>
  );
}

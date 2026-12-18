"use client";

// Dialog refund pesanan - padanan sheet refund di app kasir
// (mobile/lib/widgets/order_refund_sheet.dart). Uang dikembalikan tenant
// sendiri (tunai/transfer); QRIS otomatis tak punya API refund, sistem hanya
// mencatat. `cancel` = sekaligus batalkan pesanan (wajib refund penuh).
// PIN manajer (order_refund) diminta otomatis oleh interceptor lib/api.ts.

import { useEffect, useState } from "react";
import { Banknote, Landmark, Loader2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const formatIDR = (n: number) => new Intl.NumberFormat("id-ID").format(Math.round(n || 0));

export function OrderRefundDialog({
  open,
  onOpenChange,
  order,
  cancel = false,
  initialAmount,
  initialReason,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: { id: string; order_number: string; paid_amount: number; payment_method?: string };
  cancel?: boolean;
  /** Nominal & alasan awal (mis. kelebihan bayar, item dikurangi). */
  initialAmount?: number;
  initialReason?: string;
  onDone: () => void;
}) {
  const max = Math.max(0, Math.round(Number(order.paid_amount || 0)));
  const [method, setMethod] = useState<"cash" | "transfer">("cash");
  const [amount, setAmount] = useState(String(max));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  // Reset tiap kali dibuka (nominal ikut sisa pembayaran terbaru).
  useEffect(() => {
    if (!open) return;
    setMethod("cash");
    setAmount(String(cancel ? max : Math.min(max, Math.max(0, Math.round(initialAmount ?? max)))));
    setReason(initialReason ?? "");
  }, [open, max, cancel, initialAmount, initialReason]);

  const n = Number(amount.replace(/\D/g, "")) || 0;
  const valid = n > 0 && n <= max && reason.trim().length > 0;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await api.post(`/sales-orders/${order.id}/refund`, {
        amount: n,
        method,
        reason: reason.trim(),
        cancel,
      });
      toast.success(cancel ? "Pesanan dibatalkan & refund dicatat" : `Refund Rp${formatIDR(n)} dicatat`);
      onOpenChange(false);
      onDone();
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error("Gagal mencatat refund", { description: msg });
    } finally {
      setBusy(false);
    }
  };

  const chip = (value: "cash" | "transfer", label: string, Icon: typeof Banknote) => (
    <button
      type="button"
      onClick={() => setMethod(value)}
      className={cn(
        "flex flex-1 items-center gap-2 rounded-xl border p-3 text-sm font-semibold transition",
        method === value
          ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
          : "border-slate-200 text-slate-700 hover:border-slate-300 dark:border-white/10 dark:text-slate-200",
      )}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="max-w-sm">
        <DialogTitle>{cancel ? "Batalkan & refund" : "Refund"}</DialogTitle>
        <DialogDescription>
          {order.order_number} · dibayar Rp{formatIDR(max)}
        </DialogDescription>

        <div className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900 dark:bg-amber-400/10 dark:text-amber-200">
          {cancel
            ? "Kembalikan seluruh pembayaran ke pelanggan, lalu pesanan dibatalkan. Uang dikembalikan langsung dari kasir - sistem hanya mencatat."
            : "Kembalikan uangnya langsung dari kasir (tunai atau transfer). Sistem hanya mencatat; pembayaran pesanan berkurang sebesar nominal ini."}
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Dikembalikan lewat</div>
          <div className="flex gap-2">
            {chip("cash", "Tunai", Banknote)}
            {chip("transfer", "Transfer", Landmark)}
          </div>
          <p className="text-xs text-slate-500">
            {method === "cash"
              ? "Uang diambil dari laci - tercatat sebagai refund tunai di shift yang sedang buka."
              : "Ditransfer dari rekening usaha - laci & shift tidak terpengaruh."}
          </p>
          {order.payment_method === "bookinaja_qris" ? (
            <p className="text-xs text-slate-500">Dana QRIS otomatis tetap masuk saldo & ikut dicairkan.</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300" htmlFor="refund-amount">
            Nominal
          </label>
          <div className="flex h-11 items-center rounded-xl border border-slate-200 px-3 dark:border-white/10">
            <span className="mr-1 text-sm text-slate-500">Rp</span>
            <input
              id="refund-amount"
              inputMode="numeric"
              value={amount}
              disabled={cancel}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
              className="h-full w-full bg-transparent text-sm outline-none disabled:opacity-70"
            />
          </div>
          {!cancel ? <p className="text-xs text-slate-500">Maksimal Rp{formatIDR(max)}</p> : null}
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300" htmlFor="refund-reason">
            Alasan
          </label>
          <input
            id="refund-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={cancel ? "Mis. menu habis, pelanggan batal" : "Mis. bayar dobel, item habis"}
            className="h-11 w-full rounded-xl border border-slate-200 bg-transparent px-3 text-sm outline-none focus:border-blue-500 dark:border-white/10"
          />
        </div>

        <button
          type="button"
          disabled={!valid || busy}
          onClick={() => void submit()}
          className={cn(
            "flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold text-white transition disabled:opacity-50",
            cancel ? "bg-rose-600 hover:bg-rose-700" : "bg-blue-600 hover:bg-blue-700",
          )}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {cancel ? `Batalkan & catat refund Rp${formatIDR(n)}` : `Catat refund Rp${formatIDR(n)}`}
        </button>
      </DialogContent>
    </Dialog>
  );
}

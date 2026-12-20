"use client";

import { useEffect, useState } from "react";
import { Banknote, Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type BookingRefundMethod = "transfer" | "cash";

/** Dialog "Tandai sudah direfund" booking (paritas booking_refund_sheet.dart).
 *  Bawaan Transfer (pelanggan booking biasanya tak di tempat); Tunai = uang
 *  keluar dari laci shift yang sedang buka. */
export function BookingRefundDialog({
  open,
  onOpenChange,
  paidAmount,
  saving,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  paidAmount: number;
  saving: boolean;
  onSubmit: (method: BookingRefundMethod, note: string) => void;
}) {
  const [method, setMethod] = useState<BookingRefundMethod>("transfer");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (open) {
      setMethod("transfer");
      setNote("");
    }
  }, [open]);

  const amount = new Intl.NumberFormat("id-ID").format(paidAmount);
  const chip = (value: BookingRefundMethod, label: string, Icon: typeof Banknote) => (
    <button
      type="button"
      onClick={() => setMethod(value)}
      className={cn(
        "flex flex-1 items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition",
        method === value
          ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
          : "border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200",
      )}
    >
      <Icon className="size-4" />
      {label}
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Tandai sudah direfund</DialogTitle>
          <DialogDescription>Dana dikembalikan penuh · Rp{amount}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <div className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">Dikembalikan lewat</div>
            <div className="flex gap-2">
              {chip("transfer", "Transfer", Landmark)}
              {chip("cash", "Tunai", Banknote)}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              {method === "cash"
                ? "Uang diambil dari laci - tercatat sebagai refund tunai di shift yang sedang buka."
                : "Ditransfer dari rekening usaha - laci & shift tidak terpengaruh."}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              Bila dibayar Bookinaja Pay, dananya tetap masuk saldo & ikut dicairkan.
            </p>
          </div>
          <div>
            <div className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">Catatan</div>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Mis. transfer ke BCA a.n. pelanggan"
            />
          </div>
          <Button className="w-full" disabled={saving} onClick={() => onSubmit(method, note.trim())}>
            Tandai refund Rp{amount}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

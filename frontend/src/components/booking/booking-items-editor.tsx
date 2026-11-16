"use client";

// Edit rincian booking selama BELUM LUNAS (sesi berjalan / selesai):
// - BookingItemAdder: "+ Tambah" Durasi / Add-on / Menu / Biaya lain.
//   Sesi berjalan → durasi memundurkan jam selesai; sesi selesai → hanya tagihan.
// - ReduceItemButton: kurangi 1 unit / hapus baris (PIN manajer bila aktif,
//   ditangani interceptor api). Server menolak bila total < yang sudah dibayar.

import { useState } from "react";
import { Clock3, Loader2, Minus, PenLine, PlusCircle, UtensilsCrossed } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Pick = { id: string; name: string; price: number };
type Kind = "package" | "addon" | "fnb" | "custom";

const idr = (n: number) => new Intl.NumberFormat("id-ID").format(n);
const errMsg = (e: unknown, fb: string) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fb;

export function BookingItemAdder({
  bookingId,
  sessionActive,
  packages,
  addons,
  menu,
  onChanged,
}: {
  bookingId: string;
  sessionActive: boolean;
  packages: Pick[];
  addons: Pick[];
  menu: Pick[];
  onChanged: () => void | Promise<void>;
}) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [picked, setPicked] = useState("");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  const open = (k: Kind) => {
    setKind(k);
    setPicked("");
    setLabel("");
    setAmount("");
  };
  const list = kind === "package" ? packages : kind === "addon" ? addons : kind === "fnb" ? menu : [];
  const amountNum = Number(amount.replace(/\D/g, "")) || 0;
  const valid = kind === "custom" ? label.trim() !== "" && amountNum > 0 : picked !== "";

  const submit = async () => {
    if (!kind || !valid) return;
    setSaving(true);
    try {
      await api.post(`/bookings/${bookingId}/items`, {
        kind,
        ...(kind === "custom" ? { label: label.trim(), amount: amountNum } : { item_id: picked, qty: 1 }),
      });
      toast.success("Ditambahkan ke tagihan");
      setKind(null);
      await onChanged();
    } catch (e) {
      toast.error(errMsg(e, "Gagal menambah item"));
    } finally {
      setSaving(false);
    }
  };

  const actions: { k: Kind; label: string; icon: typeof Clock3; show: boolean }[] = [
    { k: "package", label: "Durasi", icon: Clock3, show: packages.length > 0 },
    { k: "addon", label: "Add-on", icon: PlusCircle, show: addons.length > 0 },
    { k: "fnb", label: "Menu", icon: UtensilsCrossed, show: menu.length > 0 },
    { k: "custom", label: "Biaya lain", icon: PenLine, show: true },
  ];
  const shown = actions.filter((a) => a.show);

  return (
    <>
      <div className="space-y-2">
        <div
          className="grid gap-2"
          style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}
        >
          {shown.map(({ k, label: l, icon: Icon }) => (
            <button
              key={k}
              type="button"
              onClick={() => open(k)}
              className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white px-2 py-2.5 text-xs font-semibold text-slate-700 transition hover:border-[var(--bookinaja-400)] hover:bg-[var(--bookinaja-50)] dark:border-white/15 dark:bg-white/5 dark:text-slate-200"
            >
              <Icon className="h-4 w-4 text-[var(--bookinaja-600)]" />+ {l}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {sessionActive
            ? "Bisa diubah sampai lunas. Tambah durasi memundurkan jam selesai."
            : "Sesi selesai — tambahan hanya menambah tagihan, jadwal tidak berubah. Terkunci setelah lunas."}
        </p>
      </div>

      <Dialog open={kind !== null} onOpenChange={(v) => !v && setKind(null)}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {kind === "package"
                ? "Tambah durasi"
                : kind === "addon"
                  ? "Tambah add-on"
                  : kind === "fnb"
                    ? "Tambah menu"
                    : "Biaya lain"}
            </DialogTitle>
            <DialogDescription>
              {kind === "custom"
                ? "Biaya on the spot di luar katalog, mis. grup atau properti tambahan."
                : kind === "package" && sessionActive
                  ? "Jam selesai sesi ikut mundur sesuai durasi paket."
                  : "Ditambahkan ke tagihan booking ini."}
            </DialogDescription>
          </DialogHeader>

          {kind === "custom" ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Nama biaya</label>
                <Input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="mis. Grup 5 orang" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Nominal (Rp)</label>
                <Input
                  inputMode="numeric"
                  value={amount ? idr(amountNum) : ""}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0"
                />
              </div>
            </div>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {list.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPicked(p.id)}
                  className={cn(
                    "flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left text-sm transition",
                    picked === p.id
                      ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-50)] dark:bg-white/5"
                      : "border-slate-200 hover:border-slate-300 dark:border-white/10",
                  )}
                >
                  <span className="font-semibold text-slate-900 dark:text-white">{p.name}</span>
                  <span className="text-slate-600 dark:text-slate-300">Rp{idr(p.price)}</span>
                </button>
              ))}
            </div>
          )}

          <Button className="w-full" disabled={!valid || saving} onClick={submit}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Tambahkan ke tagihan
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Tombol "−": kurangi 1 unit (hapus baris bila tinggal 1). kind: option | order. */
export function ReduceItemButton({
  bookingId,
  kind,
  itemId,
  name,
  unitPrice,
  onChanged,
}: {
  bookingId: string;
  kind: "option" | "order";
  itemId?: string;
  name?: string;
  unitPrice: number;
  onChanged: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!itemId) return null;
  const run = async () => {
    setBusy(true);
    try {
      await api.delete(`/bookings/${bookingId}/items/${kind}/${itemId}`);
      toast.success("Item dikurangi");
      setOpen(false);
      await onChanged();
    } catch (e) {
      toast.error(errMsg(e, "Gagal mengurangi item"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        aria-label={`Kurangi ${name}`}
        title="Kurangi 1"
        disabled={busy}
        onClick={() => setOpen(true)}
        className="ml-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-500 transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:border-white/15 dark:hover:bg-red-500/10"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Minus className="h-3.5 w-3.5" />}
      </button>
      <AlertDialog open={open} onOpenChange={(v) => !busy && setOpen(v)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Kurangi item?</AlertDialogTitle>
            <AlertDialogDescription>
              1 {name || "item"} (Rp{idr(unitPrice)}) dikurangi dari tagihan. Perubahan tercatat di timeline.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void run();
              }}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Kurangi
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

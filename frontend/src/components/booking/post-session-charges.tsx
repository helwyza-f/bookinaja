"use client";

// Tambahan tagihan SETELAH sesi selesai (sebelum lunas): durasi (paket),
// add-on, atau biaya lain bebas. Hanya menambah tagihan — jadwal tidak
// berubah. Hapus tambahan memakai PIN manajer bila tenant mengaktifkannya
// (ditangani interceptor api). Booking lunas = terkunci.

import { useState } from "react";
import { Clock3, Loader2, PenLine, Plus, PlusCircle, X } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type PostSessionOption = {
  id?: string;
  item_name?: string;
  price_at_booking?: number;
};

type Pick = { id: string; name: string; price: number };
type Kind = "package" | "addon" | "custom";

const idr = (n: number) => new Intl.NumberFormat("id-ID").format(n);
const errMsg = (e: unknown, fb: string) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fb;

export function PostSessionCharges({
  bookingId,
  items,
  packages,
  addons,
  canEdit,
  onChanged,
}: {
  bookingId: string;
  /** Baris booking_options dgn post_session = true. */
  items: PostSessionOption[];
  packages: Pick[];
  addons: Pick[];
  /** Sesi selesai & belum lunas (allowed_actions.post_session_charge). */
  canEdit: boolean;
  onChanged: () => void | Promise<void>;
}) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [picked, setPicked] = useState<string>("");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  if (!canEdit && items.length === 0) return null;

  const open = (k: Kind) => {
    setKind(k);
    setPicked("");
    setLabel("");
    setAmount("");
  };

  const list = kind === "package" ? packages : kind === "addon" ? addons : [];
  const amountNum = Number(amount.replace(/\D/g, "")) || 0;
  const valid = kind === "custom" ? label.trim() !== "" && amountNum > 0 : picked !== "";

  const submit = async () => {
    if (!kind || !valid) return;
    setSaving(true);
    try {
      await api.post(`/bookings/${bookingId}/post-session-charges`, {
        kind,
        ...(kind === "custom" ? { label: label.trim(), amount: amountNum } : { item_id: picked }),
      });
      toast.success("Tambahan dicatat ke tagihan");
      setKind(null);
      await onChanged();
    } catch (e) {
      toast.error(errMsg(e, "Gagal menambah tagihan"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (it: PostSessionOption) => {
    if (!it.id) return;
    if (!window.confirm(`Hapus ${it.item_name} Rp${idr(Number(it.price_at_booking || 0))} dari tagihan?`)) return;
    setRemoving(it.id);
    try {
      await api.delete(`/bookings/${bookingId}/post-session-charges/${it.id}`);
      toast.success("Tambahan dihapus");
      await onChanged();
    } catch (e) {
      toast.error(errMsg(e, "Gagal menghapus tambahan"));
    } finally {
      setRemoving(null);
    }
  };

  const actions: { k: Kind; label: string; icon: typeof Clock3; show: boolean }[] = [
    { k: "package", label: "Durasi", icon: Clock3, show: packages.length > 0 },
    { k: "addon", label: "Add-on", icon: PlusCircle, show: addons.length > 0 },
    { k: "custom", label: "Biaya lain", icon: PenLine, show: true },
  ];

  return (
    <Card className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-400">Tambahan setelah sesi</p>
        {canEdit ? (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Lupa diinput saat sesi? Tambahkan sebelum dilunasi. Jadwal tidak berubah.
          </p>
        ) : (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Terkunci — booking sudah lunas.</p>
        )}
      </div>

      {canEdit ? (
        <div className="grid grid-cols-3 gap-2">
          {actions
            .filter((a) => a.show)
            .map(({ k, label: l, icon: Icon }) => (
              <button
                key={k}
                type="button"
                onClick={() => open(k)}
                className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2 py-3 text-xs font-semibold text-slate-700 transition hover:border-[var(--bookinaja-300)] hover:bg-[var(--bookinaja-50)] dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
              >
                <Icon className="h-4 w-4 text-[var(--bookinaja-600)]" />
                {l}
              </button>
            ))}
        </div>
      ) : null}

      {items.length > 0 ? (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-white/10 dark:border-white/10">
          {items.map((it) => (
            <li key={it.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <Plus className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="min-w-0 flex-1 truncate font-medium text-slate-900 dark:text-white">{it.item_name}</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                Rp{idr(Number(it.price_at_booking || 0))}
              </span>
              {canEdit ? (
                <button
                  type="button"
                  aria-label={`Hapus ${it.item_name}`}
                  disabled={removing === it.id}
                  onClick={() => remove(it)}
                  className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-500/10"
                >
                  {removing === it.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <Dialog open={kind !== null} onOpenChange={(v) => !v && setKind(null)}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {kind === "package" ? "Tambah durasi" : kind === "addon" ? "Tambah add-on" : "Biaya lain"}
            </DialogTitle>
            <DialogDescription>
              {kind === "custom"
                ? "Biaya on the spot di luar katalog, mis. grup atau properti tambahan."
                : "Hanya menambah tagihan — jadwal booking tidak berubah."}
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
    </Card>
  );
}

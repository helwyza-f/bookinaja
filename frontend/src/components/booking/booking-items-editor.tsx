"use client";

// Edit rincian booking selama BELUM LUNAS (sesi berjalan / selesai):
// - BookingItemAdder: "+ Tambah" Durasi / Add-on / Menu / Biaya lain.
//   Sesi berjalan → durasi memundurkan jam selesai; sesi selesai → hanya tagihan.
// - ReduceItemButton: kurangi 1 unit / hapus baris (PIN manajer bila aktif,
//   ditangani interceptor api). Server menolak bila total < yang sudah dibayar.

import { CatalogCard, catalogGridClass, rawStock } from "@/components/pos/catalog-card";
import { useState } from "react";
import { Clock3, Loader2, Minus, PenLine, PlusCircle, Repeat, UtensilsCrossed } from "lucide-react";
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

type Pick = {
  id: string;
  name: string;
  price: number;
  /** Alasan paket tak bisa dipilih (aturan jam/hari); kosong = boleh. */
  disabledReason?: string;
  /** Data /fnb mentah (gambar & stok) utk kartu katalog menu. */
  raw?: Record<string, unknown>;
};

/** Aturan paket (dari resource_extend_options). */
export type PackageRule = {
  id: string;
  name: string;
  price: number;
  unit_duration?: number;
  time_from?: string;
  time_to?: string;
  days?: number[];
};

const DAY = ["", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

function clockMin(v?: string) {
  if (!v) return null;
  if (v === "24:00") return 1440;
  const [h, m] = v.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

/** Menit-dalam-hari & hari ISO (1=Sen) di zona waktu tenant. */
function localClock(iso: string, tz?: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz || "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday")) + 1;
  return { min: Number(get("hour")) * 60 + Number(get("minute")), weekday: wd || 1 };
}

/**
 * Cek paket untuk jendela [fromIso, fromIso + units × durasi] - selaras
 * validatePackageTimeWindow/DayWindow di backend. "" = boleh.
 */
export function packageRuleReason(p: PackageRule, fromIso: string | undefined, units: number, tz?: string) {
  if (!fromIso) return "";
  const at = localClock(fromIso, tz);
  if (!at) return "";
  if (p.days && p.days.length > 0 && !p.days.includes(at.weekday)) {
    return `Hanya ${p.days.map((d) => DAY[d]).join(", ")}`;
  }
  const from = clockMin(p.time_from);
  const to = clockMin(p.time_to);
  if (from == null || to == null || from >= to) return "";
  const end = at.min + Math.max(units, 1) * Math.max(Number(p.unit_duration || 60), 1);
  if (at.min < from || end > to) return `Hanya ${p.time_from}–${p.time_to}`;
  return "";
}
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
  // Menu (fnb): multi-pilih dgn qty spt katalog kasir.
  const [fnbQty, setFnbQty] = useState<Record<string, number>>({});
  const fnbCount = Object.values(fnbQty).reduce((a, n) => a + n, 0);
  const bumpFnb = (id: string, d: number) =>
    setFnbQty((cur) => {
      const n = Math.max(0, (cur[id] || 0) + d);
      const next = { ...cur };
      if (n === 0) delete next[id];
      else next[id] = n;
      return next;
    });

  const open = (k: Kind) => {
    setKind(k);
    setFnbQty({});
    setPicked("");
    setLabel("");
    setAmount("");
  };
  const list = kind === "package" ? packages : kind === "addon" ? addons : kind === "fnb" ? menu : [];
  const amountNum = Number(amount.replace(/\D/g, "")) || 0;
  const valid =
    kind === "custom" ? label.trim() !== "" && amountNum > 0 : kind === "fnb" ? fnbCount > 0 : picked !== "";

  const submit = async () => {
    if (!kind || !valid) return;
    setSaving(true);
    try {
      if (kind === "fnb") {
        for (const [id, qty] of Object.entries(fnbQty)) {
          await api.post(`/bookings/${bookingId}/items`, { kind, item_id: id, qty });
        }
        toast.success("Ditambahkan ke tagihan");
        setKind(null);
        await onChanged();
        return;
      }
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
      {/* Satu tap → dialog item. Grid 2 kolom (4 di layar lebar), paritas mobile. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {shown.map(({ k, label: l, icon: Icon }) => (
          <button
            key={k}
            type="button"
            onClick={() => open(k)}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 text-sm font-medium text-[var(--bookinaja-600)] transition hover:border-[var(--bookinaja-300)] hover:bg-[var(--bookinaja-50)] dark:border-white/15 dark:bg-white/5 dark:text-[var(--bookinaja-300)]"
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{l}</span>
          </button>
        ))}
      </div>

      <Dialog open={kind !== null} onOpenChange={(v) => !v && setKind(null)}>
        <DialogContent className={cn("rounded-2xl", kind === "fnb" ? "sm:max-w-3xl" : "sm:max-w-md")}>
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
          ) : kind === "fnb" ? (
            <div className={cn(catalogGridClass, "max-h-[60vh] overflow-y-auto p-0.5")}>
              {list.map((p) => {
                const st = p.raw ? rawStock(p.raw) : { status: "untracked" as const, label: "" };
                const qty = fnbQty[p.id] || 0;
                return (
                  <CatalogCard
                    key={p.id}
                    name={p.name}
                    priceLabel={`Rp${idr(p.price)}`}
                    imageUrl={p.raw?.image_url ? String(p.raw.image_url) : undefined}
                    stock={st.status}
                    stockLabel={st.label}
                    disabled={st.status === "out" && qty === 0}
                    qty={qty}
                    onAdd={() => bumpFnb(p.id, 1)}
                    onDec={() => bumpFnb(p.id, -1)}
                  />
                );
              })}
            </div>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {list.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={Boolean(p.disabledReason)}
                  onClick={() => setPicked(p.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-50",
                    picked === p.id
                      ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-50)] dark:bg-white/5"
                      : "border-slate-200 hover:border-slate-300 dark:border-white/10",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block font-semibold text-slate-900 dark:text-white">{p.name}</span>
                    {p.disabledReason ? (
                      <span className="block text-xs text-amber-600">{p.disabledReason}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-slate-600 dark:text-slate-300">Rp{idr(p.price)}</span>
                </button>
              ))}
            </div>
          )}

          <Button className="w-full" disabled={!valid || saving} onClick={submit}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {kind === "fnb" && fnbCount > 0 ? `Tambahkan ${fnbCount} item ke tagihan` : "Tambahkan ke tagihan"}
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
  open: openProp,
  onOpenChange,
}: {
  bookingId: string;
  kind: "option" | "order";
  itemId?: string;
  name?: string;
  unitPrice: number;
  onChanged: () => void | Promise<void>;
  /** Mode terkontrol (dibuka dari sheet aksi baris) - tanpa tombol pemicu. */
  open?: boolean;
  onOpenChange?: (v: boolean) => void;
}) {
  const [openState, setOpenState] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : openState;
  const setOpen = (v: boolean) => (controlled ? onOpenChange?.(v) : setOpenState(v));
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
      {controlled ? null : <button
        type="button"
        aria-label={`Kurangi ${name}`}
        title="Kurangi 1"
        disabled={busy}
        onClick={() => setOpen(true)}
        className="ml-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-500 transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:border-white/15 dark:hover:bg-red-500/10"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Minus className="h-3.5 w-3.5" />}
      </button>}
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

/** Tombol "Ganti" di paket awal: pilih paket lain (aturan jam/hari dicek). */
export function SwapPackageButton({
  bookingId,
  optionId,
  currentItemId,
  currentName,
  units,
  startIso,
  tz,
  sessionActive,
  packages,
  onChanged,
  open: openProp,
  onOpenChange,
}: {
  bookingId: string;
  optionId?: string;
  currentItemId?: string | null;
  currentName?: string;
  units: number;
  startIso?: string;
  tz?: string;
  sessionActive: boolean;
  packages: PackageRule[];
  onChanged: () => void | Promise<void>;
  open?: boolean;
  onOpenChange?: (v: boolean) => void;
}) {
  const [openState, setOpenState] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : openState;
  const setOpen = (v: boolean) => (controlled ? onOpenChange?.(v) : setOpenState(v));
  const [picked, setPicked] = useState("");
  const [saving, setSaving] = useState(false);
  if (!optionId) return null;
  const options = packages.filter((p) => p.id !== currentItemId);
  if (options.length === 0) return null;

  const submit = async () => {
    if (!picked) return;
    setSaving(true);
    try {
      await api.put(`/bookings/${bookingId}/package-swap/${optionId}`, { item_id: picked });
      toast.success("Paket diganti");
      setOpen(false);
      await onChanged();
    } catch (e) {
      toast.error(errMsg(e, "Gagal mengganti paket"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {controlled ? null : <button
        type="button"
        onClick={() => {
          setPicked("");
          setOpen(true);
        }}
        className="ml-2 inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 transition hover:border-[var(--bookinaja-400)] hover:text-[var(--bookinaja-700)] dark:border-white/15 dark:text-slate-300"
      >
        <Repeat className="h-3.5 w-3.5" /> Ganti
      </button>}
      <Dialog open={open} onOpenChange={(v) => !saving && setOpen(v)}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ganti paket</DialogTitle>
            <DialogDescription>
              {currentName} ({units} unit) diganti paket lain.{" "}
              {sessionActive
                ? "Jam selesai dihitung ulang dari jam mulai."
                : "Sesi sudah selesai, hanya harga yang berubah."}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {options.map((p) => {
              const reason = packageRuleReason(p, startIso, units, tz);
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={Boolean(reason)}
                  onClick={() => setPicked(p.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-50",
                    picked === p.id
                      ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-50)] dark:bg-white/5"
                      : "border-slate-200 hover:border-slate-300 dark:border-white/10",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block font-semibold text-slate-900 dark:text-white">{p.name}</span>
                    {reason ? <span className="block text-xs text-amber-600">{reason}</span> : null}
                  </span>
                  <span className="shrink-0 text-slate-600 dark:text-slate-300">
                    Rp{idr(Number(p.price || 0) * Math.max(units, 1))}
                  </span>
                </button>
              );
            })}
          </div>
          <Button className="w-full" disabled={!picked || saving} onClick={submit}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Ganti paket
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

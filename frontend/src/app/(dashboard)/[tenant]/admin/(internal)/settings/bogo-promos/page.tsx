"use client";

// Promo BOGO (beli 1 gratis 1 lintas-booking) - Jalur A. Booking tetap 1
// lapangan/1 transaksi; sistem memasangkan booking customer yang sama pada
// jam & durasi yang sama di dalam window promo, lalu menggratiskan tiap
// (buy+get) lapangan sebanyak `get`. Kontrak: GET/POST /admin/bogo-promos,
// PUT/DELETE /admin/bogo-promos/:id. Gated Pro (pricing_rules_flexible).

import { confirmAction } from "@/components/ui/confirm-dialog";
import { useEffect, useMemo, useState } from "react";
import { Plus, Gift, Trash2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { analyzeTenantFeatureAccess, type TenantFeatureKey } from "@/lib/plan-access";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";
import { TimePickerField } from "@/components/bk/time-picker-field";

type BogoPromo = {
  id: string;
  name: string;
  active: boolean;
  priority: number;
  days: number[]; // 0=Min..6=Sab; kosong = setiap hari
  start_minute: number;
  end_minute: number;
  buy_qty: number;
  get_qty: number;
};

const FEATURE: TenantFeatureKey[] = ["pricing_rules_flexible"];

const DAY_CHIPS: { label: string; value: number }[] = [
  { label: "Sen", value: 1 },
  { label: "Sel", value: 2 },
  { label: "Rab", value: 3 },
  { label: "Kam", value: 4 },
  { label: "Jum", value: 5 },
  { label: "Sab", value: 6 },
  { label: "Min", value: 0 },
];
const DAY_NAMES = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

const hhmm = (m: number) =>
  `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

const toMinutes = (value: string, isEnd = false) => {
  const [h, mm] = value.split(":").map((x) => Number(x) || 0);
  const m = h * 60 + mm;
  return isEnd && m === 0 ? 1440 : m;
};

const scheduleLabel = (p: BogoPromo) => {
  const d = p.days.length
    ? [...p.days].sort((a, b) => a - b).map((e) => DAY_NAMES[e % 7]).join(", ")
    : "Setiap hari";
  const whole = p.start_minute === 0 && p.end_minute >= 1440;
  const time = whole
    ? "sepanjang hari"
    : `${hhmm(p.start_minute)}–${hhmm(p.end_minute)}${p.end_minute < p.start_minute ? " (+1 hari)" : ""}`;
  return `${d} · ${time}`;
};

const bogoLabel = (p: BogoPromo) =>
  p.buy_qty === 1 && p.get_qty === 1
    ? "Beli 1 gratis 1"
    : `Beli ${p.buy_qty} gratis ${p.get_qty}`;

export default function BogoPromosPage() {
  const { user } = useAdminSession();
  const planGate = useMemo(
    () => analyzeTenantFeatureAccess(user || {}, { anyFeatures: FEATURE }),
    [user],
  );
  const featureLocked = planGate.state !== "available";

  const [promos, setPromos] = useState<BogoPromo[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BogoPromo | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      if (featureLocked) {
        setPromos([]);
        return;
      }
      const res = await api.get("/admin/bogo-promos");
      setPromos(res.data?.items || []);
    } catch {
      toast.error("Gagal memuat promo BOGO");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [featureLocked]);

  const toggleActive = async (p: BogoPromo) => {
    try {
      await api.put(`/admin/bogo-promos/${p.id}`, { ...p, active: !p.active });
      setPromos((cur) =>
        cur.map((x) => (x.id === p.id ? { ...x, active: !x.active } : x)),
      );
    } catch {
      toast.error("Gagal memperbarui");
    }
  };

  const deletePromo = async (p: BogoPromo) => {
    if (!(await confirmAction({ title: `Hapus promo "${p.name}"?`, description: "Transaksi lama tetap tersimpan.", confirmLabel: "Hapus", destructive: true })))
      return;
    try {
      await api.delete(`/admin/bogo-promos/${p.id}`);
      setPromos((cur) => cur.filter((x) => x.id !== p.id));
      toast.success("Promo dihapus.");
    } catch {
      toast.error("Gagal menghapus promo");
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-16">
      <PlanFeatureCallout
        input={user || {}}
        title="Promo BOGO"
        description="Beli 1 lapangan gratis 1 di jam yang sama. Aktif mulai paket Pro."
        requirement={{ anyFeatures: FEATURE }}
      />

      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
            Promo BOGO
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Beli 1 gratis 1 untuk lapangan di jam yang sama.
          </p>
        </div>
        <Button
          disabled={featureLocked}
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
          className="shrink-0"
        >
          <Plus className="mr-1.5 h-4 w-4" />
          Tambah promo
        </Button>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
        Gratisnya dihitung antar-booking pelanggan yang sama: lapangan ke-2 di
        jam & durasi yang sama (pakai nomor HP yang sama) menjadi gratis.
      </div>

      {loading ? (
        <div className="space-y-2.5">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5"
            />
          ))}
        </div>
      ) : promos.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 py-14 text-center dark:border-white/15">
          <Gift className="h-11 w-11 text-slate-400" />
          <div>
            <div className="text-base font-bold text-slate-900 dark:text-white">
              Belum ada promo
            </div>
            <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500 dark:text-slate-400">
              Buat promo beli 1 gratis 1 untuk window jam tertentu.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {promos.map((p) => (
            <div
              key={p.id}
              className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]"
            >
              <button
                type="button"
                onClick={() => {
                  setEditing(p);
                  setFormOpen(true);
                }}
                className="min-w-0 flex-1 text-left"
              >
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-bold text-slate-950 dark:text-white">
                    {p.name}
                  </span>
                  <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                    {bogoLabel(p)}
                  </span>
                </div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {scheduleLabel(p)}
                </div>
                <div className="text-xs text-slate-400">
                  Prioritas {p.priority}
                </div>
              </button>
              <Switch
                checked={p.active}
                onCheckedChange={(checked) => {
                  if (checked !== p.active) void toggleActive(p);
                }}
              />
              <button
                type="button"
                title="Hapus promo"
                onClick={() => void deletePromo(p)}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <PromoFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        existing={editing}
        onSaved={() => {
          setFormOpen(false);
          void load();
        }}
      />
    </div>
  );
}

function PromoFormDialog({
  open,
  onOpenChange,
  existing,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  existing: BogoPromo | null;
  onSaved: () => void;
}) {
  const isEdit = Boolean(existing);
  const [name, setName] = useState("");
  const [priority, setPriority] = useState("0");
  const [buyQty, setBuyQty] = useState("1");
  const [getQty, setGetQty] = useState("1");
  const [days, setDays] = useState<Set<number>>(new Set());
  const [startTime, setStartTime] = useState("16:00");
  const [endTime, setEndTime] = useState("19:00");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const e = existing;
    setName(e?.name ?? "");
    setPriority(String(e?.priority ?? 0));
    setBuyQty(String(e?.buy_qty ?? 1));
    setGetQty(String(e?.get_qty ?? 1));
    setDays(new Set(e?.days ?? []));
    setStartTime(hhmm(e?.start_minute ?? 16 * 60));
    setEndTime(hhmm(e?.end_minute ?? 19 * 60));
  }, [open, existing]);

  const save = async () => {
    const trimmed = name.trim();
    const p = Number.parseInt(priority.trim(), 10);
    const buy = Number.parseInt(buyQty.trim(), 10);
    const get = Number.parseInt(getQty.trim(), 10);
    const startMinute = toMinutes(startTime);
    const endMinute = toMinutes(endTime, true);
    if (!trimmed) return toast.warning("Nama wajib diisi");
    if (Number.isNaN(p)) return toast.warning("Prioritas harus berupa angka bulat");
    if (!(buy >= 1) || !(get >= 1))
      return toast.warning("Beli & gratis minimal 1");
    if (endMinute === startMinute)
      return toast.warning("Jam mulai dan selesai tidak boleh sama");

    const payload = {
      name: trimmed,
      active: existing?.active ?? true,
      priority: p,
      days: [...days].sort((a, b) => a - b),
      start_minute: startMinute,
      end_minute: endMinute,
      buy_qty: buy,
      get_qty: get,
    };
    setSaving(true);
    try {
      if (isEdit && existing) {
        await api.put(`/admin/bogo-promos/${existing.id}`, payload);
      } else {
        await api.post("/admin/bogo-promos", payload);
      }
      toast.success(isEdit ? "Perubahan disimpan." : "Promo dibuat.");
      onSaved();
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Gagal menyimpan";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Ubah promo" : "Promo baru"}</DialogTitle>
          <DialogDescription>
            Beli 1 gratis 1 untuk lapangan di jam & durasi yang sama.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <div className="space-y-1.5">
            <Label>Nama promo</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="mis. BOGO sore"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Beli (lapangan)</Label>
              <Input
                type="number"
                min={1}
                value={buyQty}
                onChange={(e) => setBuyQty(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Gratis (lapangan)</Label>
              <Input
                type="number"
                min={1}
                value={getQty}
                onChange={(e) => setGetQty(e.target.value)}
              />
            </div>
          </div>
          <p className="-mt-3 text-xs text-slate-500 dark:text-slate-400">
            Default beli 1 gratis 1: lapangan ke-2 di jam sama gratis.
          </p>

          <div className="space-y-1.5">
            <Label>Prioritas</Label>
            <Input
              type="number"
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              placeholder="mis. 0"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Hari berlaku</Label>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tak dipilih = setiap hari.
            </p>
            <div className="mt-1 flex flex-wrap gap-2">
              {DAY_CHIPS.map((d) => {
                const on = days.has(d.value);
                return (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() =>
                      setDays((cur) => {
                        const next = new Set(cur);
                        if (next.has(d.value)) next.delete(d.value);
                        else next.add(d.value);
                        return next;
                      })
                    }
                    className={cn(
                      "w-12 rounded-lg border py-2 text-center text-sm font-bold transition",
                      on
                        ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-500)] text-white"
                        : "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300",
                    )}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Jam berlaku</Label>
            <div className="flex gap-2">
              <div className="flex-1 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">Mulai</span>
                <TimePickerField
                  value={startTime}
                  onChange={(v) => setStartTime(v)}
                />
              </div>
              <div className="flex-1 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">Selesai</span>
                <TimePickerField
                  value={endTime}
                  onChange={(v) => setEndTime(v)}
                />
              </div>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Batal
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? "Menyimpan…" : isEdit ? "Simpan perubahan" : "Buat promo"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

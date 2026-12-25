"use client";

// Aturan harga fleksibel (Pro: pricing_rules_flexible) - paritas dengan
// mobile `pricing_rules_screen.dart`. Happy hour / peak berbasis hari + jam,
// cakupan semua/per-unit, efek persen/nominal, prioritas, aktif/nonaktif.
// Kontrak: GET/POST /admin/pricing-rules, PUT/DELETE /admin/pricing-rules/:id.

import { confirmAction } from "@/components/ui/confirm-dialog";
import { useEffect, useMemo, useState } from "react";
import { Plus, Clock, Trash2, Pencil } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { analyzeTenantFeatureAccess, type TenantFeatureKey } from "@/lib/plan-access";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";
import { TimePickerField } from "@/components/bk/time-picker-field";

type PricingRule = {
  id: string;
  name: string;
  active: boolean;
  priority: number;
  scope: "all" | "resource";
  resource_id?: string | null;
  days: number[]; // 0=Min..6=Sab; kosong = setiap hari
  start_minute: number; // 0..1440
  end_minute: number;
  effect_type: "percent" | "amount";
  effect_value: number; // + naik, - turun
  audience?: "all" | "member"; // 'member' = hanya untuk anggota tenant
};

type ResourceItem = { id: string; name: string; status?: string };

const PRICING_FEATURE: TenantFeatureKey[] = ["pricing_rules_flexible"];

// Chip hari mengikuti mobile: tampil Sen..Min, nilai simpan 0=Min..6=Sab.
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

// "00:00" pada jam selesai berarti akhir hari (1440), selaras mobile.
const toMinutes = (value: string, isEnd = false) => {
  const [h, mm] = value.split(":").map((x) => Number(x) || 0);
  const m = h * 60 + mm;
  return isEnd && m === 0 ? 1440 : m;
};

const effectLabel = (r: PricingRule) => {
  const sign = r.effect_value < 0 ? "-" : "+";
  const v = Math.abs(r.effect_value);
  return r.effect_type === "amount"
    ? `${sign}Rp${new Intl.NumberFormat("id-ID").format(v)}`
    : `${sign}${Number.isInteger(v) ? v : v.toFixed(1)}%`;
};

const scheduleLabel = (r: PricingRule) => {
  const d = r.days.length
    ? [...r.days].sort((a, b) => a - b).map((e) => DAY_NAMES[e % 7]).join(", ")
    : "Setiap hari";
  const whole = r.start_minute === 0 && r.end_minute >= 1440;
  const time = whole
    ? "sepanjang hari"
    : `${hhmm(r.start_minute)}–${hhmm(r.end_minute)}${r.end_minute < r.start_minute ? " (+1 hari)" : ""}`;
  return `${d} · ${time}`;
};

export default function PricingRulesPage() {
  const { user } = useAdminSession();
  const planGate = useMemo(
    () => analyzeTenantFeatureAccess(user || {}, { anyFeatures: PRICING_FEATURE }),
    [user],
  );
  const featureLocked = planGate.state !== "available";

  const [rules, setRules] = useState<PricingRule[]>([]);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PricingRule | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      if (featureLocked) {
        setRules([]);
        return;
      }
      const [rulesRes, resourceRes] = await Promise.all([
        api.get("/admin/pricing-rules"),
        api.get("/admin/resources/list"),
      ]);
      setRules(rulesRes.data?.items || []);
      const items = Array.isArray(resourceRes.data?.items)
        ? resourceRes.data.items
        : Array.isArray(resourceRes.data)
          ? resourceRes.data
          : [];
      setResources(
        (items as ResourceItem[]).filter((r) => r.status !== "deleted"),
      );
    } catch {
      toast.error("Gagal memuat aturan harga");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [featureLocked]);

  const toggleActive = async (r: PricingRule) => {
    try {
      await api.put(`/admin/pricing-rules/${r.id}`, {
        name: r.name,
        active: !r.active,
        priority: r.priority,
        scope: r.scope,
        resource_id: r.scope === "resource" ? r.resource_id : null,
        days: r.days,
        start_minute: r.start_minute,
        end_minute: r.end_minute,
        effect_type: r.effect_type,
        effect_value: r.effect_value,
        audience: r.audience ?? "all",
      });
      setRules((cur) =>
        cur.map((x) => (x.id === r.id ? { ...x, active: !x.active } : x)),
      );
    } catch {
      toast.error("Gagal memperbarui");
    }
  };

  const deleteRule = async (r: PricingRule) => {
    if (
      !(await confirmAction({ title: `Hapus aturan "${r.name}"?`, description: "Transaksi lama tetap menyimpan harga saat dibuat.", confirmLabel: "Hapus", destructive: true }))
    )
      return;
    try {
      await api.delete(`/admin/pricing-rules/${r.id}`);
      setRules((cur) => cur.filter((x) => x.id !== r.id));
      toast.success("Aturan dihapus.");
    } catch {
      toast.error("Gagal menghapus aturan");
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-16">
      <PlanFeatureCallout
        input={user || {}}
        title="Aturan harga fleksibel"
        description="Atur harga happy hour / peak otomatis berdasarkan hari & jam. Aktif mulai paket Pro."
        requirement={{ anyFeatures: PRICING_FEATURE }}
      />

      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
            Aturan harga
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Happy hour / peak berdasarkan hari & jam.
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
          Tambah aturan
        </Button>
      </div>

      {loading ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5"
            />
          ))}
        </div>
      ) : rules.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 py-14 text-center dark:border-white/15">
          <Clock className="h-11 w-11 text-slate-400" />
          <div>
            <div className="text-base font-bold text-slate-900 dark:text-white">
              Belum ada aturan
            </div>
            <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500 dark:text-slate-400">
              Buat aturan happy hour / peak berdasarkan hari & jam.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {rules.map((r) => {
            const discount = r.effect_value < 0;
            return (
              <div
                key={r.id}
                className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]"
              >
                <button
                  type="button"
                  onClick={() => {
                    setEditing(r);
                    setFormOpen(true);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-slate-950 dark:text-white">
                      {r.name}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold",
                        discount
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                          : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
                      )}
                    >
                      {effectLabel(r)}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {scheduleLabel(r)}
                  </div>
                  <div className="text-xs text-slate-400">
                    {r.scope === "resource" ? "Unit tertentu" : "Semua unit"} ·
                    {r.audience === "member" ? " Khusus member ·" : ""} Prioritas{" "}
                    {r.priority}
                  </div>
                </button>
                <Switch
                  checked={r.active}
                  onCheckedChange={(checked) => {
                    if (checked !== r.active) void toggleActive(r);
                  }}
                />
                <button
                  type="button"
                  title="Hapus aturan"
                  onClick={() => void deleteRule(r)}
                  className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <RuleFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        existing={editing}
        resources={resources}
        onSaved={() => {
          setFormOpen(false);
          void load();
        }}
      />
    </div>
  );
}

function RuleFormDialog({
  open,
  onOpenChange,
  existing,
  resources,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  existing: PricingRule | null;
  resources: ResourceItem[];
  onSaved: () => void;
}) {
  const isEdit = Boolean(existing);
  const [name, setName] = useState("");
  const [priority, setPriority] = useState("0");
  const [scope, setScope] = useState<"all" | "resource">("all");
  const [resourceId, setResourceId] = useState<string | null>(null);
  const [audience, setAudience] = useState<"all" | "member">("all");
  const [discount, setDiscount] = useState(true); // turunkan / naikkan
  const [type, setType] = useState<"percent" | "amount">("percent");
  const [value, setValue] = useState("");
  const [days, setDays] = useState<Set<number>>(new Set());
  const [startTime, setStartTime] = useState("14:00");
  const [endTime, setEndTime] = useState("17:00");
  const [saving, setSaving] = useState(false);

  // Reset form tiap dibuka (mode tambah / ubah).
  useEffect(() => {
    if (!open) return;
    const e = existing;
    setName(e?.name ?? "");
    setPriority(String(e?.priority ?? 0));
    setScope(e?.scope ?? "all");
    setResourceId(e?.resource_id ?? null);
    setAudience(e?.audience ?? "all");
    setDiscount(e ? e.effect_value < 0 : true);
    setType(e?.effect_type ?? "percent");
    setValue(e ? String(Math.abs(e.effect_value)) : "");
    setDays(new Set(e?.days ?? []));
    setStartTime(hhmm(e?.start_minute ?? 14 * 60));
    setEndTime(hhmm(e?.end_minute ?? 17 * 60));
  }, [open, existing]);

  const save = async () => {
    const trimmed = name.trim();
    const v = Number(value.trim().replace(",", "."));
    const p = Number.parseInt(priority.trim(), 10);
    const startMinute = toMinutes(startTime);
    const endMinute = toMinutes(endTime, true);
    if (!trimmed) return toast.warning("Nama wajib diisi");
    if (!(v > 0)) return toast.warning("Nilai efek harus lebih dari 0");
    if (Number.isNaN(p)) return toast.warning("Prioritas harus berupa angka bulat");
    if (endMinute === startMinute)
      return toast.warning("Jam mulai dan selesai tidak boleh sama");
    if (scope === "resource" && (!resourceId || !resources.some((r) => r.id === resourceId)))
      return toast.warning("Pilih unit yang berlaku");

    const payload = {
      name: trimmed,
      active: existing?.active ?? true,
      priority: p,
      scope,
      resource_id: scope === "resource" ? resourceId : null,
      days: [...days].sort((a, b) => a - b),
      start_minute: startMinute,
      end_minute: endMinute,
      effect_type: type,
      effect_value: discount ? -v : v,
      audience,
    };
    setSaving(true);
    try {
      if (isEdit && existing) {
        await api.put(`/admin/pricing-rules/${existing.id}`, payload);
      } else {
        await api.post("/admin/pricing-rules", payload);
      }
      toast.success(isEdit ? "Perubahan disimpan." : "Aturan dibuat.");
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
          <DialogTitle>{isEdit ? "Ubah aturan" : "Aturan baru"}</DialogTitle>
          <DialogDescription>
            Aturan happy hour / peak yang diterapkan otomatis pada harga.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <div className="space-y-1.5">
            <Label>Nama aturan</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="mis. Happy hour siang"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Berlaku untuk</Label>
            <div className="flex gap-2">
              <SegBtn on={scope === "all"} onClick={() => setScope("all")}>
                Semua unit
              </SegBtn>
              <SegBtn on={scope === "resource"} onClick={() => setScope("resource")}>
                Unit tertentu
              </SegBtn>
            </div>
            {scope === "resource" && (
              <Select value={resourceId ?? ""} onValueChange={(v) => setResourceId(v)}>
                <SelectTrigger className="mt-2">
                  <SelectValue placeholder="Pilih unit" />
                </SelectTrigger>
                <SelectContent>
                  {resources.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="space-y-1.5">
            <Label>Berlaku untuk siapa</Label>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              &quot;Khusus member&quot; hanya berlaku untuk pelanggan yang
              ditandai sebagai member tenant.
            </p>
            <div className="flex gap-2">
              <SegBtn on={audience === "all"} onClick={() => setAudience("all")}>
                Semua pelanggan
              </SegBtn>
              <SegBtn on={audience === "member"} onClick={() => setAudience("member")}>
                Khusus member
              </SegBtn>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Prioritas</Label>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Angka lebih besar diproses lebih dulu; aturan yang cocok bisa bertumpuk.
            </p>
            <Input
              type="number"
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              placeholder="mis. 0"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Efek harga</Label>
            <div className="flex gap-2">
              <SegBtn on={discount} onClick={() => setDiscount(true)}>
                Turunkan
              </SegBtn>
              <SegBtn on={!discount} onClick={() => setDiscount(false)}>
                Naikkan
              </SegBtn>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <Input
                type="number"
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={type === "percent" ? "mis. 20" : "mis. 10000"}
                className="flex-1"
              />
              <SegBtn on={type === "percent"} onClick={() => setType("percent")}>
                %
              </SegBtn>
              <SegBtn on={type === "amount"} onClick={() => setType("amount")}>
                Rp
              </SegBtn>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Hari berlaku</Label>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tak dipilih = setiap hari. Untuk jam lintas tengah malam, hari
              dihitung saat aturan mulai.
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
            {saving ? "Menyimpan…" : isEdit ? "Simpan perubahan" : "Buat aturan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SegBtn({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-lg border px-4 py-2 text-sm font-semibold transition",
        on
          ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-500)] text-white"
          : "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300",
      )}
    >
      {children}
    </button>
  );
}

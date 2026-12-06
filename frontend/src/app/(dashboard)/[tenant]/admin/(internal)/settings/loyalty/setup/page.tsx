"use client";

// Setup/Edit Program Loyalti: pemilih tipe (7) + form config adaptif. Dibuka
// dari dashboard loyalti (/admin/settings/loyalty). Fase 0: tipe Stempel penuh;
// tipe lain "segera hadir". Kontrak: GET/PUT /admin/loyalty/program.

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Award, Check, Gift, Lock, ArrowLeft, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { analyzeTenantFeatureAccess, type TenantFeatureKey } from "@/lib/plan-access";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";

const FEATURE: TenantFeatureKey[] = ["membership_enabled"];

type LoyaltyKind =
  | "stamp"
  | "points"
  | "tier"
  | "coupon"
  | "visit_pack"
  | "balance"
  | "membership";

type KindInfo = {
  kind: LoyaltyKind;
  label: string;
  blurb: string;
  available: boolean;
};

const KINDS: KindInfo[] = [
  { kind: "stamp", label: "Stempel", blurb: "Kumpulkan stempel, tukar hadiah.", available: true },
  { kind: "points", label: "Poin", blurb: "Poin dari belanja, tukar diskon.", available: true },
  { kind: "tier", label: "Tier", blurb: "Level status (Silver/Gold) + benefit.", available: false },
  { kind: "coupon", label: "Kupon", blurb: "Voucher personal di kartu.", available: false },
  { kind: "visit_pack", label: "Paket kunjungan", blurb: "Beli N sesi di muka.", available: false },
  { kind: "balance", label: "Saldo", blurb: "Dompet prabayar (top-up).", available: false },
  { kind: "membership", label: "Membership", blurb: "Langganan berkala + perks.", available: false },
];

type StampConfig = {
  target: number;
  trigger: "booking" | "sale" | "amount";
  min_amount: number;
  booking_min_amount: number;
  members_only?: boolean;
  reward_label: string;
  reward_value: number;
};

type Program = {
  kind: LoyaltyKind;
  active: boolean;
  name: string;
  config: StampConfig;
};

const DEFAULT_STAMP: StampConfig = {
  target: 10,
  trigger: "booking",
  min_amount: 50000,
  booking_min_amount: 0,
  reward_label: "",
  reward_value: 0,
};

type PointsConfig = { earn_per_amount: number; earn_points: number; rp_per_point: number; min_redeem_points: number };
const DEFAULT_POINTS: PointsConfig = { earn_per_amount: 10000, earn_points: 1, rp_per_point: 100, min_redeem_points: 0 };

export default function LoyaltySetupPage() {
  const router = useRouter();
  const { user, appMode } = useAdminSession();
  // Kasir saja: tak ada booking → opsi & teks "booking" disembunyikan.
  const bookingOn = appMode !== "pos_only";
  const kasirOn = appMode !== "booking_only";
  const planGate = useMemo(
    () => analyzeTenantFeatureAccess(user || {}, { anyFeatures: FEATURE }),
    [user],
  );
  const featureLocked = planGate.state !== "available";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [kind, setKind] = useState<LoyaltyKind>("stamp");
  // Tipe program yang TERSIMPAN saat halaman dimuat (null = belum ada program).
  // Dipakai utk mendeteksi ganti tipe → peringatan (reset semua progres kartu).
  const [initialKind, setInitialKind] = useState<LoyaltyKind | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [active, setActive] = useState(false);
  const [name, setName] = useState("");
  const [stamp, setStamp] = useState<StampConfig>(DEFAULT_STAMP);
  const [points, setPoints] = useState<PointsConfig>(DEFAULT_POINTS);
  // Mode kasir saja tak punya booking → pemicu "Per booking" dibaca sebagai "Per transaksi".
  const trigger: StampConfig["trigger"] = !bookingOn && stamp.trigger === "booking" ? "sale" : stamp.trigger;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (featureLocked) return;
        const res = await api.get("/admin/loyalty/program");
        const p: Program | null = res.data || null;
        if (p && alive) {
          setKind(p.kind);
          setInitialKind(p.kind);
          setActive(p.active);
          setName(p.name || "");
          if (p.kind === "stamp" && p.config) setStamp({ ...DEFAULT_STAMP, ...p.config });
          if (p.kind === "points" && p.config)
            setPoints({ ...DEFAULT_POINTS, ...(p.config as unknown as PointsConfig) });
        }
      } catch {
        toast.error("Gagal memuat program loyalti");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [featureLocked]);

  const save = async () => {
    if (kind !== "stamp" && kind !== "points") {
      toast.warning("Tipe ini belum tersedia (segera hadir).");
      return;
    }
    let config: Record<string, unknown>;
    if (kind === "stamp") {
      if (active && !stamp.reward_label.trim()) {
        toast.warning("Isi label hadiah sebelum mengaktifkan.");
        return;
      }
      if (stamp.target < 2 || stamp.target > 100) {
        toast.warning("Target stempel harus 2–100.");
        return;
      }
      config = {
        target: stamp.target,
        trigger: trigger,
        min_amount: trigger === "amount" ? stamp.min_amount : 0,
        booking_min_amount: trigger === "booking" ? stamp.booking_min_amount || 0 : 0,
        members_only: !!stamp.members_only,
        reward_label: stamp.reward_label.trim(),
        reward_value: Math.max(0, stamp.reward_value || 0),
      };
    } else {
      if (points.earn_per_amount < 1000) {
        toast.warning("Nilai belanja per poin minimal Rp1.000.");
        return;
      }
      if (points.earn_points < 1) {
        toast.warning("Poin per kelipatan minimal 1.");
        return;
      }
      if (points.rp_per_point < 1) {
        toast.warning("Nilai tukar minimal Rp1 per poin.");
        return;
      }
      if (points.min_redeem_points < 0) {
        toast.warning("Minimal poin tukar tak boleh negatif.");
        return;
      }
      config = {
        earn_per_amount: points.earn_per_amount,
        earn_points: points.earn_points,
        rp_per_point: points.rp_per_point,
        min_redeem_points: points.min_redeem_points,
      };
    }
    // Ganti tipe dari program yang sudah ada → reset SEMUA progres kartu
    // pelanggan (stempel/poin berjalan hangus). Minta konfirmasi dulu.
    if (initialKind && initialKind !== kind) {
      setConfirmOpen(true);
      return;
    }
    await commit(config);
  };

  const commit = async (config: Record<string, unknown>) => {
    const payload = {
      kind,
      active,
      name: name.trim() || "Kartu Loyalti",
      brand_color: "",
      config,
    };
    setSaving(true);
    try {
      await api.put("/admin/loyalty/program", payload);
      toast.success("Tersimpan.");
      router.push(`/admin/settings/loyalty`);
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Gagal menyimpan";
      toast.error(msg);
    } finally {
      setSaving(false);
      setConfirmOpen(false);
    }
  };

  // Bangun ulang config sesuai tipe aktif (dipakai saat konfirmasi ganti tipe).
  const buildConfig = (): Record<string, unknown> =>
    kind === "stamp"
      ? {
          target: stamp.target,
          trigger: trigger,
          min_amount: trigger === "amount" ? stamp.min_amount : 0,
          booking_min_amount: trigger === "booking" ? stamp.booking_min_amount || 0 : 0,
          members_only: !!stamp.members_only,
          reward_label: stamp.reward_label.trim(),
          reward_value: Math.max(0, stamp.reward_value || 0),
        }
      : {
          earn_per_amount: points.earn_per_amount,
          earn_points: points.earn_points,
          rp_per_point: points.rp_per_point,
          min_redeem_points: points.min_redeem_points,
        };

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-16">
      <PlanFeatureCallout
        input={user || {}}
        title="Program Loyalti"
        description="Kartu loyalti pelanggan. Aktif mulai paket Pro."
        requirement={{ anyFeatures: FEATURE }}
      />

      <button
        type="button"
        onClick={() => router.push(`/admin/settings/loyalty`)}
        className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        Kembali
      </button>

      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
          Atur program
        </h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Pilih satu tipe kartu loyalti. Satu tenant = satu tipe.
        </p>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
          ))}
        </div>
      ) : (
        <>
          <div>
            <div className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-200">
              Tipe program
            </div>
            <p className="mb-2.5 text-xs text-slate-500 dark:text-slate-400">
              Satu tenant = satu tipe kartu loyalti.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {KINDS.map((k) => {
              const selected = kind === k.kind;
              return (
                <button
                  key={k.kind}
                  type="button"
                  disabled={featureLocked || !k.available}
                  onClick={() => k.available && setKind(k.kind)}
                  className={cn(
                    "relative flex flex-col items-start gap-1 rounded-2xl border p-3 text-left transition",
                    selected
                      ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] dark:bg-[var(--bookinaja-500)]/10"
                      : "border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]",
                    (!k.available || featureLocked) && "opacity-60",
                  )}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-sm font-bold text-slate-950 dark:text-white">
                      {k.label}
                    </span>
                    {selected ? (
                      <Check className="h-4 w-4 text-[var(--bookinaja-500)]" />
                    ) : !k.available ? (
                      <Lock className="h-3.5 w-3.5 text-slate-400" />
                    ) : null}
                  </div>
                  <span className="text-xs leading-snug text-slate-500 dark:text-slate-400">
                    {k.blurb}
                  </span>
                  {!k.available && (
                    <span className="mt-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:bg-white/10 dark:text-slate-300">
                      Segera hadir
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {kind === "stamp" ? (
            <>
              {/* Pratinjau kartu ter-brand yang live mengikuti input */}
              <div className="rounded-2xl bg-[var(--bookinaja-500)] p-5 text-white">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/20">
                    <Gift className="h-4 w-4" />
                  </div>
                  <span className="flex-1 truncate text-sm font-bold">
                    {name.trim() || "Kartu Loyalti"}
                  </span>
                  <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-semibold">
                    Pratinjau
                  </span>
                </div>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {Array.from({ length: Math.min(Math.max(stamp.target, 1), 12) }).map((_, i) => (
                    <div
                      key={i}
                      className={cn(
                        "flex h-6 w-6 items-center justify-center rounded-full border text-[10px]",
                        i < 2 ? "border-white bg-white text-[var(--bookinaja-600)]" : "border-white/40 text-white/50",
                      )}
                    >
                      {i < 2 ? <Check className="h-3 w-3" /> : i + 1}
                    </div>
                  ))}
                </div>
                <div className="mt-3 text-xs text-white/90">
                  Kumpulkan {stamp.target} stempel → {stamp.reward_label || "hadiah"}
                </div>
              </div>

              <div className="mt-1 text-sm font-semibold text-slate-700 dark:text-slate-200">
                Pengaturan
              </div>

            <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#0f0f17]">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] dark:bg-[var(--bookinaja-500)]/15">
                    <Award className="h-5 w-5 text-[var(--bookinaja-500)]" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-950 dark:text-white">Kartu Stempel</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Aktifkan agar pelanggan mulai mengumpulkan stempel.
                    </div>
                  </div>
                </div>
                <Switch checked={active} disabled={featureLocked} onCheckedChange={setActive} />
              </div>

              <div className="space-y-1.5">
                <Label>Nama kartu</Label>
                <Input
                  value={name}
                  disabled={featureLocked}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="mis. Kartu Loyalti Kopi Senja"
                />
              </div>

              <div className="space-y-1.5">
                <Label>Cara dapat stempel</Label>
                <div className={cn("grid gap-2", bookingOn ? "grid-cols-3" : "grid-cols-2")}>
                  {(
                    [
                      { v: "booking", l: "Per booking" },
                      { v: "sale", l: "Per transaksi" },
                      { v: "amount", l: "Per nominal" },
                    ] as const
                  ).filter((opt) => bookingOn || opt.v !== "booking").map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      disabled={featureLocked}
                      onClick={() => setStamp((s) => ({ ...s, trigger: opt.v }))}
                      className={cn(
                        "rounded-lg border py-2 text-xs font-bold transition",
                        trigger === opt.v
                          ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-500)] text-white"
                          : "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300",
                      )}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
              </div>

              {trigger === "amount" && (
                <div className="space-y-1.5">
                  <Label>Nominal per stempel (Rp)</Label>
                  <Input
                    type="number"
                    min={1000}
                    value={stamp.min_amount}
                    disabled={featureLocked}
                    onChange={(e) => setStamp((s) => ({ ...s, min_amount: Number(e.target.value) || 0 }))}
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tiap kelipatan nominal ini memberi 1 stempel (mis. Rp1jt = 2 stempel bila nominal Rp500rb).
                  </p>
                </div>
              )}

              {trigger === "booking" && (
                <div className="space-y-1.5">
                  <Label>Minimal total booking (opsional)</Label>
                  <Input
                    type="number"
                    min={0}
                    placeholder="mis. 500000"
                    value={stamp.booking_min_amount || ""}
                    disabled={featureLocked}
                    onChange={(e) => setStamp((s) => ({ ...s, booking_min_amount: Number(e.target.value) || 0 }))}
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    1 booking = 1 stempel, berapa pun totalnya. Booking di bawah nominal ini tidak dapat stempel.
                    Kosongkan = semua booking dapat.
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-white/10">
                <div>
                  <Label>Hanya member terdaftar</Label>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Stempel hanya untuk pelanggan yang ditandai member di detail pelanggan.
                  </p>
                </div>
                <Switch
                  checked={!!stamp.members_only}
                  disabled={featureLocked}
                  onCheckedChange={(v) => setStamp((s) => ({ ...s, members_only: v }))}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Stempel untuk 1 hadiah</Label>
                <Input
                  type="number"
                  min={2}
                  max={100}
                  value={stamp.target}
                  disabled={featureLocked}
                  onChange={(e) => setStamp((s) => ({ ...s, target: Number(e.target.value) || 0 }))}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Hadiah saat penuh</Label>
                <Input
                  value={stamp.reward_label}
                  disabled={featureLocked}
                  onChange={(e) => setStamp((s) => ({ ...s, reward_label: e.target.value }))}
                  placeholder={bookingOn ? (kasirOn ? "mis. Gratis 1 jam / Kopi gratis" : "mis. Gratis 1 jam") : "mis. Kopi gratis / Diskon Rp20rb"}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Nilai hadiah (maks potongan)</Label>
                <Input
                  type="number"
                  min={0}
                  step={1000}
                  value={stamp.reward_value}
                  disabled={featureLocked}
                  onChange={(e) => setStamp((s) => ({ ...s, reward_value: Number(e.target.value) || 0 }))}
                  placeholder="mis. 50000"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {trigger === "booking"
                    ? "Potongan maksimal saat tebus hadiah, otomatis muncul saat pelanggan booking lagi & kartu penuh. Booking lebih besar bayar sisanya. 💡 Isi = harga 1 sesi/jam normal supaya sesi itu gratis."
                    : `Potongan maksimal saat pelanggan menebus ${bookingOn ? (kasirOn ? "(di kasir atau booking)" : "(saat booking)") : "di kasir"}. Tagihan lebih besar bayar sisanya. 💡 Isi = harga item normal. Isi 0 kalau ditangani manual (lewat scan kartu).`}
                </p>
              </div>

              <Button onClick={() => void save()} disabled={saving || featureLocked} className="w-full">
                {saving ? "Menyimpan…" : "Simpan"}
              </Button>
            </div>
            </>
          ) : kind === "points" ? (
            <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#0f0f17]">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] dark:bg-[var(--bookinaja-500)]/15">
                    <Award className="h-5 w-5 text-[var(--bookinaja-500)]" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-950 dark:text-white">Kartu Poin</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Pelanggan kumpulkan poin dari nilai belanja.
                    </div>
                  </div>
                </div>
                <Switch checked={active} disabled={featureLocked} onCheckedChange={setActive} />
              </div>

              <div className="space-y-1.5">
                <Label>Nama kartu</Label>
                <Input
                  value={name}
                  disabled={featureLocked}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="mis. Poin Kopi Senja"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Tiap belanja (Rp)</Label>
                  <Input
                    type="number"
                    min={1000}
                    step={1000}
                    value={points.earn_per_amount}
                    disabled={featureLocked}
                    onChange={(e) => setPoints((p) => ({ ...p, earn_per_amount: Number(e.target.value) || 0 }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Dapat poin</Label>
                  <Input
                    type="number"
                    min={1}
                    value={points.earn_points}
                    disabled={featureLocked}
                    onChange={(e) => setPoints((p) => ({ ...p, earn_points: Number(e.target.value) || 0 }))}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Nilai tukar 1 poin (Rp)</Label>
                <Input
                  type="number"
                  min={1}
                  step={1}
                  value={points.rp_per_point}
                  disabled={featureLocked}
                  onChange={(e) => setPoints((p) => ({ ...p, rp_per_point: Number(e.target.value) || 0 }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Minimal poin per penukaran</Label>
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={points.min_redeem_points}
                  disabled={featureLocked}
                  onChange={(e) => setPoints((p) => ({ ...p, min_redeem_points: Number(e.target.value) || 0 }))}
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pelanggan baru bisa tukar poin kalau sudah terkumpul minimal segini. Isi 0 untuk bebas (tukar dari 1 poin).
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-600 dark:bg-white/[0.03] dark:text-slate-300">
                Tiap belanja Rp{points.earn_per_amount.toLocaleString("id-ID")} pelanggan dapat{" "}
                {points.earn_points} poin. Di kasir, 1 poin bisa ditukar jadi diskon Rp
                {points.rp_per_point.toLocaleString("id-ID")}.
                {points.min_redeem_points > 0 && (
                  <> Minimal {points.min_redeem_points.toLocaleString("id-ID")} poin per penukaran.</>
                )}
              </div>

              <Button onClick={() => void save()} disabled={saving || featureLocked} className="w-full">
                {saving ? "Menyimpan…" : "Simpan"}
              </Button>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center dark:border-white/15">
              <Lock className="mx-auto h-8 w-8 text-slate-400" />
              <div className="mt-2 text-sm font-bold text-slate-900 dark:text-white">Segera hadir</div>
              <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500 dark:text-slate-400">
                Tipe ini sedang disiapkan. Untuk saat ini, pakai tipe Stempel.
              </p>
            </div>
          )}
        </>
      )}

      {/* Konfirmasi ganti tipe - reset semua progres kartu pelanggan */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              Ganti tipe program?
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
            <p>
              Kamu mengubah tipe dari{" "}
              <b>{KINDS.find((k) => k.kind === initialKind)?.label || initialKind}</b> ke{" "}
              <b>{KINDS.find((k) => k.kind === kind)?.label || kind}</b>.
            </p>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
              Semua <b>stempel/poin pelanggan yang sedang berjalan akan hangus</b> (riwayat
              tetap tersimpan). Tindakan ini tidak bisa dibatalkan.
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={saving}>
              Batal
            </Button>
            <Button
              onClick={() => void commit(buildConfig())}
              disabled={saving}
              className="bg-amber-600 hover:bg-amber-700"
            >
              {saving ? "Menyimpan…" : "Ya, ganti & reset"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

"use client";

// Metode pembayaran — mirror payment_methods_settings.dart mobile:
// grup TUNAI / TRANSFER MANUAL / PEMBAYARAN ONLINE, form langsung di kartu,
// tambah metode manual (transfer / QRIS / e-wallet / custom), metode online
// terkunci sampai gateway siap, satu tombol Simpan yg sadar kelengkapan.
import { createElement, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { AxiosError } from "axios";
import {
  AlertCircle,
  BadgeCheck,
  ChevronRight,
  Info,
  KeyRound,
  Landmark,
  Loader2,
  Lock,
  Plus,
  QrCode,
  SlidersHorizontal,
  Smartphone,
  Store,
  Trash2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { analyzeTenantFeatureAccess } from "@/lib/plan-access";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SingleImageUpload } from "@/components/upload/single-image-upload";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";

type Meta = {
  bank_name?: string;
  account_name?: string;
  account_number?: string;
  qr_image_url?: string;
  footer_note?: string;
};
type Method = {
  code: string;
  display_name: string;
  category: string;
  verification_type: string;
  channel?: string;
  provider: string;
  instructions: string;
  is_active: boolean;
  sort_order: number;
  metadata?: Meta;
};
type ManualKind = "transfer" | "ewallet" | "qris" | "custom";

// Deteksi jenis — identik dgn PaymentMethod (mobile).
const isCash = (m: Method) => [m.code, m.provider, m.verification_type].some((v) => v.toLowerCase() === "cash");
const isGateway = (m: Method) =>
  m.category.toLowerCase() === "gateway" || ["gateway", "auto"].includes(m.verification_type.toLowerCase());
const isManual = (m: Method) => m.verification_type.toLowerCase() === "manual" && !isCash(m) && !isGateway(m);
const manualKind = (m: Method): ManualKind => {
  const k = `${m.category} ${m.code} ${m.provider}`.toLowerCase();
  if (k.includes("custom") || k.includes("lainnya") || k.includes("edc")) return "custom";
  if (k.includes("qris")) return "qris";
  if (k.includes("ewallet") || k.includes("wallet")) return "ewallet";
  return "transfer";
};
const t = (v?: string) => (v || "").trim();

/** Alasan metode manual AKTIF belum lengkap (null = lengkap) — sama dgn mobile. */
const incompleteReason = (m: Method): string | null => {
  if (!m.is_active || !isManual(m)) return null;
  const meta = m.metadata || {};
  switch (manualKind(m)) {
    case "qris":
      return t(meta.qr_image_url) ? null : "unggah gambar QR";
    case "transfer":
      return t(meta.bank_name) && t(meta.account_name) && t(meta.account_number)
        ? null
        : "lengkapi nama bank, nama pemilik, dan nomor rekening";
    case "ewallet":
      return t(meta.bank_name) && t(meta.account_number) ? null : "lengkapi penyedia dan nomor HP";
    case "custom":
      return t(m.display_name) ? null : "beri nama metode";
  }
};

const ADD_OPTIONS: { kind: ManualKind; icon: LucideIcon; title: string; sub: string }[] = [
  { kind: "transfer", icon: Landmark, title: "Transfer bank", sub: "Rekening bank tujuan transfer" },
  { kind: "qris", icon: QrCode, title: "QRIS", sub: "QR statis untuk di-scan customer" },
  { kind: "ewallet", icon: Wallet, title: "E-wallet", sub: "DANA / GoPay / OVO / ShopeePay" },
  { kind: "custom", icon: SlidersHorizontal, title: "Custom / Lainnya", sub: "Bebas — mis. QRIS EDC, Debit EDC. Nama sendiri, tanpa field wajib." },
];

export default function PaymentMethodsSettingsPage() {
  const { user } = useAdminSession();
  const locked = useMemo(
    () =>
      analyzeTenantFeatureAccess(user || {}, {
        anyFeatures: ["payment_method_management", "manual_payment_verification"],
      }).state !== "available",
    [user],
  );

  const [items, setItems] = useState<Method[]>([]);
  const [gatewayReady, setGatewayReady] = useState(false);
  // QRIS otomatis Bookinaja Pay aktif (terverifikasi & masuk program).
  const [bpayActive, setBpayActive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);

  // Metode online tak boleh aktif tanpa gateway siap (mirror _gated mobile).
  const gated = useCallback(
    (list: Method[], ready: boolean) => (ready ? list : list.map((m) => (isGateway(m) && m.is_active ? { ...m, is_active: false } : m))),
    [],
  );

  useEffect(() => {
    if (locked) {
      setLoading(false);
      return;
    }
    void (async () => {
      try {
        const [mRes, gRes] = await Promise.allSettled([api.get("/admin/payment-methods"), api.get("/admin/payment-gateway")]);
        api
          .get("/admin/bookinaja-pay")
          .then((r) => setBpayActive(Boolean(r.data?.active)))
          .catch(() => setBpayActive(false));
        const g = gRes.status === "fulfilled" ? gRes.value.data?.data ?? gRes.value.data : null;
        const ready = Boolean(g?.provider && g?.server_key_set && String(g?.status || "").toLowerCase() !== "disabled");
        setGatewayReady(ready);
        const list: Method[] = mRes.status === "fulfilled" && Array.isArray(mRes.value.data?.items) ? mRes.value.data.items : [];
        setItems(gated(list, ready));
      } catch {
        toast.error("Gagal memuat metode pembayaran");
      } finally {
        setLoading(false);
      }
    })();
  }, [locked, gated]);

  const editAt = (i: number, patch: Partial<Method> & { metadata?: Meta }) =>
    setItems((cur) =>
      cur.map((m, idx) => (idx === i ? { ...m, ...patch, metadata: { ...(m.metadata || {}), ...(patch.metadata || {}) } } : m)),
    );

  const addManual = (kind: ManualKind) => {
    const suffix = Date.now().toString(36);
    const [code, name, provider] = {
      qris: [`qris_${suffix}`, "QRIS", "qris_static"],
      ewallet: [`ewallet_${suffix}`, "E-wallet", "ewallet"],
      transfer: [`transfer_${suffix}`, "Transfer Bank", "bank_transfer"],
      custom: [`custom_${suffix}`, "Metode Lainnya", "custom"],
    }[kind];
    setItems((cur) => [
      ...cur,
      {
        code,
        display_name: name,
        category: "manual",
        verification_type: "manual",
        channel: kind === "custom" ? "offline" : "online",
        provider,
        instructions: "",
        is_active: true,
        sort_order: cur.length + 1,
        metadata: {},
      },
    ]);
    setAdding(false);
  };

  const incomplete = items.filter((m) => incompleteReason(m) !== null);
  const blocked = incomplete.length > 0;

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.put("/admin/payment-methods", { items: gated(items, gatewayReady) });
      const list: Method[] = Array.isArray(res.data?.items) && res.data.items.length ? res.data.items : items;
      setItems(gated(list, gatewayReady));
      toast.success("Metode pembayaran disimpan");
    } catch (e) {
      toast.error((e as AxiosError<{ error?: string }>).response?.data?.error || "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-xl space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        ))}
      </div>
    );
  }

  const indexed = items.map((m, i) => [i, m] as const);
  const cash = indexed.filter(([, m]) => !isGateway(m) && !isManual(m));
  const manual = indexed.filter(([, m]) => isManual(m));
  // Gateway BYO lama (Midtrans) sudah dipensiunkan → tampil hanya bila masih
  // aktif; QRIS otomatis kini lewat Bookinaja Pay (banner).
  const gateway = indexed.filter(([, m]) => isGateway(m) && m.is_active);
  const activeCount = items.filter((m) => m.is_active).length;
  const card = ([i, m]: readonly [number, Method]) => (
    <MethodCard
      key={m.code}
      method={m}
      gatewayReady={gatewayReady}
      onChange={(p) => editAt(i, p)}
      onDelete={isManual(m) ? () => setDeleting(i) : undefined}
    />
  );
  const firstName = blocked ? incomplete[0].display_name || incomplete[0].code : "";

  return (
    <div className="mx-auto max-w-xl space-y-3">
      <h1 className="text-lg font-bold text-slate-950 dark:text-white">Metode Pembayaran</h1>
      <PlanFeatureCallout
        input={user || {}}
        title="Metode bayar"
        description="Atur cara customer membayar booking & pesanan."
        requirement={{ anyFeatures: ["payment_method_management", "manual_payment_verification"] }}
      />
      {locked ? null : (
        <>
          <div className="flex items-start gap-2.5 rounded-2xl bg-blue-50 p-3.5 text-sm leading-snug text-slate-600 dark:bg-blue-500/10 dark:text-slate-300">
            <Info className="mt-0.5 h-[18px] w-[18px] shrink-0 text-blue-600" />
            {activeCount === 0
              ? "Belum ada metode aktif. Aktifkan minimal satu agar customer bisa membayar."
              : `${activeCount} metode aktif. Aktifkan/nonaktifkan lewat toggle; isi detail untuk metode transfer.`}
          </div>

          {cash.length ? (
            <>
              <Section label="Tunai" sub="Bayar langsung di kasir" />
              {cash.map(card)}
            </>
          ) : null}

          <Section label="Transfer manual" sub="Customer transfer & unggah bukti; kamu verifikasi" />
          {manual.map(card)}
          <Button variant="outline" onClick={() => setAdding(true)} className="h-12 w-full gap-2 rounded-2xl font-extrabold text-blue-600">
            <Plus className="h-4 w-4" />
            Tambah rekening / QRIS
          </Button>

          {(
            <>
              <Section label="QRIS otomatis" sub="Lunas otomatis · online & kasir" />
              <Link
                href="/admin/settings/bookinaja-pay"
                className={cn(
                  "flex items-center gap-2.5 rounded-2xl border p-3.5",
                  bpayActive
                    ? "border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10"
                    : "border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]",
                )}
              >
                {bpayActive ? <BadgeCheck className="h-5 w-5 text-emerald-600" /> : <KeyRound className="h-5 w-5 text-blue-600" />}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-slate-950 dark:text-white">{bpayActive ? "QRIS otomatis aktif" : "Aktifkan QRIS otomatis"}</span>
                  <span className="block text-xs text-slate-500">
                    {bpayActive ? "Muncul saat pelanggan bayar online & di kasir." : "Daftar Bookinaja Pay — pelanggan scan QRIS, lunas otomatis."}
                  </span>
                </span>
                <ChevronRight className="h-5 w-5 text-slate-400" />
              </Link>
              {gateway.map(card)}
            </>
          )}

          <div className="sticky bottom-0 -mx-4 space-y-2.5 bg-gradient-to-t from-[var(--background,#fff)] via-[var(--background,#fff)] to-transparent px-4 pb-4 pt-6">
            {blocked ? (
              <div className="flex items-start gap-2 text-xs font-semibold text-red-600">
                <AlertCircle className="mt-px h-4 w-4 shrink-0" />
                {incomplete.length === 1
                  ? `${firstName} belum lengkap — ${incompleteReason(incomplete[0])}.`
                  : `${incomplete.length} metode aktif belum lengkap.`}
              </div>
            ) : null}
            <Button
              onClick={() => void save()}
              disabled={saving || blocked}
              className={cn("h-12 w-full rounded-xl text-[15px] font-bold", blocked && "bg-slate-400")}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : blocked ? "Lengkapi metode dulu" : "Simpan"}
            </Button>
          </div>
        </>
      )}

      {/* Tambah metode manual */}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tambah metode manual</DialogTitle>
            <DialogDescription>Customer bayar manual lalu unggah bukti — kamu verifikasi.</DialogDescription>
          </DialogHeader>
          <div className="-mx-2 space-y-0.5">
            {ADD_OPTIONS.map((o) => (
              <button
                key={o.kind}
                type="button"
                onClick={() => addManual(o.kind)}
                className="flex w-full items-center gap-3.5 rounded-xl px-2 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-white/5"
              >
                <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[14px] bg-blue-50 text-blue-600 dark:bg-blue-500/10">
                  <o.icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-slate-950 dark:text-white">{o.title}</span>
                  <span className="block text-xs text-slate-500">{o.sub}</span>
                </span>
                <ChevronRight className="h-5 w-5 text-slate-400" />
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Konfirmasi hapus */}
      <Dialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Hapus metode?</DialogTitle>
            <DialogDescription>
              &ldquo;{deleting !== null ? items[deleting]?.display_name || items[deleting]?.code : ""}&rdquo; akan dihapus. Perubahan berlaku
              setelah Simpan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Batal
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleting !== null) setItems((cur) => cur.filter((_, i) => i !== deleting));
                setDeleting(null);
              }}
            >
              Hapus
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Section({ label, sub }: { label: string; sub: string }) {
  return (
    <div className="px-0.5 pt-2">
      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <div className="text-xs text-slate-500">{sub}</div>
    </div>
  );
}

function iconFor(m: Method): LucideIcon {
  if (isGateway(m)) return KeyRound;
  if (isCash(m)) return Wallet;
  return { qris: QrCode, ewallet: Wallet, transfer: Landmark, custom: SlidersHorizontal }[manualKind(m)];
}

function StatusPill({ m, locked }: { m: Method; locked: boolean }) {
  const meta = m.metadata || {};
  let tone: "pend" | "mut" | "crit" | "live" = "live";
  let text = "Aktif";
  if (locked) [tone, text] = ["pend", "Terkunci · perlu gateway"];
  else if (!m.is_active) [tone, text] = ["mut", "Nonaktif"];
  else if (isManual(m)) {
    const kind = manualKind(m);
    const reason = incompleteReason(m);
    if (kind === "qris" && reason) [tone, text] = ["crit", "Aktif · unggah QR"];
    else if (reason && kind !== "custom") [tone, text] = ["crit", "Aktif · lengkapi rekening"];
    else if (kind === "qris") text = "Aktif · QR terpasang";
    else if (kind === "custom") text = t(meta.qr_image_url) ? "Aktif · QR terpasang" : "Aktif · dicatat di kasir";
    else text = [t(meta.bank_name), t(meta.account_number)].filter(Boolean).join(" · ") || "Aktif";
  }
  const cls = {
    live: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
    mut: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400",
    crit: "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300",
    pend: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
  }[tone];
  return <span className={cn("inline-block rounded-full px-2 py-0.5 text-[11px] font-bold", cls)}>{text}</span>;
}

function MethodCard({
  method: m,
  gatewayReady,
  onChange,
  onDelete,
}: {
  method: Method;
  gatewayReady: boolean;
  onChange: (p: Partial<Method> & { metadata?: Meta }) => void;
  onDelete?: () => void;
}) {
  const locked = isGateway(m) && !gatewayReady;
  const active = m.is_active && !locked;
  const meta = m.metadata || {};
  const kind = manualKind(m);
  const f = (label: string, value: string, set: (v: string) => void, placeholder: string, opts?: { area?: boolean; inputMode?: "numeric" | "tel" }) => (
    <div className="space-y-1">
      <div className="text-xs font-semibold text-slate-500">{label}</div>
      {opts?.area ? (
        <Textarea rows={2} value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} />
      ) : (
        <Input inputMode={opts?.inputMode} value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} />
      )}
    </div>
  );
  const metaSet = (k: keyof Meta) => (v: string) => onChange({ metadata: { [k]: v } });
  const qr = (optional: boolean) => (
    <div className="space-y-1">
      <div className="text-xs font-semibold text-slate-500">{optional ? "Gambar QR (opsional)" : "Gambar QR"}</div>
      <div className="max-w-[200px]">
        <SingleImageUpload
          value={meta.qr_image_url || ""}
          onChange={(url) => onChange({ metadata: { qr_image_url: url } })}
          endpoint="/admin/upload-media"
          label=""
          aspect="square"
          uploadPreset="qris"
        />
      </div>
    </div>
  );

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]">
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
            active ? "bg-blue-50 text-blue-600 dark:bg-blue-500/10" : "bg-slate-100 text-slate-400 dark:bg-white/5",
          )}
        >
          {createElement(iconFor(m), { className: "h-5 w-5" })}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-extrabold text-slate-950 dark:text-white">{m.display_name || m.code}</div>
          <div className="mt-0.5">
            <StatusPill m={m} locked={locked} />
          </div>
        </div>
        <Switch checked={active} disabled={locked} onCheckedChange={(v) => onChange({ is_active: v })} />
        {onDelete ? (
          <button type="button" aria-label="Hapus metode" onClick={onDelete} className="p-1 text-slate-400 hover:text-red-600">
            <Trash2 className="h-5 w-5" />
          </button>
        ) : null}
      </div>

      {locked ? (
        <Link
          href="/admin/settings/bookinaja-pay"
          className="mt-2.5 flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
        >
          <Lock className="h-4 w-4" />
          <span className="flex-1">Setup payment gateway dulu untuk memakai metode ini.</span>
          <ChevronRight className="h-4 w-4" />
        </Link>
      ) : null}

      {isManual(m) && m.is_active ? (
        <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3 dark:border-white/5">
          {kind === "qris" ? (
            <>
              {qr(false)}
              {f("Nama merchant (opsional)", meta.account_name || "", metaSet("account_name"), "Nama yang tertera di QR")}
              {f("Instruksi (opsional)", m.instructions, (v) => onChange({ instructions: v }), "mis. Scan pakai aplikasi apa pun", { area: true })}
            </>
          ) : kind === "ewallet" ? (
            <>
              {f("Penyedia", meta.bank_name || "", metaSet("bank_name"), "mis. DANA, GoPay, OVO, ShopeePay")}
              {f("Nama pemilik", meta.account_name || "", metaSet("account_name"), "Nama sesuai akun e-wallet")}
              {f("Nomor HP terdaftar", meta.account_number || "", metaSet("account_number"), "08xxxxxxxxxx", { inputMode: "tel" })}
              {f("Instruksi (opsional)", m.instructions, (v) => onChange({ instructions: v }), "Catatan untuk customer", { area: true })}
            </>
          ) : kind === "transfer" ? (
            <>
              {f("Nama bank", meta.bank_name || "", metaSet("bank_name"), "mis. BCA, Mandiri, BNI")}
              {f("Nama pemilik rekening", meta.account_name || "", metaSet("account_name"), "Nama sesuai rekening")}
              {f("Nomor rekening", meta.account_number || "", metaSet("account_number"), "Nomor tujuan transfer", { inputMode: "numeric" })}
              {f("Instruksi (opsional)", m.instructions, (v) => onChange({ instructions: v }), "Catatan untuk customer", { area: true })}
            </>
          ) : (
            <>
              {f("Nama metode", m.display_name, (v) => onChange({ display_name: v }), "mis. QRIS EDC, Debit EDC, Kartu Kredit")}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Diterima di mana</div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ["online", "Online", "Dibayar dari HP", Smartphone],
                      ["offline", "Offline", "Bayar di lokasi", Store],
                    ] as const
                  ).map(([v, l, s, I]) => {
                    const selected = v === "offline" ? (m.channel || "").toLowerCase() === "offline" : (m.channel || "").toLowerCase() !== "offline";
                    return (
                      <button
                        key={v}
                        type="button"
                        onClick={() => onChange({ channel: v })}
                        className={cn(
                          "rounded-xl border px-3 py-2.5 text-left",
                          selected ? "border-blue-600 bg-blue-50 dark:bg-blue-500/10" : "border-slate-200 bg-white dark:border-white/10 dark:bg-transparent",
                        )}
                      >
                        <span className={cn("flex items-center gap-1.5 text-sm font-bold", selected ? "text-blue-600" : "text-slate-900 dark:text-white")}>
                          <I className="h-4 w-4" />
                          {l}
                        </span>
                        <span className="block text-[11px] text-slate-500">{s}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              {qr(true)}
              {f("Instruksi (opsional)", m.instructions, (v) => onChange({ instructions: v }), "mis. Bayar di mesin EDC lalu simpan struk", { area: true })}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

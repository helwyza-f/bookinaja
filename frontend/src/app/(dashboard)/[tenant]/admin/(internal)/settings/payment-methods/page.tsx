"use client";

// Metode pembayaran - mirror payment_methods_settings.dart mobile:
// QRIS otomatis (rekomendasi) di atas, lalu Bayar di tempat & Transfer/QRIS
// manual sebagai baris ringkas. Toggle tersimpan otomatis; detail diedit di
// dialog (Simpan/Hapus di sana). Tanpa tombol Simpan global.
import { createElement, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { AxiosError } from "axios";
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Info,
  KeyRound,
  Landmark,
  Loader2,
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

// Deteksi jenis - identik dgn PaymentMethod (mobile).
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

/** Alasan metode manual AKTIF belum lengkap (null = lengkap) - sama dgn mobile. */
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
  { kind: "transfer", icon: Landmark, title: "Transfer bank", sub: "Rekening tujuan transfer pelanggan" },
  { kind: "qris", icon: QrCode, title: "QRIS statis", sub: "QR cetak milikmu, pelanggan unggah bukti" },
  { kind: "ewallet", icon: Wallet, title: "E-wallet", sub: "DANA / GoPay / OVO / ShopeePay" },
  { kind: "custom", icon: SlidersHorizontal, title: "Mesin EDC / lainnya", sub: "QRIS EDC, Debit, Kartu kredit di kasir" },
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
  // Program Bookinaja Pay dibuka utk tenant ini (pilot) → tampilkan pintu masuk.
  const [bpayOpen, setBpayOpen] = useState(false);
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
          .then((r) => {
            setBpayActive(Boolean(r.data?.active));
            setBpayOpen(Boolean(r.data?.program_enabled || r.data?.active));
          })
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

  const [editing, setEditing] = useState<{ index: number; draft: Method; isNew: boolean } | null>(null);

  // Draf metode baru → langsung buka editor (belum masuk daftar sampai disimpan).
  const addManual = (kind: ManualKind) => {
    const suffix = Date.now().toString(36);
    const [code, name, provider] = {
      qris: [`qris_${suffix}`, "QRIS", "qris_static"],
      ewallet: [`ewallet_${suffix}`, "E-wallet", "ewallet"],
      transfer: [`transfer_${suffix}`, "Transfer Bank", "bank_transfer"],
      custom: [`custom_${suffix}`, "Mesin EDC", "custom"],
    }[kind];
    setAdding(false);
    setEditing({
      index: -1,
      isNew: true,
      draft: {
        code,
        display_name: name,
        category: "manual",
        verification_type: "manual",
        channel: kind === "custom" ? "offline" : "online",
        provider,
        instructions: "",
        is_active: true,
        sort_order: items.length + 1,
        metadata: {},
      },
    });
  };

  // Simpan otomatis: API menyimpan daftar utuh. Gagal → kembalikan state lama.
  const persist = async (next: Method[], okMsg?: string): Promise<boolean> => {
    const prev = items;
    setItems(next);
    setSaving(true);
    try {
      const res = await api.put("/admin/payment-methods", { items: gated(next, gatewayReady) });
      const list: Method[] = Array.isArray(res.data?.items) && res.data.items.length ? res.data.items : next;
      setItems(gated(list, gatewayReady));
      if (okMsg) toast.success(okMsg);
      return true;
    } catch (e) {
      setItems(prev);
      toast.error((e as AxiosError<{ error?: string }>).response?.data?.error || "Gagal menyimpan");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveEditing = async () => {
    if (!editing) return;
    const next = editing.isNew
      ? [...items, editing.draft]
      : items.map((m, i) => (i === editing.index ? editing.draft : m));
    if (await persist(next, editing.isNew ? "Metode ditambahkan" : "Perubahan disimpan")) setEditing(null);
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
  // Bayar di tempat = tunai + manual OFFLINE (mis. QRIS/Debit EDC).
  const onsite = indexed.filter(([, m]) => isCash(m) || (isManual(m) && (m.channel || "").toLowerCase() === "offline"));
  // Transfer & QRIS manual = manual ONLINE (customer transfer + unggah bukti).
  const manual = indexed.filter(([, m]) => isManual(m) && (m.channel || "").toLowerCase() !== "offline");
  // Gateway BYO lama dipensiunkan → hanya tampil bila masih aktif.
  const legacy = indexed.filter(([, m]) => isGateway(m) && m.is_active);
  const activeNames = [
    ...(bpayActive ? ["QRIS otomatis"] : []),
    ...items.filter((m) => m.is_active).map((m) => m.display_name || m.code),
  ];

  const toggle = (i: number, v: boolean) => {
    const m = items[i];
    if (v && incompleteReason({ ...m, is_active: true })) {
      setEditing({ index: i, draft: { ...m, is_active: true }, isNew: false });
      return;
    }
    const name = m.display_name || m.code;
    void persist(
      items.map((x, idx) => (idx === i ? { ...x, is_active: v } : x)),
      v ? `${name} diaktifkan` : `${name} dinonaktifkan`,
    );
  };
  const group = (rows: (readonly [number, Method])[]) => (
    <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-[#0f0f17]">
      {rows.map(([i, m]) => (
        <MethodRow
          key={m.code}
          method={m}
          onToggle={(v) => toggle(i, v)}
          onEdit={isManual(m) ? () => setEditing({ index: i, draft: m, isNew: false }) : undefined}
        />
      ))}
    </div>
  );
  const editReason = editing ? incompleteReason({ ...editing.draft, is_active: true }) : null;

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-10">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold text-slate-950 dark:text-white">Metode Pembayaran</h1>
        {saving ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : null}
      </div>
      <PlanFeatureCallout
        input={user || {}}
        title="Metode bayar"
        description="Atur cara customer membayar booking & pesanan."
        requirement={{ anyFeatures: ["payment_method_management", "manual_payment_verification"] }}
      />
      {locked ? null : (
        <>
          <div
            className={cn(
              "flex items-start gap-2.5 rounded-2xl p-3.5",
              activeNames.length ? "bg-blue-50 dark:bg-blue-500/10" : "bg-amber-50 dark:bg-amber-500/10",
            )}
          >
            {activeNames.length ? (
              <CheckCircle2 className="mt-0.5 h-[18px] w-[18px] shrink-0 text-blue-600" />
            ) : (
              <AlertCircle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-amber-600" />
            )}
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-950 dark:text-white">
                {activeNames.length ? "Pelanggan bisa bayar pakai" : "Belum ada metode aktif"}
              </div>
              <div className="text-sm leading-snug text-slate-600 dark:text-slate-300">
                {activeNames.length ? activeNames.join(" · ") : "Aktifkan minimal satu metode di bawah."}
              </div>
            </div>
          </div>

          {/* Bookinaja Pay (QiosPay): tampil utk tenant yg dibuka programnya (pilot). */}
          {bpayOpen ? (
          <div className="space-y-2">
            <Section label="QRIS otomatis" sub="Lunas otomatis tanpa cek bukti" />
            <Link
              href="/admin/settings/bookinaja-pay"
              className={cn(
                "flex items-center gap-3 rounded-2xl border p-3.5 transition hover:shadow-sm",
                bpayActive
                  ? "border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10"
                  : "border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]",
              )}
            >
              <span
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                  bpayActive ? "bg-emerald-500/15 text-emerald-600" : "bg-blue-50 text-blue-600 dark:bg-blue-500/10",
                )}
              >
                <QrCode className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-slate-950 dark:text-white">
                  {bpayActive ? "QRIS otomatis aktif" : "Aktifkan QRIS otomatis"}
                </span>
                <span className="block text-xs text-slate-500">
                  {bpayActive
                    ? "Online & kasir · lunas tercatat sendiri, dana masuk saldo"
                    : "Pelanggan scan QRIS, lunas otomatis, tanpa cek bukti transfer"}
                </span>
              </span>
              <ChevronRight className="h-5 w-5 text-slate-400" />
            </Link>
          </div>
          ) : null}

          <div className="space-y-2">
            <Section label="Bayar di tempat" sub="Diterima langsung di kasir" />
            {group(onsite)}
          </div>

          <div className="space-y-2">
            <Section label="Transfer & QRIS manual" sub="Pelanggan transfer lalu unggah bukti, kamu verifikasi" />
            {manual.length ? group(manual) : null}
            <Button
              variant="outline"
              onClick={() => setAdding(true)}
              className="h-12 w-full gap-2 rounded-2xl bg-white font-extrabold text-blue-600 dark:bg-transparent"
            >
              <Plus className="h-4 w-4" />
              Tambah metode
            </Button>
          </div>

          {legacy.length ? (
            <div className="space-y-2">
              <Section label="Gateway lama" sub="Akan dipensiunkan, beralih ke QRIS otomatis" />
              {group(legacy)}
            </div>
          ) : null}
        </>
      )}

      {/* Pilih jenis metode baru */}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tambah metode</DialogTitle>
            <DialogDescription>Pilih jenis, detailnya diisi di langkah berikut.</DialogDescription>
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

      {/* Editor detail metode */}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          {editing ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  {editing.isNew ? `Tambah ${editing.draft.display_name}` : `Ubah ${editing.draft.display_name || editing.draft.code}`}
                </DialogTitle>
              </DialogHeader>
              <MethodFields
                method={editing.draft}
                onChange={(p) =>
                  setEditing((cur) =>
                    cur
                      ? {
                          ...cur,
                          draft: { ...cur.draft, ...p, metadata: { ...(cur.draft.metadata || {}), ...(p.metadata || {}) } },
                        }
                      : cur,
                  )
                }
              />
              {editReason ? (
                <div className="flex items-start gap-1.5 text-xs text-slate-500">
                  <Info className="mt-px h-3.5 w-3.5 shrink-0" />
                  Untuk menyimpan: {editReason}.
                </div>
              ) : null}
              <DialogFooter className="gap-2 sm:justify-between">
                {!editing.isNew ? (
                  <Button variant="outline" className="text-red-600" onClick={() => setDeleting(editing.index)}>
                    <Trash2 className="mr-1.5 h-4 w-4" /> Hapus
                  </Button>
                ) : (
                  <span />
                )}
                <Button disabled={Boolean(editReason) || saving} onClick={() => void saveEditing()}>
                  {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                  {editing.isNew ? "Tambah & aktifkan" : "Simpan"}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Konfirmasi hapus */}
      <Dialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Hapus metode?</DialogTitle>
            <DialogDescription>
              &ldquo;{deleting !== null ? items[deleting]?.display_name || items[deleting]?.code : ""}&rdquo; tidak akan muncul lagi
              sebagai pilihan bayar.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Batal
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleting !== null) {
                  const idx = deleting;
                  setEditing(null);
                  void persist(
                    items.filter((_, i) => i !== idx),
                    "Metode dihapus",
                  );
                }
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

function MethodRow({
  method: m,
  onToggle,
  onEdit,
}: {
  method: Method;
  onToggle: (v: boolean) => void;
  onEdit?: () => void;
}) {
  const reason = incompleteReason(m);
  const meta = m.metadata || {};
  const kind = manualKind(m);
  const summary = isCash(m)
    ? "Tunai di kasir"
    : kind === "qris"
      ? t(meta.qr_image_url) ? "QR terpasang" : "QRIS statis"
      : kind === "custom"
        ? (m.channel || "").toLowerCase() === "offline" ? "Dicatat di kasir" : "Dibayar dari HP pelanggan"
        : [t(meta.bank_name), t(meta.account_number), t(meta.account_name) && `a.n. ${t(meta.account_name)}`].filter(Boolean).join(" · ") ||
          "Aktif";
  const sub = reason ? `Belum lengkap: ${reason}` : !m.is_active ? "Nonaktif" : summary;
  return (
    <div
      role={onEdit ? "button" : undefined}
      tabIndex={onEdit ? 0 : undefined}
      onClick={onEdit}
      onKeyDown={(e) => onEdit && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onEdit())}
      className={cn("flex items-center gap-3 px-3.5 py-3", onEdit && "cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.03]")}
    >
      <span
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
          m.is_active ? "bg-blue-50 text-blue-600 dark:bg-blue-500/10" : "bg-slate-100 text-slate-400 dark:bg-white/5",
        )}
      >
        {createElement(iconFor(m), { className: "h-5 w-5" })}
      </span>
      <div className="min-w-0 flex-1">
        <div className={cn("truncate text-sm font-bold", m.is_active ? "text-slate-950 dark:text-white" : "text-slate-500")}>
          {m.display_name || m.code}
        </div>
        <div className={cn("truncate text-xs", reason ? "text-red-600" : "text-slate-500")}>{sub}</div>
      </div>
      <span onClick={(e) => e.stopPropagation()} className="flex items-center">
        <Switch checked={m.is_active} onCheckedChange={onToggle} />
      </span>
      {onEdit ? <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" /> : <span className="w-4" />}
    </div>
  );
}

function Section({ label, sub }: { label: string; sub: string }) {
  return (
    <div className="px-0.5 pt-2">
      <div className="text-sm font-bold text-slate-950 dark:text-white">{label}</div>
      <div className="text-xs text-slate-500">{sub}</div>
    </div>
  );
}

function iconFor(m: Method): LucideIcon {
  if (isGateway(m)) return KeyRound;
  if (isCash(m)) return Wallet;
  return { qris: QrCode, ewallet: Wallet, transfer: Landmark, custom: SlidersHorizontal }[manualKind(m)];
}

// Field detail metode manual sesuai jenis (dipakai di dialog editor).
function MethodFields({
  method: m,
  onChange,
}: {
  method: Method;
  onChange: (p: Partial<Method> & { metadata?: Meta }) => void;
}) {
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
    <div>
      {(
        <div className="space-y-2.5">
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
      )}
    </div>
  );
}

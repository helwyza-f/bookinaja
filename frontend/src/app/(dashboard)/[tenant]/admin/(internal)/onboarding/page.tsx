"use client";

// Guided Setup Flow (Lapis A) — walkthrough terpandu pasca create workspace.
// Ganti daftar-tautan statis dengan alur fokus satu-langkah-per-waktu:
// mini-form inline (info usaha / identitas / visual / pembayaran), progres
// hidup, auto-advance ke langkah incomplete berikutnya, perayaan saat terbit.
// Kontrak: GET /admin/tenant/onboarding-summary (steps mode-aware + can_publish
// + guided_setup_done), GET/PUT /admin/profile, PUT /admin/payment-methods,
// POST /admin/tenant/publish, POST /admin/tenant/onboarding/guided-done.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  CreditCard,
  ExternalLink,
  PartyPopper,
  QrCode,
  Rocket,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SingleImageUpload } from "@/components/upload/single-image-upload";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  defaultTenantProfile,
  type TenantProfile,
} from "../settings/bisnis/sections/types";

type Step = {
  id: string;
  label: string;
  description: string;
  href: string;
  complete: boolean;
  required: boolean;
};

type OnboardingSummary = {
  steps: Step[];
  progress_percent: number;
  is_published: boolean;
  can_publish: boolean;
  guided_setup_done: boolean;
};

type PaymentMethodItem = {
  code: string;
  display_name: string;
  category: string;
  verification_type: string;
  provider: string;
  instructions: string;
  is_active: boolean;
  sort_order: number;
  metadata?: Record<string, unknown> | null;
};

export default function GuidedOnboardingPage() {
  const router = useRouter();
  const [summary, setSummary] = useState<OnboardingSummary | null>(null);
  const [profile, setProfile] = useState<TenantProfile>(defaultTenantProfile);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [celebrate, setCelebrate] = useState(false);

  const fetchAll = useCallback(async () => {
    const [profileRes, summaryRes] = await Promise.all([
      api.get("/admin/profile"),
      api.get<OnboardingSummary>("/admin/tenant/onboarding-summary"),
    ]);
    setProfile({ ...defaultTenantProfile, ...(profileRes.data || {}) });
    setSummary(summaryRes.data || null);
    return summaryRes.data || null;
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const s = await fetchAll();
        // Mulai di langkah wajib pertama yang belum selesai.
        const firstIncomplete = s?.steps.find((x) => x.required && !x.complete);
        setActiveId(firstIncomplete?.id ?? s?.steps[0]?.id ?? null);
      } catch {
        toast.error("Gagal memuat setup");
      } finally {
        setLoading(false);
      }
    })();
  }, [fetchAll]);

  const steps = summary?.steps ?? [];
  const requiredSteps = steps.filter((s) => s.required);
  const doneRequired = requiredSteps.filter((s) => s.complete).length;
  const progress =
    summary?.progress_percent ??
    (requiredSteps.length
      ? Math.round((doneRequired / requiredSteps.length) * 100)
      : 0);
  const activeStep = steps.find((s) => s.id === activeId) ?? null;

  // Setelah aksi: refresh summary, lalu lompat ke langkah wajib berikutnya yang
  // belum selesai (auto-advance). Bila semua wajib beres, biarkan di layar terbit.
  const advance = useCallback(
    (fresh: OnboardingSummary | null, currentId: string) => {
      if (!fresh) return;
      const order = fresh.steps.map((s) => s.id);
      const idx = order.indexOf(currentId);
      const nextIncomplete =
        fresh.steps.slice(idx + 1).find((s) => s.required && !s.complete) ||
        fresh.steps.find((s) => s.required && !s.complete);
      if (nextIncomplete) setActiveId(nextIncomplete.id);
    },
    [],
  );

  const saveProfile = useCallback(
    async (patch: Partial<TenantProfile>, stepId: string) => {
      setSaving(true);
      try {
        const next = { ...profile, ...patch };
        const res = await api.put("/admin/profile", next);
        setProfile({ ...defaultTenantProfile, ...(res.data?.data || next) });
        const fresh = await fetchAll();
        toast.success("Tersimpan.");
        advance(fresh, stepId);
      } catch {
        toast.error("Gagal menyimpan");
      } finally {
        setSaving(false);
      }
    },
    [profile, fetchAll, advance],
  );

  const recheck = useCallback(
    async (stepId: string) => {
      try {
        const fresh = await fetchAll();
        const step = fresh?.steps.find((s) => s.id === stepId);
        if (step?.complete) {
          toast.success("Langkah selesai!");
          advance(fresh, stepId);
        } else {
          toast.info("Belum terdeteksi selesai. Pastikan sudah tersimpan.");
        }
      } catch {
        toast.error("Gagal memuat status");
      }
    },
    [fetchAll, advance],
  );

  const publish = useCallback(async () => {
    setPublishing(true);
    try {
      await api.post("/admin/tenant/publish");
      setCelebrate(true);
      await fetchAll();
      toast.success("Bisnismu terbit! 🎉");
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Gagal menerbitkan";
      toast.error(msg);
    } finally {
      setPublishing(false);
    }
  }, [fetchAll]);

  const finishGuided = useCallback(async () => {
    try {
      await api.post("/admin/tenant/onboarding/guided-done", { done: true });
    } catch {
      // Non-kritis: tetap arahkan ke dashboard.
    }
    router.push("/admin/dashboard");
  }, [router]);

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <div className="h-8 w-56 animate-pulse rounded bg-slate-100 dark:bg-white/5" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  const allRequiredDone = requiredSteps.length > 0 && doneRequired === requiredSteps.length;

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-20">
      {/* Header + progres */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
            {summary?.is_published ? "Bisnismu sudah tayang" : "Ayo siapkan bisnismu"}
          </h1>
          <Button variant="ghost" size="sm" onClick={() => void finishGuided()}>
            Lewati dulu
          </Button>
        </div>
        <div className="flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-[var(--bookinaja-500)] transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
          <span className="shrink-0 text-sm font-semibold text-slate-600 dark:text-slate-300">
            {doneRequired}/{requiredSteps.length} · {progress}%
          </span>
        </div>
      </div>

      {/* Rail langkah */}
      <div className="flex flex-wrap gap-2">
        {steps.map((s, i) => {
          const active = s.id === activeId;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setActiveId(s.id)}
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                active
                  ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]"
                  : s.complete
                    ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300"
                    : "border-slate-200 bg-white text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400",
              )}
            >
              <span
                className={cn(
                  "flex h-4 w-4 items-center justify-center rounded-full text-[10px]",
                  s.complete
                    ? "bg-emerald-500 text-white"
                    : "bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300",
                )}
              >
                {s.complete ? <Check className="h-3 w-3" /> : i + 1}
              </span>
              {s.label}
              {!s.required ? (
                <span className="text-[9px] font-medium uppercase opacity-60">opsional</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Kartu langkah aktif */}
      {activeStep ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#0f0f17]">
          <h2 className="text-lg font-bold text-slate-950 dark:text-white">
            {activeStep.label}
            {activeStep.complete ? (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 align-middle text-xs font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                <Check className="h-3 w-3" /> Selesai
              </span>
            ) : null}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {activeStep.description}
          </p>

          <div className="mt-4">
            <StepEditor
              step={activeStep}
              profile={profile}
              saving={saving}
              onSaveProfile={saveProfile}
              onRecheck={recheck}
            />
          </div>
        </div>
      ) : null}

      {/* Terbit / selesai */}
      {summary?.is_published ? (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-5 text-center dark:border-emerald-500/40 dark:bg-emerald-500/10">
          <PartyPopper className="mx-auto h-9 w-9 text-emerald-600 dark:text-emerald-400" />
          <p className="mt-2 text-base font-bold text-emerald-800 dark:text-emerald-200">
            Bisnismu sudah tayang ke pelanggan!
          </p>
          <Button className="mt-4" onClick={() => void finishGuided()}>
            Ke dashboard <ArrowRight className="ml-1.5 h-4 w-4" />
          </Button>
        </div>
      ) : (
        <div
          className={cn(
            "rounded-2xl border p-5",
            allRequiredDone
              ? "border-[var(--bookinaja-500)]/60 bg-[var(--bookinaja-50)] dark:bg-[rgba(74,141,255,0.1)]"
              : "border-dashed border-slate-300 dark:border-white/15",
          )}
        >
          <div className="flex items-center gap-3">
            <Rocket
              className={cn(
                "h-7 w-7 shrink-0",
                allRequiredDone
                  ? "text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-200)]"
                  : "text-slate-400",
              )}
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {allRequiredDone
                  ? "Semua langkah wajib beres — terbitkan sekarang!"
                  : "Selesaikan langkah wajib untuk bisa terbit"}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Bisnis hanya muncul ke pelanggan setelah diterbitkan.
              </p>
            </div>
            <Button
              disabled={!allRequiredDone || publishing}
              onClick={() => void publish()}
              className="shrink-0"
            >
              {publishing ? "Menerbitkan…" : "Terbitkan"}
            </Button>
          </div>
        </div>
      )}

      {celebrate ? (
        <p className="text-center text-sm text-slate-400">🎉🎉🎉</p>
      ) : null}
    </div>
  );
}

// ── Editor per langkah ──────────────────────────────────────────────────────
function StepEditor({
  step,
  profile,
  saving,
  onSaveProfile,
  onRecheck,
}: {
  step: Step;
  profile: TenantProfile;
  saving: boolean;
  onSaveProfile: (patch: Partial<TenantProfile>, stepId: string) => void;
  onRecheck: (stepId: string) => void;
}) {
  switch (step.id) {
    case "business_info":
      return <BusinessInfoEditor step={step} profile={profile} saving={saving} onSave={onSaveProfile} />;
    case "identity":
      return <IdentityEditor step={step} profile={profile} saving={saving} onSave={onSaveProfile} />;
    case "visual":
      return <VisualEditor step={step} profile={profile} saving={saving} onSave={onSaveProfile} />;
    case "payments":
      return <PaymentsEditor step={step} onRecheck={onRecheck} />;
    case "resources":
      return <ResourcesEditor step={step} onRecheck={onRecheck} />;
    default:
      // Langkah berat lain (produk kasir, verifikasi email): buka setelan lalu cek.
      return <DeepLinkEditor step={step} onRecheck={onRecheck} />;
  }
}

function FieldSaveBar({ saving, onSave }: { saving: boolean; onSave: () => void }) {
  return (
    <Button className="mt-4" disabled={saving} onClick={onSave}>
      {saving ? "Menyimpan…" : "Simpan & lanjut"}
      {!saving ? <ArrowRight className="ml-1.5 h-4 w-4" /> : null}
    </Button>
  );
}

function BusinessInfoEditor({
  step,
  profile,
  saving,
  onSave,
}: {
  step: Step;
  profile: TenantProfile;
  saving: boolean;
  onSave: (patch: Partial<TenantProfile>, stepId: string) => void;
}) {
  const [name, setName] = useState(profile.name || "");
  const [category, setCategory] = useState(profile.business_category || "");
  const [type, setType] = useState(profile.business_type || "");
  const needsLocation =
    step.description.toLowerCase().includes("peta") &&
    !(profile.latitude && profile.longitude);

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label>Nama usaha</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Kopi Senja" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Bidang usaha</Label>
          <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="mis. Kafe" />
        </div>
        <div className="space-y-1.5">
          <Label>Tipe (opsional)</Label>
          <Input value={type} onChange={(e) => setType(e.target.value)} placeholder="mis. Coffee shop" />
        </div>
      </div>
      {needsLocation ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          Titik peta belum diatur.{" "}
          <Link href="/admin/settings/bisnis" className="font-semibold underline">
            Pilih titik lokasi di peta
          </Link>{" "}
          (buka setelan, lalu kembali ke sini).
        </div>
      ) : null}
      <FieldSaveBar
        saving={saving}
        onSave={() =>
          onSave(
            { name: name.trim(), business_category: category.trim(), business_type: type.trim() },
            step.id,
          )
        }
      />
    </div>
  );
}

function IdentityEditor({
  step,
  profile,
  saving,
  onSave,
}: {
  step: Step;
  profile: TenantProfile;
  saving: boolean;
  onSave: (patch: Partial<TenantProfile>, stepId: string) => void;
}) {
  const [tagline, setTagline] = useState(profile.tagline || "");
  const [slogan, setSlogan] = useState(profile.slogan || "");
  const [about, setAbout] = useState(profile.about_us || "");
  const [wa, setWa] = useState(profile.whatsapp_number || "");
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label>Tagline (judul besar)</Label>
        <Input value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="mis. Ngopi santai tiap hari" />
      </div>
      <div className="space-y-1.5">
        <Label>Slogan (teks kecil)</Label>
        <Input value={slogan} onChange={(e) => setSlogan(e.target.value)} placeholder="mis. Kopi lokal terbaik" />
      </div>
      <div className="space-y-1.5">
        <Label>Tentang bisnis</Label>
        <Textarea value={about} onChange={(e) => setAbout(e.target.value)} rows={3} placeholder="Ceritakan singkat tentang bisnismu…" />
      </div>
      <div className="space-y-1.5">
        <Label>WhatsApp bisnis</Label>
        <Input value={wa} onChange={(e) => setWa(e.target.value)} inputMode="tel" placeholder="mis. 08123456789" />
      </div>
      <FieldSaveBar
        saving={saving}
        onSave={() =>
          onSave(
            { tagline: tagline.trim(), slogan: slogan.trim(), about_us: about.trim(), whatsapp_number: wa.trim() },
            step.id,
          )
        }
      />
    </div>
  );
}

function VisualEditor({
  step,
  profile,
  saving,
  onSave,
}: {
  step: Step;
  profile: TenantProfile;
  saving: boolean;
  onSave: (patch: Partial<TenantProfile>, stepId: string) => void;
}) {
  const [logo, setLogo] = useState(profile.logo_url || "");
  const [banner, setBanner] = useState(profile.banner_url || "");
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label className="mb-1.5 block">Logo</Label>
          <SingleImageUpload value={logo} onChange={setLogo} label="Logo" emptyTitle="Upload logo" emptyHint="PNG/JPG" aspect="square" />
        </div>
        <div>
          <Label className="mb-1.5 block">Banner</Label>
          <SingleImageUpload value={banner} onChange={setBanner} label="Banner" emptyTitle="Upload banner" emptyHint="PNG/JPG" aspect="video" />
        </div>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">Minimal salah satu (logo atau banner) sudah cukup.</p>
      <FieldSaveBar saving={saving} onSave={() => onSave({ logo_url: logo, banner_url: banner }, step.id)} />
    </div>
  );
}

// Aktifkan metode manual (transfer / QRIS) tanpa keluar alur — logika sejajar
// dengan PaymentSetupNudge.
function PaymentsEditor({ step, onRecheck }: { step: Step; onRecheck: (id: string) => void }) {
  const [type, setType] = useState<"bank_transfer" | "qris_static">("bank_transfer");
  const [bankName, setBankName] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [qrUrl, setQrUrl] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    let meta: Record<string, unknown>;
    if (type === "bank_transfer") {
      if (!bankName.trim() || !accountName.trim() || !accountNumber.trim()) {
        toast.error("Nama bank, pemilik, dan nomor rekening wajib diisi.");
        return;
      }
      meta = { bank_name: bankName.trim(), account_name: accountName.trim(), account_number: accountNumber.trim() };
    } else {
      if (!qrUrl.trim()) {
        toast.error("Upload gambar QRIS dulu.");
        return;
      }
      meta = { qr_image_url: qrUrl.trim() };
    }
    setSaving(true);
    try {
      const res = await api.get("/admin/payment-methods");
      const items = (res.data?.items || []) as PaymentMethodItem[];
      const has = items.some((i) => i.code === type);
      const next = items.map((i) =>
        i.code === type ? { ...i, is_active: true, metadata: { ...(i.metadata || {}), ...meta } } : i,
      );
      if (!has) {
        next.push({
          code: type,
          display_name: type === "bank_transfer" ? "Transfer Bank" : "QRIS Static",
          category: "manual",
          verification_type: "manual",
          provider: type,
          instructions:
            type === "bank_transfer"
              ? "Transfer ke rekening tenant lalu kirim bukti bayar untuk diverifikasi admin."
              : "Scan QRIS tenant lalu kirim bukti bayar untuk diverifikasi admin.",
          is_active: true,
          sort_order: next.length + 1,
          metadata: meta,
        });
      }
      await api.put("/admin/payment-methods", { items: next });
      toast.success("Metode pembayaran aktif.");
      onRecheck(step.id);
    } catch {
      toast.error("Gagal menyimpan. Coba dari halaman Metode Bayar.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {([
          { value: "bank_transfer", label: "Transfer Bank", icon: CreditCard },
          { value: "qris_static", label: "QRIS Statis", icon: QrCode },
        ] as const).map((opt) => {
          const Icon = opt.icon;
          const active = type === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setType(opt.value)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition",
                active
                  ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]"
                  : "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300",
              )}
            >
              <Icon className="h-4 w-4" />
              {opt.label}
            </button>
          );
        })}
      </div>
      {type === "bank_transfer" ? (
        <div className="grid gap-3">
          <div className="space-y-1.5">
            <Label>Nama bank</Label>
            <Input value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="mis. BCA" />
          </div>
          <div className="space-y-1.5">
            <Label>Nama pemilik rekening</Label>
            <Input value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="Sesuai buku tabungan" />
          </div>
          <div className="space-y-1.5">
            <Label>Nomor rekening</Label>
            <Input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} inputMode="numeric" placeholder="1234567890" />
          </div>
        </div>
      ) : (
        <SingleImageUpload value={qrUrl} onChange={setQrUrl} label="Gambar QRIS" emptyTitle="Upload QRIS statis" emptyHint="PNG/JPG • maks 5MB" aspect="square" />
      )}
      <Button className="mt-1" disabled={saving} onClick={() => void save()}>
        {saving ? "Menyimpan…" : "Aktifkan & lanjut"}
      </Button>
    </div>
  );
}

// Inline: buat 1 resource + harga utama tanpa keluar alur. Kelengkapan langkah
// `resources` = ada resource aktif + minimal 1 item main_option.
function ResourcesEditor({ step, onRecheck }: { step: Step; onRecheck: (id: string) => void }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [unit, setUnit] = useState("hour");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const n = name.trim();
    const p = Number(price.trim().replace(/[^0-9]/g, ""));
    if (!n) return toast.warning("Nama unit/layanan wajib diisi");
    if (!(p > 0)) return toast.warning("Harga harus lebih dari 0");
    setSaving(true);
    try {
      const created = await api.post("/resources-all", { name: n });
      const id = created.data?.id || created.data?.data?.id;
      if (!id) throw new Error("no id");
      await api.post(`/resources-all/${id}/items`, {
        name: "Harga standar",
        price: p,
        price_unit: unit,
        item_type: "main_option",
        is_default: true,
      });
      toast.success("Unit & harga dibuat.");
      onRecheck(step.id);
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Gagal membuat unit. Coba dari halaman Resources.";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label>Nama unit / layanan</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Lapangan A / Ruang Meeting" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Harga</Label>
          <Input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="numeric" placeholder="mis. 50000" />
        </div>
        <div className="space-y-1.5">
          <Label>Satuan</Label>
          <Select value={unit} onValueChange={setUnit}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="hour">Per jam</SelectItem>
              <SelectItem value="session">Per sesi</SelectItem>
              <SelectItem value="day">Per hari</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Cukup satu unit untuk mulai. Tambah unit & harga lain nanti di menu Resources.
      </p>
      <Button className="mt-1" disabled={saving} onClick={() => void save()}>
        {saving ? "Menyimpan…" : "Buat & lanjut"}
      </Button>
      <div>
        <Link href={step.href} className="text-xs font-medium text-slate-500 underline dark:text-slate-400">
          Atur lengkap di halaman Resources
        </Link>
      </div>
    </div>
  );
}

function DeepLinkEditor({ step, onRecheck }: { step: Step; onRecheck: (id: string) => void }) {
  return (
    <div className="space-y-3">
      <Link href={step.href}>
        <Button variant="outline">
          Buka pengaturan <ExternalLink className="ml-1.5 h-4 w-4" />
        </Button>
      </Link>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Selesaikan di halaman itu, lalu kembali dan tekan “Saya sudah selesai”.
      </p>
      <Button variant="ghost" size="sm" onClick={() => onRecheck(step.id)}>
        Saya sudah selesai — cek ulang
      </Button>
    </div>
  );
}

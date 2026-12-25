"use client";

// Setup Bisnis - paritas penuh mobile (onboarding_progress_screen.dart).
// Hub: kartu status (belum tayang / siap terbit / tayang) + LANGKAH WAJIB +
// OPSIONAL + (kasir) Terima order customer. Tiap langkah membuka halaman
// setelan yang sudah ada - tak ada form inline di sini.
// Kontrak: GET /admin/tenant/onboarding-summary, POST /admin/tenant/publish,
// POST /admin/tenant/unpublish, GET /admin/tenant/dinein-readiness,
// POST /admin/tenant/fnb-publish.

import { confirmAction } from "@/components/ui/confirm-dialog";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  EyeOff,
  Image as ImageIcon,
  Link2,
  Loader2,
  MailCheck,
  MoreVertical,
  Package,
  QrCode,
  Rocket,
  Store,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { getTenantUrl } from "@/lib/tenant";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { catalogLabels } from "@/lib/category-taxonomy";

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
  is_published: boolean;
  can_publish: boolean;
};

type DineIn = { loaded: boolean; published: boolean; ready: boolean };

const STEP_ICON: Record<string, LucideIcon> = {
  business_info: Store,
  identity: BadgeCheck,
  visual: ImageIcon,
  resources: Package,
  kasir_products: UtensilsCrossed,
  payments: Wallet,
  verify_email: MailCheck,
};

/** Langkah → halaman web (paritas _screenFor mobile). */
function stepHref(s: Step): string {
  switch (s.id) {
    case "business_info":
    case "identity":
    case "visual":
    case "location":
    case "category":
      return `/admin/settings/bisnis?section=${s.id}`;
    case "payments":
      return "/admin/settings/payment-setup";
    default:
      return s.href || "/admin/settings";
  }
}

function errMsg(e: unknown, fallback: string) {
  const r = (e as { response?: { data?: { error?: string; message?: string } } })?.response?.data;
  return r?.error || r?.message || fallback;
}

export default function SetupBisnisPage() {
  const { appMode, kasirEnabled, tenantSlug, tenantCategory, offersSelfOrder } = useAdminSession();
  const posOnly = appMode === "pos_only";
  const labels = catalogLabels(tenantCategory);
  const [summary, setSummary] = useState<OnboardingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dineIn, setDineIn] = useState<DineIn>({ loaded: false, published: false, ready: false });

  const load = useCallback(async () => {
    try {
      const res = await api.get<OnboardingSummary>("/admin/tenant/onboarding-summary");
      setSummary(res.data || null);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
    if (kasirEnabled) {
      try {
        const r = await api.get("/admin/tenant/dinein-readiness");
        setDineIn({ loaded: true, published: r.data?.published === true, ready: r.data?.ready === true });
      } catch {
        setDineIn((d) => ({ ...d, loaded: true }));
      }
    }
  }, [kasirEnabled]);

  useEffect(() => {
    load();
  }, [load]);

  const publicUrl = tenantSlug ? getTenantUrl(tenantSlug, "/") : null;

  const publish = async () => {
    setBusy(true);
    try {
      await api.post("/admin/tenant/publish");
      toast.success("Bisnis diterbitkan", { description: "Sekarang tampil di sisi pelanggan." });
      await load();
    } catch (e) {
      toast.error("Belum bisa diterbitkan", { description: errMsg(e, "Coba lagi.") });
    } finally {
      setBusy(false);
    }
  };

  const unpublish = async () => {
    if (
      !(await confirmAction({ title: "Sembunyikan bisnis?", description: "Bisnismu tidak muncul di direktori dan tidak bisa dipesan pelanggan sampai diterbitkan lagi.", confirmLabel: "Sembunyikan", destructive: true }))
    )
      return;
    setBusy(true);
    try {
      await api.post("/admin/tenant/unpublish");
      toast.success("Bisnis disembunyikan");
      await load();
    } catch (e) {
      toast.error("Gagal menyembunyikan", { description: errMsg(e, "Coba lagi.") });
    } finally {
      setBusy(false);
    }
  };

  const toggleFnb = async (published: boolean) => {
    setBusy(true);
    try {
      await api.post("/admin/tenant/fnb-publish", { published });
      toast.success(published ? "Tayang di Makan di tempat" : "Disembunyikan dari Makan di tempat");
      await load();
    } catch (e) {
      toast.error("Belum bisa tayang", { description: errMsg(e, "Coba lagi.") });
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      toast.success("Link disalin", { description: "Tinggal tempel & bagikan ke pelanggan." });
    } catch {
      toast.error("Gagal menyalin link");
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
      </div>
    );
  }

  if (failed || !summary) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="text-base font-bold text-slate-900 dark:text-white">Gagal memuat</div>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            load();
          }}
          className="mt-3 text-sm font-semibold text-[#174ea6]"
        >
          Coba lagi
        </button>
      </div>
    );
  }

  const required = summary.steps.filter((s) => s.required);
  const optional = summary.steps.filter((s) => !s.required);
  const done = required.filter((s) => s.complete).length;
  const total = required.length;

  // ── Bagian "Makan di tempat" di dalam kartu hero (tayang / siap terbit) ──
  const makanInline = kasirEnabled ? (
    <div className="mt-4 border-t border-white/25 pt-4">
      <div className="flex items-center gap-2.5">
        <UtensilsCrossed className="h-4 w-4 shrink-0 text-white" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-extrabold text-white">
            {dineIn.published ? "Tayang di Makan di tempat" : "Makan di tempat"}
          </div>
          <div className="text-xs leading-snug text-white/80">
            {!dineIn.loaded
              ? "Memeriksa kesiapan…"
              : dineIn.published
                ? "Pelanggan bisa menemukan & pesan dari app."
                : dineIn.ready
                  ? "Opsional: tampil di app pelanggan untuk terima pesanan dine-in."
                  : 'Tandai minimal 1 menu "Ready" untuk bisa tayang di app pelanggan.'}
          </div>
        </div>
        {!dineIn.loaded ? (
          <Loader2 className="h-4 w-4 animate-spin text-white" />
        ) : dineIn.published ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => toggleFnb(false)}
            className="shrink-0 rounded-lg px-2 py-1 text-xs font-extrabold text-white hover:bg-white/10 disabled:opacity-60"
          >
            Sembunyikan
          </button>
        ) : null}
      </div>
      {dineIn.loaded && !dineIn.published && dineIn.ready ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => toggleFnb(true)}
          className="mt-3 w-full rounded-xl bg-white py-2.5 text-sm font-extrabold text-[#15C077] disabled:opacity-60"
        >
          Tayangkan ke Makan di tempat
        </button>
      ) : null}
    </div>
  ) : null;

  let hero: React.ReactNode;
  if (summary.is_published) {
    hero = (
      <div className="rounded-3xl bg-gradient-to-br from-emerald-500 to-[#15C077] p-5 text-white shadow-sm">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/20">
            <Check className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[17px] font-extrabold">
              {posOnly ? "Halaman katalog tayang" : "Bisnismu tayang"}
            </div>
            <div className="mt-0.5 text-sm leading-snug text-white/85">
              {posOnly
                ? `${labels.noun.charAt(0).toUpperCase() + labels.noun.slice(1)}-mu bisa dilihat pelanggan. Bagikan linknya biar makin ramai.`
                : "Pelanggan bisa menemukan & memesan. Bagikan linknya biar makin ramai."}
            </div>
          </div>
          <HeroMenu disabled={busy} onUnpublish={unpublish} />
        </div>
        {publicUrl ? (
          <button
            type="button"
            onClick={copyLink}
            className="mt-4 flex w-full items-center gap-2 rounded-xl bg-white/15 px-3 py-2.5 text-left text-sm font-semibold"
          >
            <Link2 className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{publicUrl.replace(/^https?:\/\//, "")}</span>
            <Copy className="h-4 w-4 shrink-0 opacity-80" />
          </button>
        ) : null}
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={!publicUrl}
            onClick={copyLink}
            className="flex items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-extrabold text-emerald-600 disabled:opacity-60"
          >
            <Link2 className="h-4 w-4" /> Bagikan link
          </button>
          <a
            href={publicUrl || "#"}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-2 rounded-xl border border-white/35 py-3 text-sm font-extrabold text-white"
          >
            <ExternalLink className="h-4 w-4" /> Lihat halaman
          </a>
        </div>
        {makanInline}
      </div>
    );
  } else if (summary.can_publish) {
    hero = (
      <div className="rounded-3xl bg-gradient-to-br from-[#174ea6] to-[#6E93FF] p-5 text-white shadow-sm">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/20">
            <Rocket className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[17px] font-extrabold">Siap terbit! 🎉</div>
            <div className="mt-0.5 text-sm leading-snug text-white/85">
              {posOnly
                ? `Semua langkah wajib beres. Terbitkan halaman katalog ${labels.noun}-mu ke pelanggan.`
                : "Semua langkah wajib beres. Terbitkan agar bisnismu muncul ke pelanggan."}
            </div>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={publish}
          className="mt-4 flex w-full items-center justify-center rounded-xl bg-white py-3.5 text-[15px] font-extrabold text-[#174ea6] disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : posOnly ? "Terbitkan halaman katalog" : "Terbitkan bisnis"}
        </button>
        {makanInline}
      </div>
    );
  } else {
    hero = (
      <div className="flex items-center gap-4 rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950">
        <ProgressRing done={done} total={total} />
        <div className="min-w-0 flex-1">
          <div className="text-lg font-extrabold text-slate-900 dark:text-white">Belum tayang</div>
          <div className="mt-0.5 text-sm leading-snug text-slate-600 dark:text-slate-400">
            {posOnly
              ? `Lengkapi ${total - done} langkah wajib lagi agar halaman katalogmu bisa diterbitkan.`
              : `Lengkapi ${total - done} langkah wajib lagi agar bisnismu bisa diterbitkan & dipesan pelanggan.`}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 pb-10 pt-4 sm:px-0">
      <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Setup Bisnis</h1>
      {hero}

      {required.length ? (
        <section>
          <SectionHeader title="LANGKAH WAJIB" />
          <div className="space-y-2.5">
            {required.map((s, i) => (
              <TaskCard key={s.id} step={s} stepNo={i + 1} />
            ))}
          </div>
        </section>
      ) : null}

      {optional.length ? (
        <section>
          <SectionHeader title="OPSIONAL" />
          <div className="space-y-2.5">
            {optional.map((s) => (
              <TaskCard key={s.id} step={s} />
            ))}
          </div>
        </section>
      ) : null}

      {offersSelfOrder !== false && kasirEnabled && posOnly ? (
        <section>
          <SectionHeader title="TERIMA ORDER CUSTOMER (OPSIONAL)" />
          <Link
            href="/admin/settings/meja"
            className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#edf4ff] dark:bg-blue-500/10">
              <QrCode className="h-5 w-5 text-[#174ea6] dark:text-blue-300" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-extrabold text-slate-900 dark:text-white">Buat titik & QR</div>
              <div className="text-xs leading-snug text-slate-500 dark:text-slate-400">
                Cetak QR per titik/meja agar customer bisa scan & pesan sendiri.
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
          </Link>
        </section>
      ) : null}
    </div>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div className="mb-2.5 text-[11px] font-extrabold tracking-[0.1em] text-slate-500 dark:text-slate-400">
      {title}
    </div>
  );
}

function TaskCard({ step, stepNo }: { step: Step; stepNo?: number }) {
  const done = step.complete;
  const Icon = STEP_ICON[step.id] ?? BadgeCheck;
  return (
    <Link
      href={stepHref(step)}
      className={cn(
        "flex items-center gap-3 rounded-2xl border p-3.5 transition-colors",
        done
          ? "border-emerald-300/60 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10"
          : "border-slate-200 bg-white shadow-[0_3px_8px_rgba(0,0,0,0.03)] hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950",
      )}
    >
      <div
        className={cn(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
          done ? "bg-emerald-500 text-white" : "bg-[#edf4ff] text-[#174ea6] dark:bg-blue-500/10 dark:text-blue-300",
        )}
      >
        {done ? (
          <Check className="h-5 w-5" />
        ) : stepNo ? (
          <span className="text-base font-extrabold">{stepNo}</span>
        ) : (
          <Icon className="h-5 w-5" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div
          className={cn(
            "text-[15px] font-extrabold",
            done ? "text-slate-600 dark:text-slate-300" : "text-slate-900 dark:text-white",
          )}
        >
          {step.label}
        </div>
        <div className="text-xs leading-snug text-slate-500 dark:text-slate-400">{step.description}</div>
      </div>
      <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
    </Link>
  );
}

function ProgressRing({ done, total }: { done: number; total: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const pct = total ? done / total : 0;
  return (
    <div className="relative h-16 w-16 shrink-0">
      <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-slate-100 dark:stroke-slate-800" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          className="stroke-[#174ea6] transition-all"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-sm font-extrabold text-slate-900 dark:text-white">
        {done}/{total}
      </div>
    </div>
  );
}

function HeroMenu({ disabled, onUnpublish }: { disabled: boolean; onUnpublish: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-label="Lainnya"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="rounded-full p-1.5 text-white hover:bg-white/15"
      >
        <MoreVertical className="h-5 w-5" />
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-20 mt-1 w-56 rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onUnpublish();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-900"
            >
              <EyeOff className="h-4 w-4" /> Sembunyikan dari customer
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

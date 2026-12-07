"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, ConciergeBell, ListChecks, Rocket, Store, X, type LucideIcon } from "lucide-react";
import api from "@/lib/api";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { catalogLabels, selfOrderBoardLabel } from "@/lib/category-taxonomy";

export type SetupStep = {
  id: string;
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  complete: boolean;
  required?: boolean;
};

// Tombol per langkah - kata kerja spesifik lebih jelas dari "Lanjut setup".
const ACTION_LABEL: Record<string, string> = {
  business_info: "Isi info usaha",
  identity: "Lengkapi profil",
  visual: "Unggah logo",
  resources: "Tambah layanan",
  kasir_products: "Tambah menu",
  payments: "Atur pembayaran",
  verify_email: "Verifikasi email",
};

// Checklist setup owner (gaya "Setup Studio Kamu"): hanya langkah yang BELUM
// beres yang tampil sebagai kartu; yang sudah beres dirangkum satu baris.
export function SetupChecklist({ steps, onDismiss }: { steps: SetupStep[]; onDismiss: () => void }) {
  const required = steps.filter((s) => s.required !== false);
  const requiredDone = required.filter((s) => s.complete).length;
  const done = steps.filter((s) => s.complete);
  const todoRequired = required.filter((s) => !s.complete);
  const todoOptional = steps.filter((s) => s.required === false && !s.complete);
  const pct = required.length ? Math.round((requiredDone / required.length) * 100) : 100;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-4 dark:border-slate-800 sm:px-5">
        <div>
          <h2 className="text-base font-semibold text-slate-950 dark:text-white">Siapkan usahamu</h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Selesaikan langkah di bawah supaya pelanggan bisa mulai booking & bayar.
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Sembunyikan checklist"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-3 px-4 py-4 sm:px-5">
        <div className="flex items-center gap-3">
          <div className="h-2 flex-1 rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${Math.max(pct, 4)}%` }}
            />
          </div>
          <span className="shrink-0 text-xs font-semibold text-emerald-600">
            {requiredDone}/{required.length} langkah wajib
          </span>
        </div>

        {done.length ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            <CheckCircle2 className="-mt-0.5 mr-1 inline h-3.5 w-3.5 text-emerald-500" />
            Sudah beres: <span className="font-medium text-emerald-600">{done.map((s) => s.label).join(", ")}</span>
          </p>
        ) : null}

        <div className="space-y-2">
          {todoRequired.map((step) => (
            <StepRow key={step.id} step={step} />
          ))}
        </div>

        {todoOptional.length ? (
          <div className="space-y-2 pt-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Opsional, bisa nanti</p>
            {todoOptional.map((step) => (
              <StepRow key={step.id} step={step} subtle />
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

// Langkah yang semuanya ke halaman Website → buka tab yang tepat via ?section=.
function stepHref(step: SetupStep) {
  if (step.href === "/admin/settings/bisnis" || step.href === "/admin/brand") {
    return `${step.href}?section=${encodeURIComponent(step.id)}`;
  }
  return step.href;
}

function StepRow({ step, subtle }: { step: SetupStep; subtle?: boolean }) {
  const Icon = step.icon;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
          subtle ? "bg-slate-100 text-slate-500 dark:bg-slate-900" : "bg-blue-50 text-[var(--bookinaja-600)] dark:bg-blue-500/10"
        }`}
      >
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-slate-950 dark:text-white">{step.label}</div>
        <div className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">{step.description}</div>
      </div>
      <Link
        href={stepHref(step)}
        prefetch={false}
        className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold ${
          subtle
            ? "border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            : "bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
        }`}
      >
        <span className="hidden sm:inline">{ACTION_LABEL[step.id] || "Buka"}</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

/**
 * Kartu ringkas setup di Beranda - paritas penuh mobile (_SetupStatusCard
 * dashboard.dart). Ketuk → /admin/onboarding. Kasir-saja: setelah setup
 * beres, berubah jadi ajakan "Pesan di Meja/Mandiri" (bisa ditutup).
 */
export function SetupCard({
  steps,
  posOnly,
  canPublish,
  isPublished,
}: {
  steps: SetupStep[];
  posOnly: boolean;
  canPublish: boolean;
  isPublished: boolean;
}) {
  const { tenantCategory, tenantSlug, offersSelfOrder } = useAdminSession();
  const required = steps.filter((s) => s.required !== false);
  const done = required.filter((s) => s.complete).length;
  const total = required.length;
  const kasirSetupDone = posOnly && total > 0 && done >= total;
  const nudgeKey = `bk_kasir_nudge_dismissed:${tenantSlug || ""}`;

  const [fnbLoaded, setFnbLoaded] = useState(false);
  const [fnbPublished, setFnbPublished] = useState(false);
  const [nudgeDismissed, setNudgeDismissed] = useState(false);

  useEffect(() => {
    setNudgeDismissed(window.localStorage.getItem(nudgeKey) === "1");
  }, [nudgeKey]);

  useEffect(() => {
    if (!kasirSetupDone) return;
    let alive = true;
    api
      .get("/admin/tenant/dinein-readiness")
      .then((r) => {
        if (!alive) return;
        setFnbPublished(r.data?.published === true);
        setFnbLoaded(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [kasirSetupDone]);

  if (total === 0) return null;
  if (posOnly) {
    if (kasirSetupDone && (fnbPublished || !fnbLoaded || nudgeDismissed)) return null;
  } else if (isPublished) {
    return null;
  }

  if (offersSelfOrder !== false && kasirSetupDone && !fnbPublished) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-[#174ea6] bg-[#edf4ff] px-4 py-3.5 dark:bg-blue-500/10">
        <Link href="/admin/settings/terima-pesanan" className="flex min-w-0 flex-1 items-center gap-3">
          <ConciergeBell className="h-5 w-5 shrink-0 text-[#174ea6] dark:text-blue-300" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              Kasir siap. Terima order dari customer?
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Aktifkan &quot;{selfOrderBoardLabel(tenantCategory)}&quot; agar customer bisa pesan sendiri (QR/app).
            </div>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
        </Link>
        <button
          type="button"
          aria-label="Tutup"
          onClick={() => {
            window.localStorage.setItem(nudgeKey, "1");
            setNudgeDismissed(true);
          }}
          className="shrink-0 rounded-full p-1 text-slate-400 hover:bg-white/60 hover:text-slate-600"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  const ready = !posOnly && canPublish;
  const Icon = posOnly ? ListChecks : ready ? Rocket : Store;
  const title = posOnly
    ? "Selesaikan setup kasir"
    : ready
      ? "Siap terbit, bisnismu belum tayang"
      : "Bisnismu belum tayang";
  const subtitle = posOnly
    ? `Lengkapi ${done}/${total} langkah: ${catalogLabels(tenantCategory).noun} & pembayaran`
    : ready
      ? "Terbitkan agar muncul ke pelanggan"
      : `Lengkapi ${done}/${total} langkah wajib untuk terbit`;

  return (
    <Link
      href="/admin/onboarding"
      className={`flex items-center gap-3 rounded-2xl border px-4 py-3.5 transition-colors ${
        ready
          ? "border-[#174ea6] bg-[#edf4ff] dark:bg-blue-500/10"
          : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950"
      }`}
    >
      <Icon className="h-5 w-5 shrink-0 text-[#174ea6] dark:text-blue-300" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-slate-900 dark:text-white">{title}</div>
        <div className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</div>
      </div>
      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
    </Link>
  );
}

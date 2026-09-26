"use client";

// Setup Pembayaran (wizard progres) — paritas dengan mobile
// `payment_setup_wizard_screen.dart`. Hero kesiapan + langkah WAJIB (metode
// manual transfer/QRIS) + OPSIONAL (payment gateway otomatis). Kesiapan =
// ada minimal satu jalur online aktif; gateway TIDAK dihitung sebagai syarat.
// Status: GET /admin/payment-setup/status → { data: { has_online, manual_usable, gateway_usable } }.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Pencil,
  Store,
  Wallet,
  WifiOff,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type PaymentSetupStatus = {
  has_online: boolean;
  manual_usable: boolean;
  gateway_usable: boolean;
};

const MANUAL_PATH = "/admin/settings/payment-methods";
const GATEWAY_PATH = "/admin/settings/payment-gateway";

export default function PaymentSetupWizardPage() {
  const [status, setStatus] = useState<PaymentSetupStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/admin/payment-setup/status");
      const data = (res.data?.data ?? res.data) as PaymentSetupStatus;
      setStatus({
        has_online: Boolean(data?.has_online),
        manual_usable: Boolean(data?.manual_usable),
        gateway_usable: Boolean(data?.gateway_usable),
      });
    } catch {
      setError("Gagal memuat status pembayaran");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Refresh progres saat balik ke tab (mis. setelah mengatur metode/gateway),
  // meniru auto-reload mobile begitu keluar dari layar setting.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-16">
      <div className="flex items-center gap-2">
        <Link
          href="/admin/settings/pembayaran"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/5"
          aria-label="Kembali"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
            Setup Pembayaran
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Pastikan minimal satu jalur pembayaran online aktif.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          <div className="h-24 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
          <div className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
          <div className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 py-14 text-center dark:border-white/15">
          <WifiOff className="h-10 w-10 text-slate-400" />
          <p className="text-sm text-slate-500 dark:text-slate-400">{error}</p>
          <Button variant="outline" onClick={() => void load()}>
            Coba lagi
          </Button>
        </div>
      ) : status ? (
        <>
          {/* Hero kesiapan — gateway tak dihitung sebagai syarat. */}
          <div
            className={cn(
              "flex items-start gap-3 rounded-2xl border p-4",
              status.has_online
                ? "border-emerald-500/60 bg-emerald-50 dark:bg-emerald-500/10"
                : "border-[var(--bookinaja-500)]/60 bg-[var(--bookinaja-50)] dark:bg-[rgba(74,141,255,0.12)]",
            )}
          >
            {status.has_online ? (
              <Check className="mt-0.5 h-7 w-7 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Store className="mt-0.5 h-7 w-7 shrink-0 text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-200)]" />
            )}
            <div className="min-w-0">
              <div
                className={cn(
                  "text-base font-extrabold",
                  status.has_online
                    ? "text-emerald-700 dark:text-emerald-300"
                    : "text-slate-900 dark:text-white",
                )}
              >
                {status.has_online
                  ? "Siap terima pembayaran online"
                  : "Belum bisa terima pembayaran online"}
              </div>
              <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {status.has_online
                  ? "Pelanggan bisa bayar transfer atau QRIS, lalu kamu verifikasi manual."
                  : "Aktifkan minimal satu metode pembayaran di bawah."}
              </p>
            </div>
          </div>

          <p className="px-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
            Wajib
          </p>
          <StepCard
            href={MANUAL_PATH}
            icon={<Wallet className="h-5 w-5" />}
            title="Aktifkan transfer / QRIS"
            description="Pelanggan transfer atau scan QR, kamu konfirmasi manual. Cukup ini untuk mulai terima pembayaran online."
            completed={status.manual_usable}
          />

          <p className="px-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
            Opsional · verifikasi otomatis
          </p>
          <StepCard
            href={GATEWAY_PATH}
            icon={<Zap className="h-5 w-5" />}
            title="Payment gateway otomatis"
            description="Midtrans / Xendit memverifikasi pembayaran otomatis, tanpa cek manual. Fitur lanjutan (Pro)."
            completed={status.gateway_usable}
            optional
          />
        </>
      ) : null}
    </div>
  );
}

function StepCard({
  href,
  icon,
  title,
  description,
  completed,
  optional = false,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  completed: boolean;
  optional?: boolean;
}) {
  return (
    <Link
      href={href}
      onClick={() => {
        if (!completed) toast.info("Selesaikan pengaturan, progres diperbarui saat kamu kembali.");
      }}
      className={cn(
        "flex items-center gap-3 rounded-2xl border p-4 transition hover:shadow-md",
        completed
          ? "border-emerald-500/50 bg-emerald-50/60 dark:border-emerald-500/40 dark:bg-emerald-500/[0.06]"
          : "border-slate-200 bg-white hover:border-[var(--bookinaja-300)] dark:border-white/10 dark:bg-[#0f0f17]",
      )}
    >
      <div
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
          completed
            ? "bg-emerald-500 text-white"
            : optional
              ? "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300"
              : "bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]",
        )}
      >
        {completed ? <Check className="h-5 w-5" /> : icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-bold text-slate-950 dark:text-white">
            {title}
          </span>
          {optional && !completed ? (
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-500 dark:bg-white/10 dark:text-slate-300">
              Opsional
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 text-xs leading-snug text-slate-500 dark:text-slate-400">
          {description}
        </p>
      </div>
      {completed ? (
        <Pencil className="h-4 w-4 shrink-0 text-slate-400" />
      ) : (
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
      )}
    </Link>
  );
}

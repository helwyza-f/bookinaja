"use client";

import { useEffect, useState } from "react";
import { BellRing, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { enableWebPush, getWebPushConfig, refreshWebPush, webPushSupported } from "@/lib/web-push";

const SNOOZE_KEYS = {
  admin: "bookinaja_web_push_snooze_until",
  customer: "bookinaja_customer_web_push_snooze_until",
} as const;
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

// Kartu "Nyalakan notifikasi?" di pojok kiri bawah dashboard. Muncul hanya
// bila browser mendukung, backend sudah dikonfigurasi, izin belum diputuskan,
// dan tidak sedang di-tunda. Kalau izin sudah ada, token disegarkan diam-diam.
export function WebPushPrompt({ audience = "admin" }: { audience?: "admin" | "customer" } = {}) {
  const SNOOZE_KEY = SNOOZE_KEYS[audience];
  const isCustomer = audience === "customer";
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!webPushSupported()) return;
    if (Notification.permission === "granted") {
      void refreshWebPush();
      return;
    }
    if (Notification.permission !== "default") return;
    const until = Number(window.localStorage.getItem(SNOOZE_KEY) || 0);
    if (until > Date.now()) return;
    let alive = true;
    const t = setTimeout(() => {
      void getWebPushConfig().then((cfg) => {
        if (alive && cfg.enabled) setVisible(true);
      });
    }, 4000); // jangan langsung menyerbu saat dashboard baru terbuka
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [SNOOZE_KEY]);

  if (!visible) return null;

  const snooze = () => {
    window.localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS));
    setVisible(false);
  };

  const enable = async () => {
    setBusy(true);
    try {
      const ok = await enableWebPush();
      if (ok) {
        toast.success(
          isCustomer
            ? "Notifikasi aktif. Kabar booking & pembayaranmu akan muncul walau tab ditutup."
            : "Notifikasi aktif. Booking & pembayaran baru akan muncul walau tab ditutup.",
        );
        setVisible(false);
      } else if (Notification.permission === "denied") {
        toast.error("Izin notifikasi ditolak. Aktifkan lewat ikon gembok di address bar browser.");
        setVisible(false);
      } else {
        toast.error("Notifikasi belum bisa diaktifkan. Coba lagi nanti.");
      }
    } catch {
      toast.error("Notifikasi belum bisa diaktifkan di browser ini.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`fixed ${isCustomer ? "top-[max(1rem,env(safe-area-inset-top))]" : "bottom-[max(1rem,env(safe-area-inset-bottom))]"} left-4 right-4 z-[80] w-auto sm:left-auto sm:w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-800 dark:bg-slate-950`}>
      <button
        type="button"
        onClick={snooze}
        aria-label="Nanti saja"
        className="absolute right-2 top-2 rounded-md p-1 text-slate-400 hover:text-slate-600"
      >
        <X className="h-4 w-4" />
      </button>
      <div className="flex gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-500 dark:bg-amber-500/10">
          <BellRing className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1 pr-4">
          <div className="text-sm font-semibold text-slate-950 dark:text-white">Nyalakan notifikasi?</div>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {isCustomer
              ? "Dapat kabar saat booking dikonfirmasi, pembayaran diverifikasi, dan sesi mau mulai."
              : "Booking baru dan pembayaran masuk langsung muncul di layar, walau tab dashboard sedang ditutup."}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={enable}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bookinaja-600)] px-3 py-2 text-xs font-semibold text-white hover:bg-[var(--bookinaja-700)] disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Nyalakan
            </button>
            <button
              type="button"
              onClick={snooze}
              className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-900"
            >
              Nanti saja
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

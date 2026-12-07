"use client";

import { useEffect, useState } from "react";
import { BellRing, Printer, Smartphone, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { BOOKINAJA_PLAY_URL } from "@/lib/brand";

const DISMISS_KEY = "bk_get_app_card_dismissed";

/**
 * Ajakan pakai aplikasi mobile untuk operasional (notifikasi booking, kasir,
 * printer Bluetooth). Daftar & bayar tetap di web; app untuk kerja harian.
 * Desktop: QR ke Play Store. HP Android: tombol langsung. iOS: segera hadir.
 */
export function GetAppCard({ dismissible = true }: { dismissible?: boolean } = {}) {
  const [state, setState] = useState<{ ready: boolean; hidden: boolean; ios: boolean }>({
    ready: false,
    hidden: true,
    ios: false,
  });

  useEffect(() => {
    const ua = navigator.userAgent || "";
    const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- baca localStorage/UA hanya di klien
    setState({ ready: true, hidden: dismissible && window.localStorage.getItem(DISMISS_KEY) === "1", ios });
  }, [dismissible]);

  if (!state.ready || state.hidden) return null;

  const dismiss = () => {
    window.localStorage.setItem(DISMISS_KEY, "1");
    setState((s) => ({ ...s, hidden: true }));
  };

  return (
    <section className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03] sm:p-5">
      {dismissible ? (
      <button
        type="button"
        onClick={dismiss}
        aria-label="Tutup"
        className="absolute right-3 top-3 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-white/10"
      >
        <X className="h-4 w-4" />
      </button>
      ) : null}
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#174ea6] dark:text-blue-300">
            <Smartphone className="h-3.5 w-3.5" /> Aplikasi Bookinaja
          </div>
          <h3 className="mt-1 pr-6 text-base font-semibold text-slate-900 dark:text-white">
            Kelola bisnis dari HP
          </h3>
          <ul className="mt-2 space-y-1 text-sm text-slate-500 dark:text-slate-400">
            <li className="flex items-center gap-2">
              <BellRing className="h-3.5 w-3.5 shrink-0 text-emerald-500" /> Notifikasi booking & pembayaran masuk
            </li>
            <li className="flex items-center gap-2">
              <Printer className="h-3.5 w-3.5 shrink-0 text-emerald-500" /> Kasir & cetak nota ke printer Bluetooth
            </li>
          </ul>
          <p className="mt-2 text-xs text-slate-400">Masuk pakai akun yang sama dengan di web.</p>
          <div className="mt-3">
            {state.ios ? (
              <span className="inline-flex rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-500 dark:bg-white/10 dark:text-slate-300">
                Versi iPhone segera hadir di App Store
              </span>
            ) : (
              <a
                href={BOOKINAJA_PLAY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
              >
                Download di Google Play
              </a>
            )}
          </div>
        </div>
        {!state.ios ? (
          <div className="hidden shrink-0 flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white p-2 dark:border-white/10 md:flex">
            <QRCodeSVG value={BOOKINAJA_PLAY_URL} size={96} />
            <span className="text-[10px] text-slate-400">Scan dari HP</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { KeyRound, X } from "lucide-react";
import api from "@/lib/api";

// Pengingat untuk owner yang daftar via Google & belum pernah membuat password.
// Tanpa password mereka tak bisa masuk pakai email (mis. dari aplikasi HP).
// Tutup = sembunyikan 7 hari.
const SNOOZE_KEY = "bookinaja:password-banner-snooze";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

type AccountAuth = { auth?: { has_password?: boolean; password_setup_required?: boolean } };

export function PasswordSetupBanner() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const until = Number(window.localStorage.getItem(SNOOZE_KEY) || 0);
    if (until > Date.now()) return;
    let cancelled = false;
    api
      .get<AccountAuth>("/admin/account")
      .then((res) => {
        const auth = res.data?.auth;
        if (!cancelled && auth && (auth.password_setup_required || auth.has_password === false)) setShow(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!show) return null;

  const dismiss = () => {
    window.localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS));
    setShow(false);
  };

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3 dark:border-amber-500/20 dark:bg-amber-500/10">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-200">
        <KeyRound className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-900 dark:text-white">Buat password akunmu</p>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          Supaya bisa masuk pakai email &amp; password juga, misalnya dari aplikasi HP.
        </p>
      </div>
      <Link
        href="/admin/settings/akun"
        className="shrink-0 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
      >
        Buat password
      </Link>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Tutup"
        className="shrink-0 rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

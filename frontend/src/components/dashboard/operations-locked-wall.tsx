"use client";

import Link from "next/link";
import { Lock } from "lucide-react";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { graceCopy } from "@/lib/grace-copy";

/**
 * Layar penghalang fase lock (langganan non-aktif hari lock+): dipasang di
 * halaman pembuat transaksi baru (booking baru, kasir) - paritas
 * guardCanTransact mobile yg memblokir sebelum layar dibuka, bukan baru
 * ditolak server saat simpan.
 */
export function OperationsLockedWall() {
  const { trialInfo, appMode } = useAdminSession();
  const copy = graceCopy({
    phase: 3,
    appMode,
    wasTrial: String(trialInfo?.status || "").toLowerCase() === "trial",
  });
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-500/10">
        <Lock className="h-6 w-6" />
      </div>
      <h1 className="mt-4 text-xl font-semibold text-slate-950 dark:text-white">{copy.title}</h1>
      <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{copy.body}</p>
      <Link
        href="/admin/billing"
        className="mt-5 inline-flex h-10 items-center rounded-xl bg-rose-600 px-5 text-sm font-semibold text-white hover:bg-rose-700"
      >
        {copy.cta}
      </Link>
    </main>
  );
}

/** true bila transaksi baru dikunci (fase lock). Default: boleh. */
export function useOperationsLocked(): boolean {
  const { trialInfo } = useAdminSession();
  return trialInfo?.transactionsAllowed === false;
}

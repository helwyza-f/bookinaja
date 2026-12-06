"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarX2,
  ChevronRight,
  ListChecks,
  Lock,
  Wallet,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import api from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { getAdminRouteGate, isOwner } from "@/lib/admin-access";

// Hub Pembayaran & kebijakan — mirror payment_settings_hub.dart mobile:
//   METODE & TRANSAKSI — (setup kontekstual) + metode + gateway.
//   KEBIJAKAN          — khusus booking: kebijakan pembayaran (DP) & pembatalan.
// Cash drawer & Nota/struk ada di "Pengaturan" (Lainnya), bukan di sini.
type PaymentTile = { href: string; title: string; sub: string; icon: LucideIcon };

const METHODS: PaymentTile[] = [
  { href: "/admin/settings/payment-methods", title: "Metode pembayaran", sub: "Transfer, e-wallet, QRIS, tunai", icon: WalletCards },
  // Bookinaja Pay ditunda (2026-11) — tile disembunyikan.
];
const POLICIES: PaymentTile[] = [
  { href: "/admin/settings/payment-policy", title: "Kebijakan pembayaran", sub: "Penuh di depan, DP, atau bayar nanti", icon: Wallet },
  { href: "/admin/settings/cancellation", title: "Kebijakan pembatalan", sub: "Cancel, cutoff, refund DP", icon: CalendarX2 },
];

export default function PaymentSettingsHubPage() {
  const { user, appMode } = useAdminSession();
  const bookingEnabled = appMode !== "pos_only";
  const router = useRouter();
  // Owner → halaman Pengaturan terpadu (tab Pembayaran). Staff ber-izin
  // pembayaran tetap memakai hub ini (/admin/settings khusus owner).
  useEffect(() => {
    if (isOwner(user)) router.replace("/admin/settings?tab=pembayaran");
  }, [user, router]);
  // Tile setup hanya tampil selama pembayaran belum siap (mirror _WizardTile).
  const [needsSetup, setNeedsSetup] = useState(false);
  useEffect(() => {
    api
      .get("/admin/payment-setup/status")
      .then((res) => {
        const d = res.data?.data ?? res.data;
        setNeedsSetup(d?.needs_setup === true);
      })
      .catch(() => {});
  }, []);

  const tile = (item: PaymentTile) => {
    const gate = getAdminRouteGate(item.href, user);
    if (!gate.visible) return null;
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 transition hover:bg-slate-50 dark:border-white/10 dark:bg-[#0f0f17] dark:hover:bg-white/[0.03]"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
          <Icon className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-[15px] font-bold text-slate-950 dark:text-white">{item.title}</span>
            {gate.lockedByPlan ? (
              <Badge className="rounded-full border-0 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                {gate.requiredPlanLabel || "Pro"}
              </Badge>
            ) : null}
          </span>
          <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{item.sub}</span>
        </span>
        {gate.lockedByPlan ? (
          <Lock className="h-4 w-4 shrink-0 text-slate-400" />
        ) : (
          <ChevronRight className="h-5 w-5 shrink-0 text-slate-400 transition group-hover:translate-x-0.5" />
        )}
      </Link>
    );
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 pb-16">
      <h1 className="text-lg font-bold text-slate-950 dark:text-white">Pembayaran &amp; kebijakan</h1>

      <section className="space-y-2.5">
        <h2 className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Metode &amp; transaksi</h2>
        {needsSetup ? (
          <Link
            href="/admin/settings/payment-setup"
            className="flex items-center gap-3 rounded-2xl border border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] px-4 py-3.5 dark:bg-[rgba(74,141,255,0.12)]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-600)] text-white">
              <ListChecks className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-extrabold text-slate-950 dark:text-white">Selesaikan setup pembayaran</span>
              <span className="block text-xs text-slate-600 dark:text-slate-300">Aktifkan agar bisa terima pembayaran</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-[var(--bookinaja-600)]" />
          </Link>
        ) : null}
        {METHODS.map(tile)}
      </section>

      {bookingEnabled ? (
        <section className="space-y-2.5">
          <h2 className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Kebijakan</h2>
          {POLICIES.map(tile)}
        </section>
      ) : null}
    </div>
  );
}

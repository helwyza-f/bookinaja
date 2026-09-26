"use client";

import Link from "next/link";
import {
  CalendarX2,
  ChevronRight,
  Coins,
  KeyRound,
  Landmark,
  Printer,
  QrCode,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { getAdminRouteGate } from "@/lib/admin-access";
import type { AppMode } from "@/components/dashboard/use-admin-bootstrap";

// Hub Pembayaran & kebijakan (mirror payment_settings_hub.dart mobile): satu
// halaman, dua seksi. Item mengarah ke halaman setting yang sudah ada.
type PaymentTile = {
  href: string;
  title: string;
  sub: string;
  icon: LucideIcon;
  modes?: AppMode[];
};

const SECTIONS: { label: string; items: PaymentTile[] }[] = [
  {
    label: "Metode & transaksi",
    items: [
      { href: "/admin/settings/payment-setup", title: "Setup Pembayaran", sub: "Panduan aktifkan pembayaran online", icon: Wallet },
      { href: "/admin/settings/payment-methods", title: "Metode Bayar", sub: "Transfer, cash, QRIS & gateway", icon: Landmark },
      { href: "/admin/settings/qris-bookinaja", title: "QRIS Bookinaja", sub: "Verifikasi manual oleh tim Bookinaja", icon: QrCode },
      { href: "/admin/settings/saldo-bookinaja", title: "Saldo Bookinaja", sub: "Saldo payable & penarikan", icon: Wallet },
      { href: "/admin/settings/payment-gateway", title: "Payment Gateway", sub: "Midtrans & Xendit", icon: KeyRound },
      { href: "/admin/settings/cash-drawer", title: "Cash Drawer", sub: "Laci kas & sesi shift (opsional)", icon: Coins, modes: ["pos_only", "booking_pos"] },
      { href: "/admin/settings/nota", title: "Nota / struk", sub: "Struk & printer", icon: Printer },
    ],
  },
  {
    label: "Kebijakan",
    items: [
      { href: "/admin/settings/payment-policy", title: "Kebijakan Pembayaran", sub: "Kapan & berapa harus bayar (DP & self-order)", icon: Wallet },
      { href: "/admin/settings/cancellation", title: "Kebijakan Pembatalan", sub: "Aturan cancel booking", icon: CalendarX2, modes: ["booking_only", "booking_pos"] },
    ],
  },
];

export default function PaymentSettingsHubPage() {
  const { user, appMode } = useAdminSession();

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 pb-16">
      <Card className="rounded-2xl border-slate-200 bg-white px-4 py-4 shadow-sm dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
            <Wallet className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
              Pembayaran &amp; kebijakan
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Atur cara terima pembayaran dan aturan bayar/batal.
            </p>
          </div>
        </div>
      </Card>

      {SECTIONS.map((section) => {
        const items = section.items.filter(
          (item) => !item.modes || item.modes.includes(appMode),
        );
        if (items.length === 0) return null;
        return (
          <section key={section.label} className="space-y-2">
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
              {section.label}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {items.map((item) => {
                const gate = getAdminRouteGate(item.href, user);
                if (!gate.visible) return null;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm transition hover:border-[var(--bookinaja-300)] hover:shadow-md dark:border-slate-800 dark:bg-slate-950 dark:hover:border-[rgba(74,141,255,0.35)]"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                          {item.title}
                        </span>
                        {gate.lockedByPlan ? (
                          <Badge className="rounded-full border-0 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                            {gate.requiredPlanLabel || "Upgrade"}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{item.sub}</p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-600 dark:group-hover:text-slate-300" />
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

"use client";

// Pengaturan terpadu (pola sama dgn halaman Website):
// - Desktop (≥1024px): tab grup + sub-pilihan, halaman pengaturan yang sudah
//   ada dirender di tempat (tanpa pindah halaman).
// - HP: daftar grup → ketuk item → halaman pengaturannya (route lama).
// Item di-gate mode aplikasi (booking/kasir), izin & plan seperti hub Lainnya.
import { useEffect, useMemo, useState, type ComponentType } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, ListChecks, Lock } from "lucide-react";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import api from "@/lib/api";
import { getAdminRouteGate } from "@/lib/admin-access";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const loading = () => <Skeleton className="h-64 rounded-2xl" />;
const pages: Record<string, ComponentType> = {
  "payment-methods": dynamic(() => import("./payment-methods/page"), { loading }),
  "payment-policy": dynamic(() => import("./payment-policy/page"), { loading }),
  cancellation: dynamic(() => import("./cancellation/page"), { loading }),
  "bookinaja-pay": dynamic(() => import("./bookinaja-pay/page"), { loading }),
  "staff-reminders": dynamic(() => import("./staff-reminders/page"), { loading }),
  "whatsapp-sender": dynamic(() => import("./whatsapp-sender/page"), { loading }),
  "google-calendar": dynamic(() => import("./google-calendar/page"), { loading }),
  nota: dynamic(() => import("./nota/page"), { loading }),
  "cash-drawer": dynamic(() => import("./cash-drawer/page"), { loading }),
  "manager-pin": dynamic(() => import("./manager-pin/page"), { loading }),
  staff: dynamic(() => import("./staff/page"), { loading }),
  lanjutan: dynamic(() => import("./lanjutan/page"), { loading }),
};

type Item = { key: keyof typeof pages & string; label: string; hint: string; mode?: "booking" | "pos" };
type Group = { key: string; label: string; items: Item[] };

const GROUPS: Group[] = [
  {
    key: "pembayaran",
    label: "Pembayaran",
    items: [
      { key: "payment-methods", label: "Metode bayar", hint: "QRIS otomatis, transfer, bayar di tempat" },
      { key: "payment-policy", label: "DP & batas waktu bayar", hint: "Bayar penuh, DP, atau bayar nanti", mode: "booking" },
      { key: "cancellation", label: "Pembatalan", hint: "Batas waktu batal & pengembalian DP", mode: "booking" },
      { key: "bookinaja-pay", label: "Saldo QRIS", hint: "Saldo, riwayat & pencairan QRIS otomatis" },
    ],
  },
  {
    key: "booking",
    label: "Booking & notifikasi",
    items: [
      { key: "whatsapp-sender", label: "Nomor WhatsApp", hint: "Kirim notifikasi dari nomor bisnismu", mode: "booking" },
      { key: "staff-reminders", label: "Pengingat sesi", hint: "Notifikasi ke staff sebelum sesi", mode: "booking" },
      { key: "google-calendar", label: "Google Calendar", hint: "Sinkron booking ke kalender", mode: "booking" },
    ],
  },
  {
    key: "kasir",
    label: "Kasir",
    items: [
      { key: "nota", label: "Nota / struk", hint: "Branding, template & printer" },
      { key: "cash-drawer", label: "Cash drawer", hint: "Laci kas & sesi shift" },
      { key: "manager-pin", label: "PIN manajer", hint: "Kunci hapus & batal transaksi" },
    ],
  },
  { key: "tim", label: "Tim & akses", items: [{ key: "staff", label: "Staff & akses", hint: "Anggota tim & peran" }] },
  {
    key: "lanjutan",
    label: "Lanjutan",
    items: [{ key: "lanjutan", label: "Pengaturan lanjutan", hint: "Mode aplikasi, akun owner, log aktivitas" }],
  },
];

type ResolvedItem = Item & { href: string; locked: boolean };

export default function SettingsHubPage() {
  const { user, appMode } = useAdminSession();
  const router = useRouter();
  const params = useSearchParams();
  const isDesktop = useIsDesktop();
  // Banner setup selama pembayaran belum siap (sama dgn hub Pembayaran lama).
  const [needsSetup, setNeedsSetup] = useState(false);
  useEffect(() => {
    api
      .get("/admin/payment-setup/status")
      .then((res) => setNeedsSetup((res.data?.data ?? res.data)?.needs_setup === true))
      .catch(() => {});
  }, []);
  const setupBanner = needsSetup ? (
    <Link
      href="/admin/settings/payment-setup"
      className="flex items-center gap-3 rounded-2xl border border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] px-4 py-3.5 dark:bg-[rgba(74,141,255,0.12)]"
    >
      <ListChecks className="h-5 w-5 shrink-0 text-[var(--bookinaja-600)]" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-slate-950 dark:text-white">Selesaikan setup pembayaran</span>
        <span className="block text-xs text-slate-600 dark:text-slate-300">Aktifkan supaya bisa terima pembayaran online</span>
      </span>
      <ChevronRight className="h-4 w-4 text-[var(--bookinaja-600)]" />
    </Link>
  ) : null;

  const groups = useMemo(() => {
    const isBooking = appMode === "booking_only" || appMode === "booking_pos";
    const isPos = appMode === "pos_only" || appMode === "booking_pos";
    return GROUPS.map((g) => ({
      ...g,
      items: g.items
        .filter((it) => (it.mode === "booking" ? isBooking : it.mode === "pos" ? isPos : true))
        .map((it): ResolvedItem | null => {
          const href = `/admin/settings/${it.key}`;
          const gate = getAdminRouteGate(href, user);
          return gate.visible ? { ...it, href, locked: gate.lockedByPlan } : null;
        })
        .filter((it): it is ResolvedItem => it !== null),
    })).filter((g) => g.items.length > 0);
  }, [appMode, user]);

  const groupKey = params.get("tab") || groups[0]?.key;
  const group = groups.find((g) => g.key === groupKey) || groups[0];
  const itemKey = params.get("item") || group?.items[0]?.key;
  const item = group?.items.find((it) => it.key === itemKey) || group?.items[0];

  const go = (tab: string, it?: string) =>
    router.replace(`/admin/settings?tab=${tab}${it ? `&item=${it}` : ""}`, { scroll: false });

  if (!group) {
    return <div className="mx-auto max-w-2xl px-4 pt-4 text-sm text-slate-500">Tidak ada pengaturan yang bisa kamu ubah.</div>;
  }

  // --- HP: daftar grup → item (buka halaman pengaturannya) ---
  if (!isDesktop) {
    return (
      <div className="mx-auto max-w-2xl space-y-5 px-3 pb-16 pt-2 md:px-4">
        <h1 className="text-xl font-extrabold tracking-tight text-slate-950 dark:text-white">Pengaturan</h1>
        {setupBanner}
        {groups.map((g) => (
          <section key={g.key} className="space-y-2">
            <h2 className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">{g.label}</h2>
            {g.items.map((it) => (
              <Link
                key={it.key}
                href={it.href}
                className="flex min-h-14 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-white/10 dark:bg-[#0f0f17]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-950 dark:text-white">{it.label}</span>
                  <span className="block truncate text-xs text-slate-500">{it.hint}</span>
                </span>
                {it.locked ? <Lock className="h-4 w-4 text-slate-400" aria-label="Butuh upgrade" /> : null}
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </Link>
            ))}
          </section>
        ))}
      </div>
    );
  }

  // --- Desktop: tab grup + sub-pilihan + konten di tempat ---
  const Page = item && !item.locked ? pages[item.key] : null;
  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 pb-16 pt-2 lg:px-6">
      <h1 className="text-xl font-extrabold tracking-tight text-slate-950 dark:text-white">Pengaturan</h1>
      {group.key === "pembayaran" ? setupBanner : null}
      <div role="tablist" aria-label="Grup pengaturan" className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-white/10">
        {groups.map((g) => (
          <button
            key={g.key}
            type="button"
            role="tab"
            aria-selected={g.key === group.key}
            onClick={() => go(g.key)}
            className={cn(
              "-mb-px min-h-11 border-b-2 px-3 text-sm transition",
              g.key === group.key
                ? "border-[var(--bookinaja-600)] font-semibold text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-200)]"
                : "border-transparent text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white",
            )}
          >
            {g.label}
          </button>
        ))}
      </div>
      {group.items.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label={`Bagian ${group.label}`}>
          {group.items.map((it) => (
            <button
              key={it.key}
              type="button"
              aria-pressed={it.key === item?.key}
              onClick={() => go(group.key, it.key)}
              className={cn(
                "inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition",
                it.key === item?.key
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-white/10 dark:bg-slate-950 dark:text-slate-300",
              )}
            >
              {it.label}
              {it.locked ? <Lock className="h-3.5 w-3.5" aria-label="Butuh upgrade" /> : null}
            </button>
          ))}
        </div>
      ) : null}
      {item ? <p className="text-sm text-slate-500 dark:text-slate-400">{item.hint}</p> : null}
      <div role="tabpanel">
        {Page ? (
          <Page key={item!.key} />
        ) : item ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300">
            {item.label} butuh paket yang lebih tinggi.{" "}
            <Link href={item.href} className="font-semibold text-[var(--bookinaja-700)] underline">
              Lihat detail
            </Link>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function useIsDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return desktop;
}

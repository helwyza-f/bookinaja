"use client";

// Dashboard Program Loyalti (layar pertama menu). Dua keadaan:
// - Belum ada program → empty-state ajakan + galeri tipe + CTA "Pilih tipe".
// - Program aktif → pratinjau kartu + metrik + aksi cepat + aktivitas terbaru.
// Pemilih tipe + form config ada di /settings/loyalty/setup.
// Kontrak: GET /admin/loyalty/dashboard. Gated Pro (membership_enabled).

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Award, Check, Edit, Gift, Lock, Plus, Users } from "lucide-react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { analyzeTenantFeatureAccess, type TenantFeatureKey } from "@/lib/plan-access";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";

const FEATURE: TenantFeatureKey[] = ["membership_enabled"];

type Program = {
  kind: string;
  active: boolean;
  name: string;
  config: { target?: number; reward_label?: string; earn_per_amount?: number; earn_points?: number };
};
type Stats = { cardholders: number; stamps_month: number; redeemed_total: number };
type Activity = {
  id: string;
  customer_name: string;
  delta: number;
  reason: string;
  created_at: string;
};
type Dashboard = { program: Program | null; stats: Stats; recent: Activity[] };

const KIND_LABELS: Record<string, string> = {
  stamp: "Stempel",
  points: "Poin",
  tier: "Tier",
  coupon: "Kupon",
  visit_pack: "Paket kunjungan",
  balance: "Saldo",
  membership: "Membership",
};

const GALLERY = [
  { kind: "stamp", label: "Stempel", blurb: "Kumpulkan, tukar hadiah", available: true },
  { kind: "points", label: "Poin", blurb: "Poin dari belanja", available: true },
  { kind: "tier", label: "Tier", blurb: "Segera hadir", available: false },
  { kind: "coupon", label: "Kupon", blurb: "Segera hadir", available: false },
];

function activityLabel(a: Activity, unit: string): { text: string; icon: typeof Plus; cls: string } {
  const who = a.customer_name || "Pelanggan";
  const pos = a.delta >= 0;
  const amt = `${pos ? "+" : "−"}${Math.abs(Math.round(a.delta))} ${unit}`;
  const gold = "text-amber-600 dark:text-amber-400";
  const green = "text-emerald-600 dark:text-emerald-400";
  switch (a.reason) {
    case "redeem_points":
      return { text: `${who}: tukar ${unit} (${amt})`, icon: Gift, cls: gold };
    case "redeem_reward":
      return { text: `${who}: tebus hadiah`, icon: Gift, cls: gold };
    case "earn_booking":
    case "earn_sale":
      return { text: `${who}: dapat ${unit} dari transaksi (${amt})`, icon: Plus, cls: green };
    case "earn_manual":
      return { text: `${who}: dapat ${unit} dari kasir (${amt})`, icon: Plus, cls: green };
    case "reverse":
      return { text: `${who}: ${pos ? `${unit} dikembalikan` : `${unit} ditarik`} (${amt})`, icon: Plus, cls: pos ? green : "text-slate-400" };
    default:
      return { text: `${who}: ${amt}`, icon: Plus, cls: "text-[var(--bookinaja-500)]" };
  }
}

function timeAgo(iso: string): string {
  const d = Date.now() - new Date(iso).getTime();
  const m = Math.floor(d / 60000);
  if (m < 1) return "baru";
  if (m < 60) return `${m} mnt`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} jam`;
  return `${Math.floor(h / 24)} hr`;
}

export default function LoyaltyDashboardPage() {
  const router = useRouter();
  const { user } = useAdminSession();
  const planGate = useMemo(
    () => analyzeTenantFeatureAccess(user || {}, { anyFeatures: FEATURE }),
    [user],
  );
  const featureLocked = planGate.state !== "available";

  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (featureLocked) {
          setData({ program: null, stats: { cardholders: 0, stamps_month: 0, redeemed_total: 0 }, recent: [] });
          return;
        }
        const res = await api.get("/admin/loyalty/dashboard");
        if (alive) setData(res.data);
      } catch {
        if (alive) setData({ program: null, stats: { cardholders: 0, stamps_month: 0, redeemed_total: 0 }, recent: [] });
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [featureLocked]);

  const goSetup = () => router.push(`/admin/settings/loyalty/setup`);
  const goCards = () => router.push(`/admin/loyalty/cards`);

  const program = data?.program ?? null;
  const stats = data?.stats;
  const target = program?.config?.target ?? 10;
  const dots = Math.min(Math.max(target, 1), 10);

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-16">
      <PlanFeatureCallout
        input={user || {}}
        title="Program Loyalti"
        description="Kartu loyalti pelanggan. Aktif mulai paket Pro."
        requirement={{ anyFeatures: FEATURE }}
      />

      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
          Program Loyalti
        </h1>
        {program && (
          <span
            className={cn(
              "rounded-full px-2.5 py-1 text-[11px] font-bold",
              program.active
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                : "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300",
            )}
          >
            {program.active ? "Aktif" : "Nonaktif"}
          </span>
        )}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
          ))}
        </div>
      ) : !program ? (
        // ---- Keadaan A: belum ada program ----
        <>
          <div className="rounded-2xl bg-[var(--bookinaja-50)] p-6 text-center dark:bg-[var(--bookinaja-500)]/10">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white dark:bg-[#0f0f17]">
              <Award className="h-6 w-6 text-[var(--bookinaja-500)]" />
            </div>
            <div className="text-base font-bold text-slate-950 dark:text-white">
              Buat pelanggan balik lagi
            </div>
            <p className="mx-auto mt-1 max-w-sm text-sm text-slate-600 dark:text-slate-300">
              Kartu loyalti bikin pelanggan mengumpulkan progres dan datang lagi untuk hadiahnya.
            </p>
            <Button onClick={goSetup} disabled={featureLocked} className="mt-4 w-full sm:w-auto">
              <Plus className="mr-1.5 h-4 w-4" />
              Pilih tipe program
            </Button>
          </div>

          <div>
            <div className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
              Tipe tersedia
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {GALLERY.map((k) => (
                <button
                  key={k.kind}
                  type="button"
                  disabled={featureLocked || !k.available}
                  onClick={goSetup}
                  className={cn(
                    "flex flex-col items-start gap-1 rounded-2xl border p-3 text-left transition",
                    k.available
                      ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] dark:bg-[var(--bookinaja-500)]/10"
                      : "border-slate-200 opacity-60 dark:border-white/10",
                  )}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-sm font-bold text-slate-950 dark:text-white">{k.label}</span>
                    {k.available ? (
                      <Check className="h-4 w-4 text-[var(--bookinaja-500)]" />
                    ) : (
                      <Lock className="h-3.5 w-3.5 text-slate-400" />
                    )}
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400">{k.blurb}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        // ---- Keadaan B: program aktif ----
        <>
          <div
            className={cn(
              "rounded-2xl border bg-white p-5 dark:bg-[#0f0f17]",
              program.active ? "border-emerald-300 dark:border-emerald-500/30" : "border-slate-200 dark:border-white/10",
            )}
          >
            <div className="flex items-center gap-2">
              <Award className="h-5 w-5 text-[var(--bookinaja-500)]" />
              <span className="text-sm font-bold text-slate-950 dark:text-white">
                {program.name || "Kartu Loyalti"}
              </span>
              <span className="ml-auto text-xs text-slate-400">{KIND_LABELS[program.kind] ?? program.kind}</span>
            </div>
            {program.kind === "stamp" && (
              <>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {Array.from({ length: dots }).map((_, i) => (
                    <div
                      key={i}
                      className={cn(
                        "flex h-6 w-6 items-center justify-center rounded-full border text-[10px]",
                        i < 2
                          ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-500)] text-white"
                          : "border-slate-300 text-slate-300 dark:border-white/20",
                      )}
                    >
                      {i < 2 ? <Check className="h-3 w-3" /> : i + 1}
                    </div>
                  ))}
                </div>
                <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  {target} stempel → {program.config?.reward_label || "hadiah"}
                </div>
              </>
            )}
            {program.kind === "points" && (
              <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Tiap belanja Rp{(program.config?.earn_per_amount ?? 10000).toLocaleString("id-ID")} →{" "}
                {program.config?.earn_points ?? 1} poin
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {[
              { label: "Pemegang", value: stats?.cardholders ?? 0 },
              { label: program.kind === "points" ? "Poin/bln" : "Stempel/bln", value: stats?.stamps_month ?? 0 },
              { label: program.kind === "points" ? "Ditukar" : "Ditebus", value: stats?.redeemed_total ?? 0 },
            ].map((s, i) =>
              i === 0 ? (
                // Pemegang → daftar pemegang kartu.
                <button
                  key={s.label}
                  type="button"
                  onClick={goCards}
                  className="rounded-xl bg-slate-50 p-3 text-left transition hover:bg-slate-100 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">{s.label} ›</div>
                  <div className="text-xl font-semibold text-slate-950 dark:text-white">{s.value}</div>
                </button>
              ) : (
                <div key={s.label} className="rounded-xl bg-slate-50 p-3 dark:bg-white/[0.03]">
                  <div className="text-xs text-slate-500 dark:text-slate-400">{s.label}</div>
                  <div className="text-xl font-semibold text-slate-950 dark:text-white">{s.value}</div>
                </div>
              ),
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <QuickAction icon={Edit} label="Edit program" onClick={goSetup} />
            <QuickAction icon={Users} label="Pemegang kartu" onClick={goCards} />
          </div>

          <div>
            <div className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-200">
              Aktivitas terbaru
            </div>
            {(!data?.recent || data.recent.length === 0) ? (
              <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-sm text-slate-400 dark:border-white/10">
                Belum ada aktivitas.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/5">
                {data.recent.map((a) => {
                  const meta = activityLabel(a, program.kind === "points" ? "poin" : "stempel");
                  const Icon = meta.icon;
                  return (
                    <div key={a.id} className="flex items-center gap-3 py-2.5">
                      <Icon className={cn("h-4 w-4 shrink-0", meta.cls)} />
                      <span className="flex-1 text-sm text-slate-800 dark:text-slate-200">{meta.text}</span>
                      <span className="text-xs text-slate-400">{timeAgo(a.created_at)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function QuickAction({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Edit;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-14 flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}

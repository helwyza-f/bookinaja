"use client";

// Papan paket langganan - mirror SubscriptionScreen mobile: hero status
// (LanggananHero) → "Pilih paket" + toggle interval → kartu paket (Starter/Pro,
// Pro disorot) → baris konsultasi Lifetime Deal. Dipakai di layar Billing, Subscribe,
// dan dialog upgrade (compact).
import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Crown,
  ExternalLink,
  Info,
  Loader2,
  Star,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { bookinajaWaLink } from "@/lib/brand";
import { resolvePlanState } from "@/lib/plan-access";
import { LifetimeHero } from "@/components/dashboard/lifetime-hero";
import {
  annualMonthlyEquivalent,
  annualSavingsPercent,
  BILLING_PLANS,
  formatIDR,
  getBillingPlan,
  type BillingPlanDefinition,
} from "@/lib/pricing";

export type BillingPlanBoardSubscription = {
  plan?: string;
  status?: string;
  current_period_end?: string | null;
  lifetime_deal?: boolean;
  plan_features?: string[];
};

const PLAN_LABEL: Record<string, string> = {
  free: "Free",
  trial: "Trial",
  starter: "Starter",
  pro: "Pro",
  scale: "Lifetime",
};

function formatDate(value?: string | null) {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

type BillingPlanBoardProps = {
  sub: BillingPlanBoardSubscription | null;
  showHeader?: boolean;
  backHref?: string;
  compact?: boolean;
  /** Owner boleh mengelola langganan. Staff hanya lihat status (mirror mobile). */
  canManage?: boolean;
  /** Katalog paket (override-aware) dari backend; default harga lokal. */
  plans?: readonly BillingPlanDefinition[];
  /** Paket yang sedang diproses (checkout) - menampilkan spinner di tombolnya. */
  busyPlan?: string | null;
  /** Override aksi pilih paket; default navigasi ke checkout. */
  onSelect?: (planKey: string, interval: "monthly" | "annual") => void;
};

export function BillingPlanBoard({
  sub,
  showHeader = false,
  backHref,
  compact = false,
  canManage = true,
  plans = BILLING_PLANS,
  busyPlan = null,
  onSelect,
}: BillingPlanBoardProps) {
  const [isAnnual, setIsAnnual] = useState(false);
  const interval: "monthly" | "annual" = isAnnual ? "annual" : "monthly";
  const [now] = useState(() => Date.now());

  const planState = resolvePlanState({
    plan: sub?.plan,
    subscription_status: sub?.status,
    current_period_end: sub?.current_period_end,
    lifetime_deal: sub?.lifetime_deal,
  });
  const activeUntil = formatDate(sub?.current_period_end);
  // Pro masih aktif → Starter dikunci (downgrade baru bisa setelah Pro berakhir).
  const proActive =
    planState.isActive &&
    !planState.isTrial &&
    !planState.isLifetime &&
    planState.rawPlan === "pro" &&
    Boolean(sub?.current_period_end && new Date(sub.current_period_end).getTime() > Date.now());
  const starterPlan = getBillingPlan("starter", plans);
  const annualDiscount = starterPlan
    ? annualSavingsPercent(starterPlan.monthly, starterPlan.annualTotal)
    : 0;
  const selectablePlans = plans.filter(
    (plan) => !plan.comingSoon && (plan.key === "starter" || plan.key === "pro"),
  );

  // --- Status langganan (header hero) ---
  const periodEndDate = sub?.current_period_end ? new Date(sub.current_period_end) : null;
  const periodEndKnown = Boolean(periodEndDate && !Number.isNaN(periodEndDate.getTime()));
  const daysLeft = periodEndKnown
    ? Math.max(0, Math.ceil((periodEndDate!.getTime() - now) / 86_400_000))
    : null;
  const showPeriod = !planState.isFree && periodEndKnown;
  const planName = PLAN_LABEL[planState.effectivePlan] || planState.title;

  const statusPill = planState.isLifetime
    ? "Lifetime"
    : planState.isTrial
    ? "Trial aktif"
    : planState.isActive
      ? "Aktif"
      : planState.isFree
        ? "Free"
        : planState.status === "suspended"
          ? "Ditangguhkan"
          : "Nonaktif";
  const headline = planState.isLifetime
    ? "Lifetime Deal · Pro"
    : planState.isTrial
    ? "Trial Pro aktif"
    : planState.isActive
      ? `Paket ${planName} aktif`
      : planState.isFree
        ? "Tier Free"
        : "Langganan tidak aktif";
  // Lifetime dibayar cicil: period_end = batas pelunasan.
  const lifetimeDue = planState.isLifetime && periodEndKnown;
  const periodLabel = planState.isTrial
    ? "Coba Pro sampai"
    : lifetimeDue
      ? "Pelunasan sampai"
      : "Berlaku sampai";
  const meaning = lifetimeDue
    ? "Semua fitur Pro aktif. Selesaikan pelunasan sebelum tanggal ini agar Lifetime berlaku selamanya."
    : planState.isLifetime
    ? "Semua fitur Pro aktif selamanya, tanpa perpanjangan dan tanpa tagihan bulanan."
    : planState.isFree
    ? "Booking inti tetap jalan tanpa batas waktu. Upgrade untuk staff, POS, laporan & analitik."
    : planState.isTrial
      ? showPeriod
        ? "Kamu sedang mencicipi semua fitur Pro. Setelah tanggal ini, akun otomatis turun ke Free (booking inti tetap jalan)."
        : "Kamu sedang mencicipi fitur Pro. Setelah trial berakhir, akun turun ke Free."
      : planState.isActive
        ? "Langganan aktif. Akan berakhir pada tanggal ini jika tidak diperpanjang."
        : "Langganan tidak aktif. Pilih paket untuk membuka fitur berbayar.";

  // Hero tenang (aktif) vs berwarna (trial/nonaktif) - mirror LanggananHero.
  const brandHero = planState.isTrial;
  const warnHero = !planState.isActive && !planState.isTrial && !planState.isFree;

  const handleSelect = (planKey: string) => {
    onSelect?.(planKey, interval);
  };

  return (
    <div className={cn("space-y-4", compact ? "pb-1" : "")}>
      {showHeader ? (
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white">
              Pilih paket
            </h1>
            <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
              Lanjutkan ke paket berbayar saat booking & operasionalnya sudah terasa membantu.
            </p>
          </div>
          {backHref ? (
            <Button asChild variant="ghost" className="rounded-xl">
              <Link href={backHref}>Kembali</Link>
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* HERO STATUS - mirror LanggananHero */}
      {!compact && planState.isLifetime ? (
        <LifetimeHero dueDate={lifetimeDue ? sub?.current_period_end : null} />
      ) : !compact ? (
        <div
          className={cn(
            "rounded-2xl p-4",
            brandHero
              ? "bg-gradient-to-br from-[var(--bookinaja-600)] to-[#12224A] text-white"
              : warnHero
                ? "bg-amber-500 text-white"
                : "border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f1117]",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em]",
                brandHero || warnHero ? "text-white/80" : "text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]",
              )}
            >
              <Crown className="h-3.5 w-3.5" />
              Langganan
            </span>
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                brandHero || warnHero
                  ? "bg-white/20 text-white"
                  : planState.isActive
                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "bg-blue-500/10 text-blue-700 dark:text-blue-300",
              )}
            >
              {statusPill}
            </span>
          </div>
          <div
            className={cn(
              "mt-2 text-xl font-extrabold tracking-tight",
              brandHero || warnHero ? "text-white" : "text-slate-950 dark:text-white",
            )}
          >
            {headline}
          </div>
          {showPeriod ? (
            <div
              className={cn(
                "mt-0.5 text-sm font-semibold",
                brandHero || warnHero ? "text-white" : "text-slate-600 dark:text-slate-300",
              )}
            >
              {periodLabel} {activeUntil}
              {daysLeft !== null ? ` · ${daysLeft} hari lagi` : ""}
            </div>
          ) : planState.isFree || planState.isLifetime ? (
            <div className="mt-0.5 text-sm font-semibold text-slate-600 dark:text-slate-300">
              Tanpa batas waktu
            </div>
          ) : null}
          <p
            className={cn(
              "mt-2 text-xs leading-relaxed",
              brandHero || warnHero ? "text-white/90" : "text-slate-500 dark:text-slate-400",
            )}
          >
            {meaning}
          </p>
        </div>
      ) : null}

      {planState.isLifetime ? null : !canManage ? (
        <div className="flex items-start gap-3 rounded-2xl border border-[var(--bookinaja-200)] bg-[var(--bookinaja-50)] p-4 text-sm text-slate-700 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-200">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-[var(--bookinaja-600)]" />
          <span>
            Hanya owner workspace yang bisa mengubah langganan. Minta owner untuk
            mengaktifkan atau upgrade paket.
          </span>
        </div>
      ) : (
        <>
          {/* "Pilih paket" + toggle interval */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Pilih paket
            </span>
          </div>
          <div className="flex rounded-xl bg-slate-100 p-1 dark:bg-white/[0.06]">
            {([
              { v: false, label: "Bulanan" },
              { v: true, label: annualDiscount > 0 ? `Tahunan · Hemat ${annualDiscount}%` : "Tahunan" },
            ] as const).map((seg) => (
              <button
                key={seg.label}
                type="button"
                onClick={() => setIsAnnual(seg.v)}
                className={cn(
                  "flex-1 rounded-lg px-4 py-2 text-xs font-semibold transition-colors",
                  isAnnual === seg.v
                    ? "bg-white text-slate-950 shadow-sm dark:bg-slate-950 dark:text-white"
                    : "text-slate-500 dark:text-slate-400",
                )}
              >
                {seg.label}
              </button>
            ))}
          </div>

          {/* Kartu paket - stack vertikal ala mobile (Pro disorot) */}
          <div className="space-y-3 pt-1">
            {selectablePlans.map((plan) => {
              const monthlyEquivalent = isAnnual
                ? annualMonthlyEquivalent(plan.annualTotal)
                : plan.monthly;
              const rec = Boolean(plan.recommended);
              const busy = busyPlan === plan.key;
              const checkoutHref = `/admin/settings/billing/subscribe/checkout?plan=${plan.key}&interval=${interval}`;
              const locked = proActive && plan.key === "starter";
              const isCurrent = proActive && plan.key === "pro";
              const ctaLabel = isCurrent ? "Perpanjang Pro" : `Pilih ${plan.name}`;

              return (
                <div key={plan.key} className="relative">
                  {rec ? (
                    <span className="absolute -top-2.5 left-4 z-10 inline-flex items-center gap-1 rounded-full bg-[var(--bookinaja-600)] px-2.5 py-1 text-[10px] font-extrabold tracking-wide text-white shadow-sm">
                      <Star className="h-3 w-3" />
                      Rekomendasi
                    </span>
                  ) : null}
                  <div
                    className={cn(
                      "rounded-2xl border bg-white p-4 shadow-sm dark:bg-[#0f1117]",
                      rec
                        ? "border-[var(--bookinaja-600)] pt-5 ring-1 ring-[var(--bookinaja-600)]/30"
                        : "border-slate-200 dark:border-white/10",
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-base font-extrabold tracking-tight text-slate-950 dark:text-white">
                          {plan.name}
                        </div>
                        {isAnnual ? (
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            Ditagih Rp{formatIDR(plan.annualTotal)}/tahun
                          </div>
                        ) : null}
                      </div>
                      <div className="flex items-baseline gap-0.5">
                        <span
                          className={cn(
                            "text-xl font-extrabold tracking-tight",
                            rec ? "text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]" : "text-slate-950 dark:text-white",
                          )}
                        >
                          Rp{formatIDR(monthlyEquivalent)}
                        </span>
                        <span className="text-[11px] font-medium text-slate-400">/bln</span>
                      </div>
                    </div>

                    <div className="my-3 h-px bg-slate-100 dark:bg-white/10" />

                    <div className="space-y-2">
                      {plan.publicFeatures.map((feature) => (
                        <div key={feature} className="flex items-start gap-2">
                          <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-emerald-500/10">
                            <Check className="h-3 w-3 text-emerald-600" />
                          </span>
                          <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                            {feature}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="mt-4">
                      {locked ? (
                        <div className="space-y-2">
                          <Button
                            type="button"
                            disabled
                            className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-slate-400 dark:border-white/10 dark:bg-white/5"
                          >
                            Pro masih aktif
                          </Button>
                          <p className="text-center text-[11px] leading-4 text-slate-400">
                            Bisa beralih ke Starter setelah masa Pro berakhir ({activeUntil}).
                          </p>
                        </div>
                      ) : onSelect ? (
                        <Button
                          type="button"
                          onClick={() => handleSelect(plan.key)}
                          disabled={busy}
                          className={cn(
                            "h-11 w-full rounded-xl text-sm font-bold",
                            rec
                              ? "bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
                              : "border border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10",
                          )}
                        >
                          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : ctaLabel}
                        </Button>
                      ) : (
                        <Button
                          asChild
                          className={cn(
                            "h-11 w-full rounded-xl text-sm font-bold",
                            rec
                              ? "bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
                              : "border border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10",
                          )}
                        >
                          <Link href={checkoutHref}>{ctaLabel}</Link>
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Lifetime Deal - dijual manual via konsultasi WhatsApp */}
          {!compact ? (
            <a
              href={bookinajaWaLink("Halo Bookinaja, saya tertarik paket Lifetime Deal untuk bisnis saya.", "dashboard-billing")}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition hover:bg-slate-50 dark:border-white/10 dark:bg-[#0f1117] dark:hover:bg-white/[0.03]"
            >
              <div className="min-w-0 flex-1">
                <div className="text-sm font-extrabold text-slate-950 dark:text-white">Lifetime Deal</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Semua fitur Pro, sekali bayar</div>
              </div>
              <span className="flex items-center gap-1 text-xs font-bold text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]">
                Konsultasi
                <ExternalLink className="h-3.5 w-3.5" />
              </span>
            </a>
          ) : null}

          {!compact && !showHeader ? (
            <div className="flex justify-center pt-1">
              <Link
                href="/pricing"
                target="_blank"
                className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Bandingkan pricing publik
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

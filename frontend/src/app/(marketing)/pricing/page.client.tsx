"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { bookinajaWaLink } from "@/lib/brand";
import { ArrowRight, Check, MessageCircle, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  annualMonthlyEquivalent,
  annualSavingsPercent,
  applyPlanPricing,
  BILLING_PLANS,
  formatIDR,
  type PlanPricingOverrides,
} from "@/lib/pricing";
import { cn } from "@/lib/utils";

type Plan = {
  key: (typeof BILLING_PLANS)[number]["key"];
  cta: string;
  href: string;
  detailHref: string;
  bestFor: string;
};

const plans: Plan[] = [
  {
    key: "starter",
    cta: "Pilih Starter",
    href: "/signup?plan=starter",
    detailHref: "/pricing/starter",
    bestFor: "Owner yang mengurus bisnisnya sendiri.",
  },
  {
    key: "pro",
    cta: "Pilih Pro",
    href: "/signup?plan=pro",
    detailHref: "/pricing/pro",
    bestFor: "Bisnis dengan staff, kasir, dan pembayaran harian.",
  },
  {
    key: "scale",
    cta: "Tanya via WhatsApp",
    href: bookinajaWaLink("Halo Bookinaja, saya sudah lihat daftar harga dan tertarik paket Lifetime Deal."),
    detailHref: "/pricing/lifetime",
    bestFor: "Semua fitur Pro selamanya, cukup sekali bayar.",
  },
];

/**
 * Halaman harga - sengaja minimal: judul, toggle, 3 kartu, satu baris trial,
 * satu baris QRIS otomatis. Tanpa ornamen latar, badge, & tabel perbandingan
 * (detail per paket ada di /pricing/[plan]).
 */
export default function PricingPage({
  pricingOverrides,
}: {
  pricingOverrides?: PlanPricingOverrides;
}) {
  const [isAnnual, setIsAnnual] = useState(true);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, []);

  // Harga live dari admin (override-aware) di-overlay ke katalog default.
  const billingPlans = useMemo(() => applyPlanPricing(pricingOverrides), [pricingOverrides]);
  const starterPlan = billingPlans.find((plan) => plan.key === "starter");
  const annualDiscount = starterPlan ? annualSavingsPercent(starterPlan.monthly, starterPlan.annualTotal) : 0;

  return (
    <section className="flex-1 page-top pb-20">
      <div className="mx-auto w-full max-w-6xl px-6">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-4xl font-semibold tracking-[-0.04em] text-foreground sm:text-5xl">
            Pilih paket sesuai bisnismu.
          </h1>
          <p className="mt-4 text-base leading-7 text-muted-foreground">
            Coba gratis 30 hari, tanpa kartu kredit. Booking dan kasir sudah termasuk di semua paket.
          </p>
        </div>

        {/* Toggle bulanan / tahunan */}
        <div className="mt-8 flex justify-center">
          <div className="inline-flex items-center rounded-full border border-border bg-card p-1">
            {[
              { annual: false, label: "Bulanan" },
              { annual: true, label: "Tahunan" },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setIsAnnual(opt.annual)}
                className={cn(
                  "rounded-full px-5 py-2 text-sm font-semibold transition-colors",
                  isAnnual === opt.annual ? "bg-blue-600 text-white shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.label}
                {opt.annual && annualDiscount > 0 ? (
                  <span className={cn("ml-1.5 text-xs", isAnnual ? "text-white" : "text-emerald-600 dark:text-emerald-400")}>
                    Hemat {annualDiscount}%
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>

        {/* Kartu paket */}
        <div className="mx-auto mt-10 grid max-w-5xl gap-5 md:grid-cols-3">
          {plans.map((plan) => {
            const billingPlan = billingPlans.find((item) => item.key === plan.key);
            if (!billingPlan) return null;
            const recommended = Boolean(billingPlan.recommended);
            const price = isAnnual
              ? formatIDR(annualMonthlyEquivalent(billingPlan.annualTotal))
              : formatIDR(billingPlan.monthly);

            return (
              <div
                key={plan.key}
                id={plan.key}
                className={cn(
                  "flex flex-col rounded-2xl border bg-card p-6",
                  recommended ? "border-blue-600 ring-1 ring-blue-600" : "border-border",
                )}
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-foreground">{billingPlan.name}</h2>
                  {recommended ? (
                    <span className="rounded-full bg-blue-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                      Paling dipilih
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{plan.bestFor}</p>

                <div className="mt-6 min-h-[4.5rem]">
                  {billingPlan.comingSoon ? (
                    <>
                      <div className="text-3xl font-semibold tracking-tight text-foreground">Sekali bayar</div>
                      <p className="mt-1 text-xs text-muted-foreground">Harga khusus, kuota terbatas.</p>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-baseline gap-x-1">
                        <span className="text-4xl font-semibold md:text-3xl lg:text-4xl tracking-tight text-foreground">Rp{price}</span>
                        <span className="text-sm text-muted-foreground">/bln</span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {isAnnual ? `Ditagih Rp${formatIDR(billingPlan.annualTotal)} per tahun` : "Ditagih bulanan"}
                      </p>
                    </>
                  )}
                </div>

                {billingPlan.comingSoon ? (
                  <a href={plan.href} target="_blank" rel="noopener noreferrer" className="mt-6 block">
                    <Button variant="outline" className="h-11 w-full rounded-xl">
                      <MessageCircle className="mr-2 h-4 w-4" />
                      {plan.cta}
                    </Button>
                  </a>
                ) : (
                  <Link href={`${plan.href}&interval=${isAnnual ? "annual" : "monthly"}`} className="mt-6 block">
                    <Button
                      variant={recommended ? "default" : "outline"}
                      className={cn("h-11 w-full rounded-xl", recommended && "bg-blue-600 text-white hover:bg-blue-700")}
                    >
                      {plan.cta}
                    </Button>
                  </Link>
                )}

                <ul className="mt-6 flex-1 space-y-2.5 border-t border-border pt-6">
                  {billingPlan.publicFeatures.map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5 text-sm text-foreground/80">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                <Link
                  href={plan.detailHref}
                  className="mt-5 text-sm font-medium text-muted-foreground hover:text-foreground"
                >
                  Lihat detail paket →
                </Link>
              </div>
            );
          })}
        </div>

        {/* Trial + QRIS otomatis: satu baris masing-masing */}
        <div className="mx-auto mt-8 max-w-5xl divide-y divide-border rounded-2xl border border-border">
          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="font-semibold text-foreground">Belum yakin? Coba gratis 30 hari.</div>
              <p className="text-sm text-muted-foreground">Semua fitur Pro, tanpa kartu kredit. Data tetap aman walau belum berlangganan.</p>
            </div>
            <Link href="/signup?plan=starter&trial=1" className="shrink-0">
              <Button className="rounded-xl bg-emerald-600 text-white hover:bg-emerald-700">
                Mulai trial
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </Link>
          </div>
          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <QrCode className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
              <div>
                <div className="font-semibold text-foreground">Bookinaja Pay (QRIS otomatis): 0,7% per transaksi lunas</div>
                <p className="text-sm text-muted-foreground">
                  Tanpa biaya daftar atau bulanan. Lunas tercatat sendiri, uang cair H+1.
                </p>
              </div>
            </div>
            <Link
              href="/blog/cara-kerja-qris-otomatis-bookinaja"
              className="shrink-0 text-sm font-medium text-blue-600 hover:underline"
            >
              Cara kerjanya →
            </Link>
          </div>
        </div>

        <p className="mt-10 text-center text-sm text-muted-foreground">
          Masih ragu?{" "}
          <Link href="/demos" className="font-medium text-foreground hover:underline">
            Lihat demo
          </Link>{" "}
          atau{" "}
          <Link
            href={bookinajaWaLink("Halo Bookinaja, saya mau konsultasi dulu sebelum pilih paket.")}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-foreground hover:underline"
          >
            ngobrol dengan tim kami
          </Link>
          .
        </p>
      </div>
    </section>
  );
}

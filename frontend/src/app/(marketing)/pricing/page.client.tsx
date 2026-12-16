"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { bookinajaWaLink } from "@/lib/brand";
import {
  ArrowRight,
  BarChart3,
  CalendarClock,
  Check,
  ChevronRight,
  Clock3,
  MessageCircle,
  Layers,
  Rocket,
  ScanLine,
  Sparkles,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type Plan = {
  key: (typeof BILLING_PLANS)[number]["key"];
  cta: string;
  href?: string;
  icon: React.ComponentType<{ className?: string }>;
  detailHref?: string;
  kicker: string;
  bestFor: string;
};

const trialFeatures = [
  "Trial 30 hari (fitur Pro)",
  "Tanpa kartu kredit",
  "Data aman walau belum berlangganan",
  "Bisa untuk semua mode",
];

const plans: Plan[] = [
  {
    key: "starter",
    cta: "Pilih Starter",
    href: "/signup?plan=starter",
    icon: Rocket,
    detailHref: "/pricing/starter",
    kicker: "Core booking",
    bestFor: "Untuk owner yang ingin booking dan jadwal lebih rapi.",
  },
  {
    key: "pro",
    cta: "Pilih Pro",
    href: "/signup?plan=pro",
    icon: Users,
    detailHref: "/pricing/pro",
    kicker: "Team ops",
    bestFor: "Untuk bisnis dengan staff, kasir, dan pembayaran harian.",
  },
  {
    key: "scale",
    cta: "Konsultasi via WhatsApp",
    href: bookinajaWaLink("Halo Bookinaja, saya tertarik paket Lifetime Deal.", "pricing-lifetime"),
    icon: BarChart3,
    detailHref: "/pricing/lifetime",
    kicker: "Lifetime",
    bestFor: "Fitur Pro selamanya, cukup sekali bayar.",
  },
];

const comparisonRows = [
  {
    label: "Website booking/menu dan customer portal",
    starter: true,
    pro: true,
    scale: true,
  },
  {
    label: "Booking/order dan jadwal terpusat",
    starter: true,
    pro: true,
    scale: true,
  },
  {
    label: "Akun staff dan kontrol akses",
    starter: false,
    pro: true,
    scale: true,
  },
  {
    label: "Kasir/POS, payment, dan checkout",
    starter: true,
    pro: true,
    scale: true,
  },
  {
    label: "Bayar sekali, tanpa perpanjangan",
    starter: false,
    pro: false,
    scale: true,
  },
];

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
  const billingPlans = useMemo(
    () => applyPlanPricing(pricingOverrides),
    [pricingOverrides],
  );

  const priceLabel = useMemo(
    () => (isAnnual ? "Tahunan" : "Bulanan"),
    [isAnnual],
  );
  const starterPlan = billingPlans.find((plan) => plan.key === "starter");
  const annualDiscount =
    starterPlan
      ? annualSavingsPercent(starterPlan.monthly, starterPlan.annualTotal)
      : 0;

  return (
    <section className="relative flex-1 overflow-hidden pb-20 pt-32 md:py-24">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/2 top-0 h-[900px] w-full -translate-x-1/2 bg-[radial-gradient(circle_at_50%_0%,rgba(59,130,246,0.14)_0%,transparent_68%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_78%_76%_at_50%_35%,#000_100%,transparent_100%)]" />
      </div>

      <div className="container relative z-10 px-6">
        <div className="mx-auto max-w-4xl text-center">
          <Badge
            variant="outline"
            className="border-blue-500/20 bg-blue-500/5 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-blue-600"
          >
            Pricing
          </Badge>

          <h1 className="mt-5 text-4xl font-semibold tracking-[-0.045em] text-foreground sm:text-5xl">
            Harga sederhana untuk bisnis yang ingin lebih rapi.
          </h1>

          <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-muted-foreground">
            <span className="sm:hidden">
              Mulai gratis. Lanjut saat sudah cocok.
            </span>
            <span className="hidden sm:inline">
              Coba 30 hari tanpa kartu kredit. Setelah cocok, pilih paket yang
              sesuai dengan cara bisnismu berjalan.
            </span>
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              <Pill text="Trial 30 hari" />
              <Pill text="Tanpa kartu kredit" />
              <Pill text="Upgrade kapan saja" />
          </div>

          <div className="mx-auto mt-8 max-w-3xl rounded-2xl border border-blue-500/15 bg-blue-500/[0.04] px-5 py-4">
            <p className="text-sm font-medium text-foreground/80">
              Semua paket bisa dipakai untuk{" "}
              <strong className="font-semibold text-foreground">Booking</strong>,{" "}
              <strong className="font-semibold text-foreground">Kasir/POS</strong>,
              atau keduanya. Harga mengikuti kebutuhan tim & fitur, bukan modenya.
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              {[
                { id: "booking_only", icon: CalendarClock, label: "Booking" },
                { id: "pos_only", icon: ScanLine, label: "Kasir/POS" },
                { id: "booking_pos", icon: Layers, label: "Keduanya" },
              ].map((mode) => (
                <Link
                  key={mode.id}
                  href={`/signup?mode=${mode.id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/20 bg-background/70 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-blue-600 transition-all hover:-translate-y-0.5 hover:bg-blue-600 hover:text-white"
                >
                  <mode.icon className="h-3.5 w-3.5" />
                  {mode.label}
                </Link>
              ))}
            </div>
          </div>

        </div>

        <div className="mx-auto mt-10 max-w-6xl">
          <div className="rounded-[1.5rem] border border-emerald-500/15 bg-[linear-gradient(180deg,rgba(255,255,255,0.94),rgba(240,253,244,0.88))] p-5 shadow-[0_18px_48px_rgba(15,23,42,0.045)] dark:border-emerald-500/15 dark:bg-[linear-gradient(180deg,rgba(9,16,23,0.96),rgba(8,28,21,0.96))]">
            <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-600">
                  <Clock3 className="h-3.5 w-3.5" />
                  Mulai tanpa risiko
                </div>
                <div>
                  <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                    Mulai gratis 30 hari
                  </h2>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground sm:leading-7">
                    <span className="sm:hidden">
                      Coba fitur Pro 30 hari. Lanjut berlangganan untuk tetap
                      pakai semua fitur.
                    </span>
                    <span className="hidden sm:inline">
                      Trial membuka fitur Pro selama 30 hari. Kalau belum
                      berlangganan, data & booking berjalan tetap aman, tapi
                      fitur otomatis (kasir, pembayaran online, laporan)
                      nonaktif sampai kamu memilih paket.
                    </span>
                  </p>
                </div>
                <ul className="grid gap-3 sm:grid-cols-2">
                  {trialFeatures.map((feature) => (
                    <li
                      key={feature}
                      className="flex items-start gap-3 rounded-2xl border border-border/60 bg-background/60 px-4 py-3 text-sm text-foreground/85"
                    >
                      <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
                        <Check className="h-3.5 w-3.5" />
                      </div>
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-[1.35rem] border border-border/60 bg-background/70 p-5">
                <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Mulai dari sini
                </div>
                <div className="mt-4 flex items-end gap-2">
                  <span className="text-5xl font-semibold tracking-[-0.07em] text-foreground">
                    0
                  </span>
                  <span className="pb-2 text-sm font-semibold uppercase text-muted-foreground">
                    IDR
                  </span>
                </div>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  <span className="sm:hidden">
                    Tanpa kartu kredit. Coba dulu, baru putuskan.
                  </span>
                  <span className="hidden sm:inline">
                    Tidak perlu kartu kredit. Lanjut hanya kalau Bookinaja
                    memang membantu operasional harian.
                  </span>
                </p>
                <Link href="/signup?plan=starter&trial=1" className="mt-5 block">
                  <Button className="h-11 w-full rounded-2xl bg-emerald-600 text-white hover:bg-emerald-700">
                    Mulai Trial
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-center">
          <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-card/60 p-1.5 backdrop-blur">
            <button
              onClick={() => setIsAnnual(false)}
              className={cn(
                "rounded-xl px-5 py-2.5 text-sm font-semibold transition-all",
                !isAnnual
                  ? "bg-background text-blue-600 shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Bulanan
            </button>
            <button
              onClick={() => setIsAnnual(true)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-all",
                isAnnual
                  ? "bg-background text-blue-600 shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Tahunan
              <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-600">
                Hemat {annualDiscount}%
              </span>
            </button>
          </div>
        </div>

        <div className="mx-auto mt-8 grid max-w-6xl gap-5 lg:grid-cols-3">
          {plans.map((plan) => {
            const Icon = plan.icon;
            const billingPlan = billingPlans.find((item) => item.key === plan.key);
            if (!billingPlan) return null;
            const annualEquivalent = annualMonthlyEquivalent(billingPlan.annualTotal);
            const displayMainPrice = isAnnual
              ? formatIDR(annualEquivalent)
              : formatIDR(billingPlan.monthly);
            const beforeValue = isAnnual
              ? Math.round(billingPlan.annualBefore / 12)
              : billingPlan.monthlyBefore;
            const displayBefore = beforeValue > 0 ? formatIDR(beforeValue) : "";

            return (
              <div
                key={plan.key}
                id={plan.key}
                className={cn(
                  "relative flex flex-col rounded-[1.5rem] border p-5 shadow-[0_14px_38px_rgba(15,23,42,0.045)] transition-all duration-300",
                  billingPlan.recommended
                    ? "border-blue-500 bg-card shadow-[0_22px_60px_rgba(59,130,246,0.12)]"
                    : "border-border/70 bg-card/70",
                )}
              >
                {billingPlan.recommended ? (
                  <div className="absolute -top-3 left-5 inline-flex items-center gap-2 rounded-full bg-blue-600 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white">
                    <Sparkles className="h-3.5 w-3.5" />
                    Rekomendasi
                  </div>
                ) : null}

                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-3">
                    <div className="inline-flex rounded-full border border-blue-500/15 bg-blue-500/5 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-blue-600">
                      {plan.kicker}
                    </div>
                    <div>
                      <h3 className="text-2xl font-semibold tracking-tight text-foreground">
                        {billingPlan.name}
                      </h3>
                      <p className="mt-3 text-sm leading-6 text-muted-foreground sm:leading-7">
                        {plan.bestFor}
                      </p>
                    </div>
                  </div>

                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-blue-500/8 text-blue-600">
                    <Icon className="h-5 w-5" />
                  </div>
                </div>

                <div className="mt-7 border-t border-border/70 pt-6">
                  {billingPlan.comingSoon ? (
                    <>
                      <div className="flex items-end gap-2">
                        <span className="text-[2.4rem] font-semibold leading-none tracking-[-0.05em] text-foreground">
                          Sekali bayar
                        </span>
                      </div>
                      <p className="mt-3 text-sm leading-6 text-muted-foreground">
                        Harga khusus & kuota terbatas, tanya tim kami via WhatsApp.
                      </p>
                    </>
                  ) : (
                    <>
                      {displayBefore ? (
                        <div className="text-sm font-semibold italic text-muted-foreground/45 line-through">
                          IDR {displayBefore}
                        </div>
                      ) : null}

                      <div className="mt-2 flex items-end gap-2">
                        <span className="text-sm font-semibold uppercase text-muted-foreground">
                          IDR
                        </span>
                        <span className="text-[2.85rem] font-semibold leading-none tracking-[-0.075em] text-foreground">
                          {displayMainPrice}
                        </span>
                        <span className="pb-1.5 text-sm font-semibold text-muted-foreground">
                          /bln
                        </span>
                      </div>

                      <p className="mt-3 text-sm leading-6 text-muted-foreground">
                        {priceLabel === "Tahunan"
                          ? `Ditagih IDR ${formatIDR(billingPlan.annualTotal)} sekali untuk 1 tahun.`
                          : "Fleksibel untuk mulai sekarang lalu evaluasi sambil jalan."}
                      </p>
                    </>
                  )}
                </div>

                <div className="mt-7 flex-1 border-t border-border/70 pt-6">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                    Yang didapat
                  </div>

                  <div className="mt-4 grid gap-3">
                    {billingPlan.publicFeatures.slice(0, 8).map((feature) => (
                      <div key={feature} className="flex items-start gap-3 text-sm text-foreground/85">
                        <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-500/10 text-blue-600">
                          <Check className="h-3.5 w-3.5" />
                        </div>
                        <span>{feature}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {billingPlan.comingSoon ? (
                  <div className="mt-6 space-y-3">
                    <a href={plan.href} target="_blank" rel="noopener noreferrer" className="block">
                      <Button
                        variant="secondary"
                        className="h-11 w-full rounded-2xl text-sm font-semibold hover:bg-blue-500 hover:text-white"
                      >
                        <MessageCircle className="mr-2 h-4 w-4" />
                        {plan.cta}
                      </Button>
                    </a>
                    {plan.detailHref ? (
                      <Link href={plan.detailHref} className="block">
                        <Button variant="outline" className="h-11 w-full rounded-2xl">
                          Lihat selengkapnya
                        </Button>
                      </Link>
                    ) : null}
                  </div>
                ) : (
                  <div className="mt-6 space-y-3">
                    <Link
                      href={`${plan.href}&interval=${isAnnual ? "annual" : "monthly"}`}
                      className="block"
                    >
                      <Button
                        className={cn(
                          "group h-11 w-full rounded-2xl text-sm font-semibold",
                          billingPlan.recommended
                            ? "bg-blue-600 text-white hover:bg-blue-700"
                            : "bg-secondary text-foreground hover:bg-blue-500 hover:text-white",
                        )}
                        variant={billingPlan.recommended ? "default" : "secondary"}
                      >
                        {plan.cta}
                        <ChevronRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                      </Button>
                    </Link>
                    {plan.detailHref ? (
                      <Link href={plan.detailHref} className="block">
                        <Button variant="outline" className="h-11 w-full rounded-2xl">
                          Lihat selengkapnya
                        </Button>
                      </Link>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="mx-auto mt-12 max-w-6xl rounded-[1.5rem] border border-border/70 bg-card/60 p-5 shadow-[0_14px_38px_rgba(15,23,42,0.045)] md:p-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Ringkasan fitur
              </div>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
                Lihat bedanya sekilas
              </h2>
            </div>
            <p className="max-w-xl text-sm leading-6 text-muted-foreground">
              Starter untuk operasional inti. Pro untuk tim. Lifetime = semua
              fitur Pro dengan sekali bayar.
            </p>
          </div>

          <div className="mt-6 overflow-hidden rounded-[1.5rem] border border-border/70">
            <Table className="text-sm">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[40%]">Hasil</TableHead>
                  <TableHead>Starter</TableHead>
                  <TableHead>Pro</TableHead>
                  <TableHead>Lifetime</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {comparisonRows.map((row) => (
                  <TableRow key={row.label}>
                    <TableCell className="whitespace-normal font-medium text-muted-foreground">
                      {row.label}
                    </TableCell>
                    <ComparisonCell enabled={row.starter} />
                    <ComparisonCell enabled={row.pro} />
                    <ComparisonCell enabled={row.scale} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>

        <div className="mx-auto mt-12 max-w-3xl text-center">
          <p className="text-sm leading-7 text-muted-foreground">
            Kalau masih ragu mulai dari mana, lihat demo dulu atau ngobrol dulu
            sebelum pilih paket.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <Link href="/demos">
              <Button variant="secondary" className="rounded-2xl">
                Lihat Demo
              </Button>
            </Link>
            <Link
              href={bookinajaWaLink(
                "Halo Bookinaja, saya mau konsultasi dulu sebelum pilih paket.",
                "pricing",
              )}
              target="_blank"
              rel="noreferrer"
            >
              <Button className="rounded-2xl bg-blue-600 text-white hover:bg-blue-700">
                Konsultasi dulu
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function Pill({ text }: { text: string }) {
  return (
    <span className="rounded-full border border-border bg-background/70 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
      {text}
    </span>
  );
}

function ComparisonCell({ enabled }: { enabled: boolean }) {
  if (!enabled) {
    return (
      <TableCell>
        <span className="font-semibold text-muted-foreground/40">-</span>
      </TableCell>
    );
  }

  return (
    <TableCell>
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600/10 text-blue-600">
        <Check className="h-4 w-4" />
      </span>
    </TableCell>
  );
}

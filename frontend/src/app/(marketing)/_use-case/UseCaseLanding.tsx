import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  CreditCard,
  LayoutGrid,
  Lock,
  MessageCircle,
  Package,
  Printer,
  QrCode,
  Settings2,
  Sparkles,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { bookinajaWaLink } from "@/lib/brand";
import { applyPlanPricing, fetchPlanPricing } from "@/lib/pricing";
import { blogPosts } from "../blog/posts";
import { getUseCase, type UseCase } from "./data";
import { HeroMockup } from "./mockups";
import { SOLUTIONS } from "./solutions";
import { NICHE } from "./niche";

const FEATURE_ICONS: [RegExp, LucideIcon][] = [
  [/qr/i, QrCode],
  [/stok|opname/i, Package],
  [/struk|printer/i, Printer],
  [/laporan|okupansi|terlaris/i, BarChart3],
  [/kunci|bentrok/i, Lock],
  [/notifikasi|pengingat/i, Bell],
  [/jadwal|kalender|calendar|durasi/i, CalendarDays],
  [/kas|shift/i, Wallet],
  [/bayar|pembayaran|dp|tunai|qris/i, CreditCard],
  [/staf|tim|pelanggan|penyewa|member|stempel/i, Users],
  [/mode|fleksibel/i, Settings2],
];
function featureIcon(f: string): LucideIcon {
  return FEATURE_ICONS.find(([re]) => re.test(f))?.[1] ?? LayoutGrid;
}

/** Metadata SEO untuk satu use-case. Dipakai `export const metadata` di page. */
export function buildUseCaseMetadata(slug: string): Metadata {
  const uc = getUseCase(slug);
  if (!uc) return { title: "Solusi Bookinaja" };
  return {
    title: uc.seoTitle,
    description: uc.seoDescription,
    keywords: uc.keywords,
    alternates: { canonical: `/${uc.slug}` },
    openGraph: {
      type: "website",
      locale: "id_ID",
      url: `https://bookinaja.com/${uc.slug}`,
      siteName: "Bookinaja",
      title: uc.seoTitle,
      description: uc.seoDescription,
    },
    twitter: {
      card: "summary_large_image",
      title: uc.seoTitle,
      description: uc.seoDescription,
    },
  };
}

function faqStructuredData(uc: UseCase) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: uc.faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

export async function UseCaseLanding({ slug }: { slug: string }) {
  const uc = getUseCase(slug);
  if (!uc) notFound();

  const signupHref = `/signup?mode=${uc.signupMode}`;
  const waHref = bookinajaWaLink(
    `Halo Bookinaja, saya tertarik dengan ${uc.eyebrow.toLowerCase()} untuk bisnis saya.`,
  );
  const fixes = SOLUTIONS[uc.slug];
  const niche = NICHE[uc.slug];
  const starter = applyPlanPricing(await fetchPlanPricing()).find(
    (p) => p.key === "starter",
  );
  const fromPrice =
    starter && starter.annualTotal > 0
      ? Math.round(starter.annualTotal / 12)
      : starter?.monthly ?? 0;
  const isPos = uc.signupMode === "pos_only";
  const steps = [
    ["Daftar gratis", "Buat akun bisnis dalam 2 menit, tanpa kartu kredit."],
    isPos
      ? ["Masukkan menu", "Tambah menu, harga, dan kategori dari HP atau laptop."]
      : ["Atur unit & jadwal", "Tambah unit, durasi sesi, harga, dan aturan DP."],
    isPos
      ? ["Mulai jualan", "Buka kas dan layani pelanggan langsung dari kasir."]
      : ["Bagikan link booking", "Pasang di bio Instagram & WhatsApp, booking langsung masuk."],
  ];

  return (
    <main className="blog-scope relative min-h-screen overflow-hidden bg-background pb-16 pt-40 md:pt-36">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(faqStructuredData(uc)),
        }}
      />

      <div className="pointer-events-none absolute left-1/2 top-0 h-[760px] w-full -translate-x-1/2 bg-[radial-gradient(circle_at_50%_0%,rgba(59,130,246,0.16)_0%,transparent_66%)]" />

      <div className="relative z-10 mx-auto max-w-6xl px-5 md:px-6">
        {/* Hero */}
        <section data-cta="hero" className="grid items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <Badge
              variant="outline"
              className="rounded-full border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-600"
            >
              <Sparkles className="mr-2 h-3.5 w-3.5" />
              {uc.eyebrow}
            </Badge>
            <h1 className="mt-5 [--fs:2.25rem] md:[--fs:3rem] text-foreground">
              {niche?.h1 ?? uc.h1}
            </h1>
            <p className="mt-4 text-lg leading-8 text-slate-600 dark:text-slate-300">
              {niche?.subhead ?? uc.subhead}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href={signupHref}>
                <Button className="h-12 w-full rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white hover:bg-blue-700 sm:w-auto">
                  Coba Gratis 30 Hari
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </Link>
              <Link href={waHref} target="_blank" rel="noopener noreferrer">
                <Button
                  variant="outline"
                  className="h-12 w-full rounded-xl px-6 text-sm font-semibold sm:w-auto"
                >
                  <MessageCircle className="mr-2 h-4 w-4" />
                  Tanya via WhatsApp
                </Button>
              </Link>
            </div>
            {fromPrice > 0 && (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                Mulai Rp{fromPrice.toLocaleString("id-ID")}/bulan · coba gratis
                tanpa kartu kredit
              </p>
            )}
            <div className="mt-8">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Cocok untuk
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {uc.audience.map((item) => (
                  <span
                    key={item}
                    className="rounded-full bg-slate-100 px-3 py-1.5 text-sm font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <HeroMockup mode={uc.signupMode} units={uc.mockupUnits} />
        </section>

        {niche && (
          <section data-cta="niche_timeline" className="mt-24">
            <p className="text-sm font-bold uppercase tracking-wider text-blue-600">
              Contoh alur kerja
            </p>
            <h2 className="mt-2 max-w-2xl [--fs:1.75rem] md:[--fs:2.25rem] text-foreground">
              Sehari di {niche.dayLabel} kamu, dengan Bookinaja
            </h2>
            <ol className="relative mt-10 space-y-5 border-l-2 border-blue-500/20 pl-6 md:pl-8">
              {niche.day.map((m) => (
                <li key={m.time} className="relative">
                  <span className="absolute -left-[33px] top-5 flex h-4 w-4 items-center justify-center rounded-full border-4 border-background bg-blue-600 md:-left-[41px]" />
                  <div className="grid overflow-hidden rounded-2xl border border-border md:grid-cols-[120px_1fr_1.2fr]">
                    <div className="flex items-center bg-blue-600 px-5 py-3 text-lg font-black text-white md:justify-center md:py-0">
                      {m.time}
                    </div>
                    <div className="bg-slate-50 p-5 dark:bg-slate-900/60">
                      <p className="text-xs font-bold uppercase tracking-wider text-rose-600">Situasi</p>
                      <p className="mt-1.5 text-[15px] font-semibold leading-6 text-slate-800 dark:text-slate-100">
                        {m.situation}
                      </p>
                    </div>
                    <div className="bg-card p-5">
                      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-600">
                        <Check className="h-3.5 w-3.5" /> Dengan Bookinaja
                      </p>
                      <p className="mt-1.5 text-[15px] leading-6 text-slate-700 dark:text-slate-200">
                        {m.fix}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-8 flex justify-center">
              <Link href={signupHref}>
                <Button className="h-12 rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white hover:bg-blue-700">
                  Coba alur ini gratis 30 hari
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </Link>
            </div>
          </section>
        )}

        {/* Sebelum vs sesudah */}
        <section className="mt-24">
          <p className="text-sm font-bold uppercase tracking-wider text-blue-600">
            Masalah yang beres
          </p>
          <h2 className="mt-2 max-w-2xl [--fs:1.75rem] md:[--fs:2.25rem] text-foreground">
            Dari repot manual ke operasional yang rapi
          </h2>
          <div className="mt-8 space-y-4">
            {uc.painPoints.map((p, i) => (
              <div
                key={p.title}
                className="grid overflow-hidden rounded-2xl border border-border md:grid-cols-2"
              >
                <div className="bg-slate-50 p-6 dark:bg-slate-900/60">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-600">
                    <X className="h-4 w-4" /> Sebelum
                  </div>
                  <h3 className="mt-2 [--fs:1.125rem] text-foreground">{p.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-slate-600 dark:text-slate-400">
                    {p.body}
                  </p>
                </div>
                <div className="bg-card p-6">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-600">
                    <Check className="h-4 w-4" /> Dengan Bookinaja
                  </div>
                  <p className="mt-2 text-base leading-7 text-slate-800 dark:text-slate-100">
                    {fixes?.[i] ?? p.body}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {uc.packages && <PackageExamples packages={uc.packages} />}

        {/* Fitur */}
        <section className="mt-24">
          <p className="text-sm font-bold uppercase tracking-wider text-blue-600">
            Fitur
          </p>
          <h2 className="mt-2 [--fs:1.75rem] md:[--fs:2.25rem] text-foreground">
            Yang kamu dapat
          </h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {uc.features.map((feature) => {
              const Icon = featureIcon(feature);
              return (
                <div
                  key={feature}
                  className="rounded-2xl border border-border bg-card p-5 transition-colors hover:border-blue-500/40"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/10 text-blue-600">
                    <Icon className="h-5 w-5" />
                  </span>
                  <p className="mt-4 text-base font-semibold leading-6 text-foreground">
                    {feature}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Cara mulai */}
        <section className="mt-24 rounded-3xl bg-slate-50 p-6 dark:bg-slate-900/60 md:p-10">
          <h2 className="[--fs:1.75rem] md:[--fs:2.25rem] text-foreground">
            Mulai dalam 3 langkah
          </h2>
          <ol className="mt-8 grid gap-6 md:grid-cols-3">
            {steps.map(([t, d], i) => (
              <li key={t} className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-600 text-base font-bold text-white">
                  {i + 1}
                </span>
                <div>
                  <h3 className="[--fs:1.0625rem] text-foreground">{t}</h3>
                  <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-400">
                    {d}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* FAQ */}
        <section className="mx-auto mt-24 max-w-3xl">
          <h2 className="text-center [--fs:1.75rem] md:[--fs:2.25rem] text-foreground">
            Pertanyaan yang sering ditanyakan
          </h2>
          <div className="mt-8 divide-y divide-border rounded-2xl border border-border bg-card">
            {uc.faqs.map((f) => (
              <details key={f.q} className="group px-6 py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-foreground">
                  {f.q}
                  <ChevronDown className="h-5 w-5 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
                </summary>
                <p className="mt-3 text-base leading-7 text-slate-600 dark:text-slate-300">
                  {f.a}
                </p>
              </details>
            ))}
          </div>
        </section>

        <RelatedArticles slugs={uc.articles} />
        <RelatedLinks uc={uc} />

        {/* Final CTA */}
        <section data-cta="final_cta" className="mt-16 overflow-hidden rounded-3xl bg-[#070b1a] p-8 text-white md:p-12">
          <div className="grid items-center gap-8 md:grid-cols-[1fr_auto]">
            <div>
              <h2 className="max-w-2xl [--fs:1.75rem] md:[--fs:2.25rem] text-white">
                Siap mencoba {uc.eyebrow}?
              </h2>
              <p className="mt-3 max-w-xl text-base leading-7 text-white/60">
                Mulai gratis dalam beberapa menit. Ubah mode kapan saja sesuai
                kebutuhan bisnismu.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row md:flex-col">
              <Link href={signupHref}>
                <Button className="h-12 w-full rounded-xl bg-white px-6 text-sm font-semibold text-slate-950 hover:bg-blue-50">
                  Coba Gratis
                </Button>
              </Link>
              <Link href={waHref} target="_blank" rel="noopener noreferrer">
                <Button
                  variant="outline"
                  className="h-12 w-full rounded-xl border-white/20 bg-white/10 px-6 text-sm font-semibold text-white hover:bg-white hover:text-slate-950"
                >
                  Tanya via WhatsApp
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function PackageExamples({
  packages,
}: {
  packages: NonNullable<UseCase["packages"]>;
}) {
  return (
    <section className="mt-24">
      <p className="text-sm font-bold uppercase tracking-wider text-blue-600">
        Contoh paket
      </p>
      <h2 className="mt-2 max-w-2xl [--fs:1.75rem] md:[--fs:2.25rem] text-foreground">
        {packages.title}
      </h2>
      <p className="mt-3 max-w-2xl text-base leading-7 text-slate-600 dark:text-slate-300">
        {packages.intro}
      </p>
      <ul className="mt-8 divide-y divide-border rounded-2xl border border-border bg-card">
        {packages.rows.map((row) => (
          <li
            key={row.name}
            className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 px-5 py-4 md:grid-cols-[1fr_2fr_90px] md:items-center md:px-6"
          >
            <span className="text-base font-semibold text-foreground">
              {row.name}
            </span>
            <span className="whitespace-nowrap text-sm font-semibold text-blue-600 md:order-3 md:text-right">
              {row.duration}
            </span>
            <span className="col-span-2 text-sm leading-6 text-slate-600 dark:text-slate-400 md:col-span-1">
              {row.note}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-sm font-semibold text-foreground">
        {packages.extrasLabel}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {packages.extras.map((item) => (
          <span
            key={item}
            className="rounded-full bg-slate-100 px-3 py-1.5 text-sm font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {item}
          </span>
        ))}
      </div>
    </section>
  );
}

function RelatedArticles({ slugs = [] }: { slugs?: string[] }) {
  const posts = slugs.flatMap(
    (slug) => blogPosts.find((p) => p.slug === slug) ?? [],
  );
  if (posts.length === 0) return null;

  return (
    <section className="mt-24">
      <h2 className="[--fs:1.5rem] text-foreground">Panduan terkait</h2>
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {posts.map((p) => (
          <Link
            key={p.slug}
            href={`/blog/${p.slug}`}
            className="group rounded-2xl border border-border bg-card p-5 transition-colors hover:border-blue-500/50"
          >
            <h3 className="[--fs:1.0625rem] text-foreground group-hover:text-blue-600">
              {p.title}
            </h3>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
              {p.excerpt}
            </p>
          </Link>
        ))}
      </div>
    </section>
  );
}

function RelatedLinks({ uc }: { uc: UseCase }) {
  const related = uc.related
    .map((slug) => getUseCase(slug))
    .filter((x): x is UseCase => Boolean(x));
  if (related.length === 0) return null;

  return (
    <section className="mt-16">
      <p className="text-sm font-bold uppercase tracking-wider text-blue-600">
        Lihat juga
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {related.map((r) => (
          <Link
            key={r.slug}
            href={`/${r.slug}`}
            className="group flex items-center justify-between rounded-2xl border border-border bg-card/70 px-5 py-4 transition-colors hover:border-blue-500/50"
          >
            <span className="text-sm font-semibold text-foreground">
              {r.eyebrow}
            </span>
            <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-blue-500" />
          </Link>
        ))}
      </div>
    </section>
  );
}

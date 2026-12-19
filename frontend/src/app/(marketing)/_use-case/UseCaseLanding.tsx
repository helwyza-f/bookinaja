import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check, ChevronDown, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { bookinajaWaLink } from "@/lib/brand";
import { applyPlanPricing, fetchPlanPricing } from "@/lib/pricing";
import { blogPosts } from "../blog/posts";
import { BlogCover } from "../blog/meta";
import { getUseCase, type UseCase } from "./data";
import { BookingMockup, PosMockup } from "./mockups";
import { DepositPhone, PackagePhone, SchedulePhone } from "./phones";
import { SCENES, scenePhoto, type BookingFlow } from "./scenes";
import { SOLUTIONS } from "./solutions";
import { NICHE } from "./niche";

const H2 = "[--fs:1.85rem] md:[--fs:2.5rem] text-foreground text-balance";
const WRAP = "mx-auto max-w-6xl px-5 md:px-6";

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

  const scene = SCENES[uc.slug] ?? SCENES["aplikasi-booking"];
  const withPos = uc.signupMode !== "booking_only";

  return (
    <main className="blog-scope overflow-hidden bg-background">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(faqStructuredData(uc)),
        }}
      />

      {/* Hero: bidang biru + foto usaha, contoh layar menimpa foto */}
      <section data-cta="hero" className="relative bg-blue-700 text-white">
        <div className="lg:absolute lg:inset-y-0 lg:right-0 lg:w-[46%]">
          <div className="relative h-72 pt-24 sm:h-96 lg:h-full lg:pt-0">
            <Image
              src={scenePhoto(scene)}
              alt={scene.alt}
              fill
              priority
              sizes="(min-width: 1024px) 46vw, 100vw"
              className="object-cover"
            />
          </div>
        </div>
        <div
          className={`relative ${WRAP} grid lg:min-h-[680px] lg:grid-cols-[1.12fr_1fr] lg:items-center`}
        >
          <div className="pb-14 pt-10 lg:pb-20 lg:pr-16 lg:pt-36">
            <h1 className="[--fs:2.35rem] md:[--fs:3.35rem] text-white text-balance">
              {niche?.h1 ?? uc.h1}
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-blue-50">
              {niche?.subhead ?? uc.subhead}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href={signupHref}>
                <Button className="h-12 w-full rounded-xl bg-white px-6 text-sm font-semibold text-blue-700 hover:bg-blue-50 sm:w-auto">
                  Coba gratis 30 hari
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </Link>
              <Link href={waHref} target="_blank" rel="noopener noreferrer">
                <Button
                  variant="outline"
                  className="h-12 w-full rounded-xl border-white/50 bg-transparent px-6 text-sm font-semibold text-white hover:bg-white hover:text-blue-700 dark:border-white/50 dark:bg-transparent sm:w-auto"
                >
                  <MessageCircle className="mr-2 h-4 w-4" />
                  Tanya via WhatsApp
                </Button>
              </Link>
            </div>
            <p className="mt-4 text-sm text-blue-100">
              {fromPrice > 0 &&
                `Mulai Rp${fromPrice.toLocaleString("id-ID")}/bulan, dibayar tahunan. `}
              Tanpa kartu kredit.
            </p>
            <p className="mt-8 border-t border-white/25 pt-5 text-sm leading-6 text-blue-50">
              <span className="font-semibold text-white">Cocok untuk </span>
              {uc.audience.join(" · ")}
            </p>
          </div>
          <div className="hidden justify-center pb-16 pt-32 lg:flex">
            {scene.flow ? (
              <PackagePhone flow={scene.flow} className="rotate-2" />
            ) : (
              <PosMockup className="w-full max-w-[460px] border-0" />
            )}
          </div>
        </div>
      </section>

      {scene.flow ? (
        <BookingFlowSection flow={scene.flow} />
      ) : (
        <section className={`${WRAP} pt-14 lg:hidden`}>
          <PosMockup />
        </section>
      )}

      {niche && (
        <section data-cta="niche_timeline" className={`${WRAP} pt-20 md:pt-28`}>
          <h2 className={`max-w-2xl ${H2}`}>
            Sehari di {niche.dayLabel} kamu, dengan Bookinaja
          </h2>
          <ol className="mt-10 border-t border-border">
            {niche.day.map((m) => (
              <li
                key={m.time}
                className="grid gap-x-8 gap-y-2 border-b border-border py-6 md:grid-cols-[110px_1fr_1.25fr] md:items-baseline md:py-7"
              >
                <span className="text-2xl font-bold tabular-nums text-blue-600 md:text-3xl">
                  {m.time}
                </span>
                <p className="text-lg leading-7 text-foreground [font-weight:600!important]">
                  {m.situation}
                </p>
                <p className="text-base leading-7 text-slate-600 dark:text-slate-300">
                  {m.fix}
                </p>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Dulu vs sekarang */}
      <section className="mt-20 bg-slate-950 py-16 text-white md:mt-28 md:py-24">
        <div className={WRAP}>
          <h2 className="max-w-2xl [--fs:1.85rem] md:[--fs:2.5rem] text-white text-balance">
            Yang tidak perlu kamu kerjakan manual lagi
          </h2>
          <div className="mt-10 grid gap-x-12 gap-y-10 md:grid-cols-2">
            {uc.painPoints.map((p, i) => (
              <div key={p.title} className="border-t border-white/20 pt-5">
                <h3 className="[--fs:1.3rem] text-white">{p.title}</h3>
                {fixes?.[i] && (
                  <p className="mt-2 text-base leading-7 text-slate-400">
                    {p.body}
                  </p>
                )}
                <p className="mt-4 flex gap-3 text-base leading-7 text-white">
                  <Check className="mt-1 h-5 w-5 shrink-0 text-blue-400" />
                  {fixes?.[i] ?? p.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {uc.packages && <PackageExamples packages={uc.packages} />}

      {/* Fitur */}
      <section className={`${WRAP} pt-20 md:pt-28`}>
        <div className="grid gap-10 lg:grid-cols-[1fr_1.15fr] lg:items-center lg:gap-16">
          <div>
            <h2 className={H2}>Semua yang kamu butuhkan, satu aplikasi</h2>
            <ul className="mt-7 space-y-3.5">
              {uc.features.map((feature) => (
                <li
                  key={feature}
                  className="flex gap-3 text-base leading-7 text-slate-700 dark:text-slate-200"
                >
                  <Check className="mt-1 h-5 w-5 shrink-0 text-blue-600" />
                  {feature}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-3xl bg-blue-600 p-4 sm:p-8">
            {!isPos && (
              <BookingMockup
                className="border-0 shadow-none"
                units={scene.flow?.units}
              />
            )}
            {withPos && (
              <PosMockup
                className={isPos ? "border-0 shadow-none" : "mt-4 border-0 shadow-none"}
              />
            )}
          </div>
        </div>
      </section>

      {/* Cara mulai */}
      <section className={`${WRAP} pt-20 md:pt-28`}>
        <h2 className={H2}>Mulai dalam 3 langkah</h2>
        <ol className="mt-9 grid gap-8 md:grid-cols-3">
          {steps.map(([t, d], i) => (
            <li key={t} className="border-t-2 border-blue-600 pt-5">
              <h3 className="[--fs:1.25rem] text-foreground">
                {i + 1}. {t}
              </h3>
              <p className="mt-2 text-base leading-7 text-slate-600 dark:text-slate-300">
                {d}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {/* FAQ */}
      <section className={`${WRAP} pt-20 md:pt-28`}>
        <div className="grid gap-8 lg:grid-cols-[1fr_1.7fr] lg:gap-16">
          <div>
            <h2 className={H2}>Pertanyaan yang sering ditanyakan</h2>
            <p className="mt-4 text-base leading-7 text-slate-600 dark:text-slate-300">
              Ada yang belum terjawab?{" "}
              <Link
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-blue-600 underline underline-offset-4"
              >
                Tanya lewat WhatsApp
              </Link>
            </p>
          </div>
          <div className="divide-y divide-border border-y border-border">
            {uc.faqs.map((f) => (
              <details key={f.q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold text-foreground">
                  {f.q}
                  <ChevronDown className="h-5 w-5 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
                </summary>
                <p className="mt-3 text-base leading-7 text-slate-600 dark:text-slate-300">
                  {f.a}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <RelatedArticles uc={uc} />
      <RelatedLinks uc={uc} />

      {/* CTA akhir */}
      <section data-cta="final_cta" className="mt-20 bg-blue-700 text-white md:mt-28">
        <div
          className={`${WRAP} grid gap-8 py-16 md:grid-cols-[1fr_auto] md:items-center md:py-20`}
        >
          <div>
            <h2 className="max-w-2xl [--fs:1.85rem] md:[--fs:2.5rem] text-white text-balance">
              Coba dengan jadwal dan harga usahamu sendiri
            </h2>
            <p className="mt-3 max-w-xl text-base leading-7 text-blue-50">
              Semua fitur Pro terbuka selama 30 hari. Kalau bingung menyiapkannya,
              tim kami bantu lewat WhatsApp.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row md:flex-col">
            <Link href={signupHref}>
              <Button className="h-12 w-full rounded-xl bg-white px-6 text-sm font-semibold text-blue-700 hover:bg-blue-50">
                Coba gratis 30 hari
              </Button>
            </Link>
            <Link href={waHref} target="_blank" rel="noopener noreferrer">
              <Button
                variant="outline"
                className="h-12 w-full rounded-xl border-white/50 bg-transparent px-6 text-sm font-semibold text-white hover:bg-white hover:text-blue-700 dark:border-white/50 dark:bg-transparent"
              >
                Tanya via WhatsApp
              </Button>
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}

function BookingFlowSection({ flow }: { flow: BookingFlow }) {
  const screens = [
    {
      title: "Pilih paket",
      body: "Harga dan durasi terlihat jelas, tanpa perlu tanya dulu.",
      phone: <PackagePhone flow={flow} />,
    },
    {
      title: "Pilih jam yang kosong",
      body: "Jam yang sudah dipesan orang lain tidak bisa dipilih.",
      phone: <SchedulePhone flow={flow} />,
    },
    {
      title: "Bayar DP",
      body: "Booking masuk ke jadwalmu, sisanya dilunasi di tempat.",
      phone: <DepositPhone flow={flow} />,
    },
  ];
  return (
    <section className="bg-blue-50 py-16 dark:bg-slate-900 md:py-24">
      <div className={WRAP}>
        <h2 className={`max-w-2xl ${H2}`}>
          Yang dilihat pelangganmu saat membuka link booking
        </h2>
        <ol className="-mx-5 mt-10 flex snap-x snap-mandatory gap-6 overflow-x-auto px-5 pb-6 md:mx-0 md:grid md:grid-cols-3 md:gap-8 md:overflow-visible md:px-0 md:pb-0">
          {screens.map((s, i) => (
            <li key={s.title} className="w-[270px] shrink-0 snap-center md:w-auto">
              <h3 className="[--fs:1.25rem] text-foreground">
                {i + 1}. {s.title}
              </h3>
              <p className="mb-6 mt-1.5 text-base leading-7 text-slate-600 dark:text-slate-300 md:min-h-14">
                {s.body}
              </p>
              {s.phone}
            </li>
          ))}
        </ol>
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400 md:mt-8">
          Contoh tampilan. Nama, paket, harga, dan besaran DP kamu yang atur.
        </p>
      </div>
    </section>
  );
}

function PackageExamples({
  packages,
}: {
  packages: NonNullable<UseCase["packages"]>;
}) {
  return (
    <section className={`${WRAP} pt-20 md:pt-28`}>
      <div className="grid gap-8 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
        <div>
          <h2 className={H2}>{packages.title}</h2>
          <p className="mt-4 text-base leading-7 text-slate-600 dark:text-slate-300">
            {packages.intro}
          </p>
          <h3 className="mt-8 [--fs:1.0625rem] text-foreground">
            {packages.extrasLabel}
          </h3>
          <p className="mt-1.5 text-base leading-7 text-slate-600 dark:text-slate-300">
            {packages.extras.join(", ")}.
          </p>
        </div>
        <ul className="border-t border-border">
          {packages.rows.map((row) => (
            <li
              key={row.name}
              className="flex items-baseline justify-between gap-6 border-b border-border py-5"
            >
              <div>
                <h3 className="[--fs:1.3rem] text-foreground">{row.name}</h3>
                <p className="mt-1 text-base leading-7 text-slate-600 dark:text-slate-300">
                  {row.note}
                </p>
              </div>
              <span className="whitespace-nowrap text-lg font-bold text-blue-600">
                {row.duration}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Artikel pilihan, atau artikel yang CTA-nya mengarah ke halaman ini. */
function RelatedArticles({ uc }: { uc: UseCase }) {
  const posts = (
    uc.articles
      ? uc.articles.flatMap((slug) => blogPosts.find((p) => p.slug === slug) ?? [])
      : blogPosts.filter((p) => p.ctaHref === `/${uc.slug}`)
  ).slice(0, 3);
  if (posts.length === 0) return null;

  return (
    <section className={`${WRAP} pt-20 md:pt-28`}>
      <h2 className={H2}>Panduan terkait</h2>
      <div className="mt-8 grid gap-8 md:grid-cols-3">
        {posts.map((p) => (
          <Link key={p.slug} href={`/blog/${p.slug}`} className="group">
            <BlogCover post={p} size="sm" className="rounded-xl" />
            <h3 className="mt-4 [--fs:1.15rem] text-foreground group-hover:text-blue-600">
              {p.title}
            </h3>
          </Link>
        ))}
      </div>
    </section>
  );
}

function RelatedLinks({ uc }: { uc: UseCase }) {
  const related = uc.related.flatMap((slug) => getUseCase(slug) ?? []);
  if (related.length === 0) return null;

  return (
    <section className={`${WRAP} pt-12`}>
      <p className="text-base leading-7 text-slate-600 dark:text-slate-300">
        Lihat juga:{" "}
        {related.map((r, i) => (
          <span key={r.slug}>
            {i > 0 && ", "}
            <Link
              href={`/${r.slug}`}
              className="font-semibold text-blue-600 underline underline-offset-4"
            >
              {r.eyebrow}
            </Link>
          </span>
        ))}
      </p>
    </section>
  );
}

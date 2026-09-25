import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  MessageCircle,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { bookinajaWaLink } from "@/lib/brand";
import { getUseCase, type UseCase } from "./data";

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

export function UseCaseLanding({ slug }: { slug: string }) {
  const uc = getUseCase(slug);
  if (!uc) notFound();

  const signupHref = `/signup?mode=${uc.signupMode}`;
  const waHref = bookinajaWaLink(
    `Halo Bookinaja, saya tertarik dengan ${uc.eyebrow.toLowerCase()} untuk bisnis saya.`,
  );

  return (
    <main className="relative min-h-screen overflow-hidden bg-background pb-16 pt-32 md:pt-24">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(faqStructuredData(uc)),
        }}
      />

      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute left-1/2 top-0 h-[760px] w-full -translate-x-1/2 bg-[radial-gradient(circle_at_50%_0%,rgba(59,130,246,0.2)_0%,transparent_66%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:48px_48px]" />
      </div>

      <div className="container relative z-10 mx-auto max-w-7xl px-6">
        {/* Hero */}
        <section className="max-w-3xl">
          <Badge
            variant="outline"
            className="rounded-full border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-blue-500"
          >
            <Sparkles className="mr-2 h-3.5 w-3.5 fill-current" />
            {uc.eyebrow}
          </Badge>
          <h1 className="mt-5 text-4xl font-semibold leading-[1.06] tracking-[-0.045em] text-foreground md:text-5xl">
            {uc.h1}
          </h1>
          <p className="mt-4 text-base font-medium leading-7 text-muted-foreground">
            {uc.subhead}
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href={signupHref}>
              <Button className="h-11 rounded-2xl bg-blue-600 px-6 text-[11px] font-semibold uppercase tracking-[0.1em] text-white hover:bg-blue-700">
                Mulai Gratis
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </Link>
            <Link href={waHref} target="_blank" rel="noopener noreferrer">
              <Button
                variant="outline"
                className="h-11 rounded-2xl px-6 text-[11px] font-semibold uppercase tracking-[0.1em]"
              >
                <MessageCircle className="mr-2 h-4 w-4" />
                Tanya via WhatsApp
              </Button>
            </Link>
          </div>
        </section>

        {/* Audience */}
        <section className="mt-12">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-500">
            Cocok untuk
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {uc.audience.map((item) => (
              <span
                key={item}
                className="rounded-full border border-border bg-card/70 px-4 py-2 text-sm font-semibold text-foreground"
              >
                {item}
              </span>
            ))}
          </div>
        </section>

        {/* Pain points */}
        <section className="mt-12 grid gap-5 md:grid-cols-3">
          {uc.painPoints.map((p) => (
            <div
              key={p.title}
              className="rounded-[1.5rem] border border-border bg-card/70 p-6 shadow-sm backdrop-blur-xl"
            >
              <h2 className="text-lg font-bold tracking-[-0.02em] text-foreground">
                {p.title}
              </h2>
              <p className="mt-3 text-sm font-medium leading-7 text-muted-foreground">
                {p.body}
              </p>
            </div>
          ))}
        </section>

        {/* Features */}
        <section className="mt-12 rounded-[1.5rem] border border-border bg-card/70 p-6 shadow-sm backdrop-blur-xl md:p-8">
          <h2 className="text-2xl font-bold tracking-[-0.035em] text-foreground md:text-[1.8rem]">
            Yang kamu dapat
          </h2>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {uc.features.map((feature) => (
              <div
                key={feature}
                className="flex items-center gap-3 rounded-2xl border border-border bg-background/70 px-4 py-4"
              >
                <CheckCircle2 className="h-5 w-5 shrink-0 text-blue-500" />
                <span className="text-sm font-semibold">{feature}</span>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section className="mt-12">
          <h2 className="text-2xl font-bold tracking-[-0.035em] text-foreground md:text-[1.8rem]">
            Pertanyaan yang sering ditanyakan
          </h2>
          <div className="mt-6 space-y-4">
            {uc.faqs.map((f) => (
              <div
                key={f.q}
                className="rounded-[1.5rem] border border-border bg-card/70 p-6 shadow-sm backdrop-blur-xl"
              >
                <h3 className="text-base font-bold text-foreground">{f.q}</h3>
                <p className="mt-2 text-sm font-medium leading-7 text-muted-foreground">
                  {f.a}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Related */}
        <RelatedLinks uc={uc} />

        {/* Final CTA */}
        <section className="mt-12 overflow-hidden rounded-[1.5rem] bg-[#070b1a] p-6 text-white md:p-8">
          <div className="grid items-center gap-8 md:grid-cols-[1fr_auto]">
            <div>
              <h2 className="max-w-3xl text-3xl font-semibold leading-[1.08] tracking-[-0.035em] md:text-[2.15rem]">
                Siap mencoba {uc.eyebrow}?
              </h2>
              <p className="mt-4 max-w-2xl text-sm font-medium leading-7 text-white/55">
                Mulai gratis dalam beberapa menit. Ubah mode kapan saja sesuai
                kebutuhan bisnismu.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row md:flex-col">
              <Link href={signupHref}>
                <Button className="h-11 w-full rounded-2xl bg-white px-6 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-950 hover:bg-blue-50">
                  Mulai Gratis
                </Button>
              </Link>
              <Link href={waHref} target="_blank" rel="noopener noreferrer">
                <Button
                  variant="outline"
                  className="h-11 w-full rounded-2xl border-white/20 bg-white/10 px-6 text-[11px] font-semibold uppercase tracking-[0.1em] text-white hover:bg-white hover:text-slate-950"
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

function RelatedLinks({ uc }: { uc: UseCase }) {
  const related = uc.related
    .map((slug) => getUseCase(slug))
    .filter((x): x is UseCase => Boolean(x));
  if (related.length === 0) return null;

  return (
    <section className="mt-12">
      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-500">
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

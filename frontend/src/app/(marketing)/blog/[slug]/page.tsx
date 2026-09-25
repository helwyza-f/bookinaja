import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { blogPosts, getBlogPost, type BlogPost } from "../posts";
import { formatBlogDate } from "../format";

export function generateStaticParams() {
  return blogPosts.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const post = getBlogPost(slug);
  if (!post) return { title: "Artikel tidak ditemukan" };

  return {
    title: post.title,
    description: post.description,
    keywords: post.keywords,
    alternates: { canonical: `/blog/${post.slug}` },
    openGraph: {
      type: "article",
      locale: "id_ID",
      url: `https://bookinaja.com/blog/${post.slug}`,
      siteName: "Bookinaja",
      title: post.title,
      description: post.description,
      publishedTime: post.datePublished,
      modifiedTime: post.dateModified ?? post.datePublished,
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: post.description,
    },
  };
}

function structuredData(post: BlogPost) {
  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.description,
    inLanguage: "id-ID",
    datePublished: post.datePublished,
    dateModified: post.dateModified ?? post.datePublished,
    mainEntityOfPage: `https://bookinaja.com/blog/${post.slug}`,
    author: { "@type": "Organization", name: "Bookinaja" },
    publisher: {
      "@type": "Organization",
      name: "Bookinaja",
      logo: {
        "@type": "ImageObject",
        url: "https://bookinaja.com/logo/logo_bookinaja_frameless.webp",
      },
    },
  };

  const faq =
    post.faqs && post.faqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: post.faqs.map((f) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        }
      : null;

  return faq ? [article, faq] : [article];
}

export default async function BlogArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const post = getBlogPost(slug);
  if (!post) notFound();

  return (
    <main className="relative min-h-screen overflow-hidden bg-background pb-16 pt-32 md:pt-24">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData(post)),
        }}
      />

      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute left-1/2 top-0 h-[620px] w-full -translate-x-1/2 bg-[radial-gradient(circle_at_50%_0%,rgba(59,130,246,0.16)_0%,transparent_66%)]" />
      </div>

      <article className="container relative z-10 mx-auto max-w-3xl px-6">
        <Link
          href="/blog"
          className="mb-8 inline-flex items-center gap-2 rounded-full border border-border bg-background/70 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground transition-colors hover:text-blue-500"
        >
          <ArrowLeft className="h-4 w-4" />
          Semua artikel
        </Link>

        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          {formatBlogDate(post.datePublished)} · {post.readingMinutes} menit baca
        </p>
        <h1 className="mt-3 text-3xl font-semibold leading-[1.1] tracking-[-0.04em] text-foreground md:text-4xl">
          {post.title}
        </h1>

        <div className="mt-8 space-y-5">
          {post.body.map((block, i) => {
            if (block.type === "h2") {
              return (
                <h2
                  key={i}
                  className="pt-2 text-2xl font-bold tracking-[-0.03em] text-foreground"
                >
                  {block.text}
                </h2>
              );
            }
            if (block.type === "ul") {
              return (
                <ul key={i} className="space-y-2 pl-1">
                  {block.items.map((item) => (
                    <li
                      key={item}
                      className="flex gap-3 text-base font-medium leading-7 text-muted-foreground"
                    >
                      <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" />
                      {item}
                    </li>
                  ))}
                </ul>
              );
            }
            return (
              <p
                key={i}
                className="text-base font-medium leading-8 text-muted-foreground"
              >
                {block.text}
              </p>
            );
          })}
        </div>

        {post.faqs && post.faqs.length > 0 && (
          <section className="mt-12">
            <h2 className="text-2xl font-bold tracking-[-0.035em] text-foreground">
              Pertanyaan terkait
            </h2>
            <div className="mt-6 space-y-4">
              {post.faqs.map((f) => (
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
        )}

        {post.ctaHref && (
          <section className="mt-12 overflow-hidden rounded-[1.5rem] bg-[#070b1a] p-6 text-white md:p-8">
            <h2 className="max-w-2xl text-2xl font-semibold leading-[1.12] tracking-[-0.03em] md:text-3xl">
              Siap merapikan operasional bisnismu?
            </h2>
            <p className="mt-3 max-w-2xl text-sm font-medium leading-7 text-white/55">
              Mulai gratis dengan Bookinaja dan ubah mode kapan saja sesuai
              kebutuhan.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <Link href="/signup">
                <Button className="h-11 rounded-2xl bg-white px-6 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-950 hover:bg-blue-50">
                  Mulai Gratis
                </Button>
              </Link>
              <Link href={post.ctaHref}>
                <Button
                  variant="outline"
                  className="h-11 rounded-2xl border-white/20 bg-white/10 px-6 text-[11px] font-semibold uppercase tracking-[0.1em] text-white hover:bg-white hover:text-slate-950"
                >
                  {post.ctaLabel ?? "Pelajari lebih lanjut"}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </Link>
            </div>
          </section>
        )}
      </article>
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { blogPosts, getBlogPost, type BlogPost } from "../posts";
import { formatBlogDate } from "../format";
import {
  BlogCover,
  CATEGORIES,
  categoryOf,
  headingId,
  photoOf,
  relatedPosts,
} from "../meta";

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
      images: photoOf(post) ? [photoOf(post)!.src] : undefined,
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

  const catKey = categoryOf(post);
  const cat = CATEGORIES[catKey];
  const toc = post.body.filter((b) => b.type === "h2").map((b) => b.text);
  const related = relatedPosts(post);
  const [lead, ...blocks] =
    post.body[0]?.type === "p" ? post.body : [null, ...post.body];

  return (
    <main className="blog-scope min-h-screen bg-background pb-20 pt-32 md:pt-28">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData(post)),
        }}
      />

      <article className="mx-auto max-w-6xl px-5 md:px-6">
        <header className="mx-auto max-w-3xl">
          <nav className="flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400">
            <Link href="/blog" className="hover:text-foreground">
              Blog
            </Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <Link
              href={`/blog?k=${catKey}`}
              className={cn("font-semibold hover:underline", cat.accent)}
            >
              {cat.label}
            </Link>
          </nav>
          <h1 className="mt-4 [--fs:2rem] md:[--fs:2.6rem] text-foreground">
            {post.title}
          </h1>
          {lead && lead.type === "p" && (
            <p className="mt-4 text-lg leading-8 text-slate-600 dark:text-slate-300 md:text-xl">
              {lead.text}
            </p>
          )}
          <div className="mt-6 flex items-center gap-3 border-y border-border py-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">
              B
            </span>
            <div className="text-sm">
              <div className="font-semibold text-foreground">Tim Bookinaja</div>
              <div className="text-slate-500 dark:text-slate-400">
                {formatBlogDate(post.datePublished)} · {post.readingMinutes}{" "}
                menit baca
              </div>
            </div>
          </div>
        </header>

        <figure className="mx-auto mt-8 max-w-4xl">
          <BlogCover
            post={post}
            size="lg"
            className="rounded-2xl md:aspect-[21/9]"
          />
          {photoOf(post) && (
            <figcaption className="mt-2 text-xs text-slate-500">
              Foto: {photoOf(post)!.credit} / Unsplash
            </figcaption>
          )}
        </figure>

        <div className="mx-auto mt-10 grid max-w-5xl gap-10 lg:grid-cols-[1fr_220px]">
          <div className="min-w-0 max-w-[680px] lg:mx-auto">
            <div className="space-y-6">
              {blocks.map((block, i) => {
                if (!block) return null;
                if (block.type === "h2") {
                  return (
                    <h2
                      key={i}
                      id={headingId(block.text)}
                      className="scroll-mt-28 pt-4 [--fs:1.55rem] text-foreground"
                    >
                      {block.text}
                    </h2>
                  );
                }
                if (block.type === "ul") {
                  return (
                    <ul key={i} className="list-disc space-y-2 pl-6 marker:text-blue-600">
                      {block.items.map((item) => (
                        <li
                          key={item}
                          className="pl-1 text-[1.0625rem] leading-8 text-slate-800 dark:text-slate-200"
                        >
                          {item}
                        </li>
                      ))}
                    </ul>
                  );
                }
                if (block.type === "table") {
                  return (
                    <div key={i} className="overflow-x-auto rounded-xl border border-border">
                      <table className="w-full min-w-[560px] text-left text-[15px] leading-6">
                        <thead className="bg-slate-100 dark:bg-slate-800">
                          <tr>
                            {block.head.map((h) => (
                              <th key={h} scope="col" className="px-4 py-3 font-semibold text-foreground">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {block.rows.map((row) => (
                            <tr key={row[0]}>
                              {row.map((cell, c) => (
                                <td
                                  key={c}
                                  className={cn(
                                    "px-4 py-3 align-top text-slate-700 dark:text-slate-200",
                                    c === 0 && "font-semibold text-foreground",
                                  )}
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                }
                return (
                  <p
                    key={i}
                    className="text-[1.0625rem] leading-8 text-slate-800 dark:text-slate-200"
                  >
                    {block.text}
                    {block.link && (
                      <>
                        {" "}
                        <Link
                          href={block.link.href}
                          className="font-semibold text-blue-600 underline underline-offset-4 hover:text-blue-700"
                        >
                          {block.link.label}
                        </Link>
                      </>
                    )}
                  </p>
                );
              })}
            </div>

            {post.faqs && post.faqs.length > 0 && (
              <section className="mt-12 border-t border-border pt-8">
                <h2 className="[--fs:1.55rem] text-foreground">
                  Pertanyaan terkait
                </h2>
                <div className="mt-4 divide-y divide-border">
                  {post.faqs.map((f) => (
                    <details key={f.q} className="group py-4">
                      <summary className="flex cursor-pointer list-none items-start justify-between gap-4 font-semibold text-foreground">
                        {f.q}
                        <ChevronRight className="mt-1 h-4 w-4 shrink-0 transition-transform group-open:rotate-90" />
                      </summary>
                      <p className="mt-2 text-base leading-7 text-slate-700 dark:text-slate-300">
                        {f.a}
                      </p>
                    </details>
                  ))}
                </div>
              </section>
            )}

            <section className="mt-12 rounded-2xl bg-[#070b1a] p-6 text-white md:p-8">
              <h2 className="[--fs:1.5rem] text-white">
                Siap merapikan operasional bisnismu?
              </h2>
              <p className="mt-2 text-sm leading-7 text-white/60">
                Coba Bookinaja gratis, ubah mode kapan saja sesuai kebutuhan.
              </p>
              <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                <Link href="/signup">
                  <Button className="h-11 rounded-xl bg-white px-6 font-semibold text-slate-950 hover:bg-blue-50">
                    Mulai Gratis
                  </Button>
                </Link>
                {post.ctaHref && (
                  <Link href={post.ctaHref}>
                    <Button
                      variant="outline"
                      className="h-11 rounded-xl border-white/20 bg-white/10 px-6 font-semibold text-white hover:bg-white hover:text-slate-950"
                    >
                      {post.ctaLabel ?? "Pelajari lebih lanjut"}
                      <ArrowRight className="ml-2 h-4 w-4" />
                    </Button>
                  </Link>
                )}
              </div>
            </section>
          </div>

          {toc.length > 1 && (
            <aside className="hidden lg:block">
              <div className="sticky top-28">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Di artikel ini
                </p>
                <ul className="mt-3 space-y-2.5 border-l border-border">
                  {toc.map((t) => (
                    <li key={t}>
                      <a
                        href={`#${headingId(t)}`}
                        className="-ml-px block border-l border-transparent pl-4 text-sm leading-5 text-slate-600 hover:border-blue-600 hover:text-foreground dark:text-slate-300"
                      >
                        {t}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </aside>
          )}
        </div>

        {related.length > 0 && (
          <section className="mx-auto mt-16 max-w-5xl border-t border-border pt-8">
            <h2 className="[--fs:1.25rem] text-foreground">Baca juga</h2>
            <div className="mt-6 grid gap-8 sm:grid-cols-3">
              {related.map((r) => (
                <Link key={r.slug} href={`/blog/${r.slug}`} className="group">
                  <BlogCover post={r} size="sm" className="rounded-xl" />
                  <h3 className="mt-3 [--fs:1.05rem] text-foreground group-hover:text-blue-600">
                    {r.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {formatBlogDate(r.datePublished)} · {r.readingMinutes} menit baca
                  </p>
                </Link>
              ))}
            </div>
          </section>
        )}
      </article>
    </main>
  );
}

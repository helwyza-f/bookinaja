import type { Metadata } from "next";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { BlogPost } from "./posts";
import { formatBlogDate } from "./format";
import {
  BlogCover,
  CATEGORIES,
  categoryOf,
  sortedPosts,
  type BlogCategory,
} from "./meta";

export const metadata: Metadata = {
  title: { absolute: "Blog Bookinaja | Tips Booking & Kasir untuk Bisnis" },
  description:
    "Tips praktis mengelola booking dan kasir untuk bisnis: studio, cafe, lapangan, gaming, dan lainnya. Panduan dari tim Bookinaja.",
  alternates: { canonical: "/blog" },
  openGraph: {
    type: "website",
    locale: "id_ID",
    url: "https://bookinaja.com/blog",
    siteName: "Bookinaja",
    title: "Blog Bookinaja | Tips Booking & Kasir untuk Bisnis",
    description:
      "Tips praktis mengelola booking dan kasir untuk bisnis: studio, cafe, lapangan, gaming, dan lainnya.",
  },
};

function Meta({ post }: { post: BlogPost }) {
  return (
    <p className="text-xs text-slate-500 dark:text-slate-400">
      {formatBlogDate(post.datePublished)} · {post.readingMinutes} menit baca
    </p>
  );
}

function Kicker({ post }: { post: BlogPost }) {
  const cat = CATEGORIES[categoryOf(post)];
  return (
    <span
      className={cn(
        "text-xs font-bold uppercase tracking-wider",
        cat.accent,
      )}
    >
      {cat.label}
    </span>
  );
}

export default async function BlogIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ k?: string }>;
}) {
  const { k } = await searchParams;
  const active = k && k in CATEGORIES ? (k as BlogCategory) : null;
  const all = sortedPosts();
  const posts = active ? all.filter((p) => categoryOf(p) === active) : all;
  const [lead, ...rest] = posts;

  return (
    <main className="blog-scope min-h-screen bg-background pb-20 pt-32 md:pt-28">
      <div className="mx-auto max-w-6xl px-5 md:px-6">
        <header className="border-b border-border pb-6">
          <h1 className="[--fs:2.25rem] md:[--fs:2.75rem] text-foreground">
            Blog Bookinaja
          </h1>
          <p className="mt-2 max-w-2xl text-base text-slate-600 dark:text-slate-300">
            Tips & panduan praktis mengelola booking, kasir, dan operasional
            bisnis.
          </p>
          <nav className="mt-6 flex gap-2 overflow-x-auto pb-1">
            {[
              [null, "Semua"] as const,
              ...(
                Object.entries(CATEGORIES) as [
                  BlogCategory,
                  (typeof CATEGORIES)[BlogCategory],
                ][]
              ).map(([key, c]) => [key, c.label] as const),
            ].map(([key, label]) => (
              <Link
                key={label}
                href={key ? `/blog?k=${key}` : "/blog"}
                scroll={false}
                className={cn(
                  "shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition-colors",
                  active === key
                    ? "border-foreground bg-foreground text-background"
                    : "border-border text-slate-600 hover:border-foreground/40 dark:text-slate-300",
                )}
              >
                {label}
              </Link>
            ))}
          </nav>
        </header>

        {lead && (
          <Link
            href={`/blog/${lead.slug}`}
            className="group mt-8 grid gap-6 md:grid-cols-[1.35fr_1fr] md:items-center md:gap-10"
          >
            <BlogCover
              post={lead}
              size="lg"
              className="rounded-2xl transition-transform duration-300 group-hover:scale-[1.01]"
            />
            <div>
              <Kicker post={lead} />
              <h2 className="mt-3 [--fs:1.75rem] md:[--fs:2.25rem] text-foreground group-hover:text-blue-600">
                {lead.title}
              </h2>
              <p className="mt-3 text-base leading-7 text-slate-600 dark:text-slate-300">
                {lead.excerpt}
              </p>
              <div className="mt-4">
                <Meta post={lead} />
              </div>
            </div>
          </Link>
        )}

        {rest.length > 0 && (
          <section className="mt-14">
            <h2 className="border-b border-border pb-3 [--fs:1.125rem] text-foreground">
              {active ? CATEGORIES[active].label : "Artikel terbaru"}
            </h2>
            <div className="mt-6 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {rest.map((post) => (
                <Link
                  key={post.slug}
                  href={`/blog/${post.slug}`}
                  className="group flex flex-col"
                >
                  <BlogCover
                    post={post}
                    size="sm"
                    className="rounded-xl transition-opacity group-hover:opacity-90"
                  />
                  <div className="mt-4">
                    <Kicker post={post} />
                  </div>
                  <h3 className="mt-2 [--fs:1.2rem] text-foreground group-hover:text-blue-600">
                    {post.title}
                  </h3>
                  <p className="mt-2 line-clamp-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
                    {post.excerpt}
                  </p>
                  <div className="mt-3">
                    <Meta post={post} />
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { blogPosts } from "./posts";
import { formatBlogDate } from "./format";

export const metadata: Metadata = {
  title: "Blog Bookinaja | Tips Booking & Kasir untuk Bisnis",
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

export default function BlogIndexPage() {
  const posts = [...blogPosts].sort((a, b) =>
    b.datePublished.localeCompare(a.datePublished),
  );

  return (
    <main className="relative min-h-screen overflow-hidden bg-background pb-16 pt-32 md:pt-24">
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute left-1/2 top-0 h-[760px] w-full -translate-x-1/2 bg-[radial-gradient(circle_at_50%_0%,rgba(59,130,246,0.2)_0%,transparent_66%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:48px_48px]" />
      </div>

      <div className="container relative z-10 mx-auto max-w-5xl px-6">
        <Badge
          variant="outline"
          className="rounded-full border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-blue-500"
        >
          <BookOpen className="mr-2 h-3.5 w-3.5" />
          Blog
        </Badge>
        <h1 className="mt-5 max-w-3xl text-4xl font-semibold leading-[1.06] tracking-[-0.045em] text-foreground md:text-5xl">
          Tips booking & kasir untuk bisnismu
        </h1>
        <p className="mt-4 max-w-2xl text-base font-medium leading-7 text-muted-foreground">
          Panduan praktis mengelola reservasi dan penjualan untuk berbagai jenis
          bisnis — dari studio dan lapangan sampai cafe dan gaming hub.
        </p>

        <div className="mt-10 grid gap-5">
          {posts.map((post) => (
            <Link
              key={post.slug}
              href={`/blog/${post.slug}`}
              className="group rounded-[1.5rem] border border-border bg-card/70 p-6 shadow-sm backdrop-blur-xl transition-colors hover:border-blue-500/50 md:p-8"
            >
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                {formatBlogDate(post.datePublished)} · {post.readingMinutes} menit baca
              </p>
              <h2 className="mt-3 text-2xl font-bold tracking-[-0.035em] text-foreground group-hover:text-blue-500">
                {post.title}
              </h2>
              <p className="mt-3 text-sm font-medium leading-7 text-muted-foreground">
                {post.excerpt}
              </p>
              <span className="mt-4 inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-blue-500">
                Baca selengkapnya
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </span>
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}

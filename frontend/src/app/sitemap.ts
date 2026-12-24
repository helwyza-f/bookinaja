import type { MetadataRoute } from "next";
import { demoSectors } from "./(marketing)/demos/demo-data";
import { useCaseSlugs } from "./(marketing)/_use-case/data";
import { blogPosts } from "./(marketing)/blog/posts";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";

// Halaman tenant publik kanonik (`/t/<slug>`) diambil dari direktori publik
// backend agar terindeks. Gagal fetch → sitemap tetap terbit (marketing saja).
async function tenantEntries(
  lastModified: Date,
): Promise<MetadataRoute.Sitemap> {
  try {
    const res = await fetch(`${API_BASE}/public/tenants`, {
      next: { revalidate: 3600 },
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { items?: { slug?: string }[] };
    const items = Array.isArray(data?.items) ? data.items : [];
    return items
      .map((t) => (t?.slug ? String(t.slug).trim() : ""))
      .filter((s) => /^[a-z0-9-]+$/.test(s))
      .map((slug) => ({
        url: `https://bookinaja.com/t/${slug}`,
        lastModified,
        changeFrequency: "daily" as const,
        priority: 0.8,
      }));
  } catch {
    return [];
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const lastModified = new Date();
  const tenants = await tenantEntries(lastModified);

  return [
    ...tenants,
    {
      url: "https://bookinaja.com/",
      lastModified,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: "https://bookinaja.com/pricing",
      lastModified,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: "https://bookinaja.com/kalkulator-hpp",
      lastModified,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: "https://bookinaja.com/demos",
      lastModified,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    ...demoSectors.map((sector) => ({
      url: `https://bookinaja.com/demos/${sector.slug}`,
      lastModified,
      changeFrequency: "monthly" as const,
      priority: 0.65,
    })),
    {
      url: "https://bookinaja.com/tentang-kami",
      lastModified,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: "https://bookinaja.com/faq",
      lastModified,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: "https://bookinaja.com/documentation",
      lastModified,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: "https://bookinaja.com/jelajah",
      lastModified,
      changeFrequency: "daily",
      priority: 0.9,
    },
    ...useCaseSlugs.map((slug) => ({
      url: `https://bookinaja.com/${slug}`,
      lastModified,
      changeFrequency: "weekly" as const,
      priority: 0.85,
    })),
    {
      url: "https://bookinaja.com/blog",
      lastModified,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    },
    ...blogPosts.map((post) => ({
      url: `https://bookinaja.com/blog/${post.slug}`,
      lastModified: new Date(post.dateModified ?? post.datePublished),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
  ];
}

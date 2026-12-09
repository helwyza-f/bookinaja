import type { Metadata } from "next";
import { redirect } from "next/navigation";
import DiscoveryPageClient from "../discovery/discovery-page-client";
import type { DiscoveryFeedResponse } from "@/lib/discovery";
import { DISCOVERY_PUBLIC_ENABLED } from "@/lib/feature-flags";

// Marketplace: `bookinaja.com/jelajah` = feed jelajah (SSR). Root `/` kini
// landing untuk pemilik bisnis (dulu di /bisnis).
export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: { absolute: "Jelajah tempat, booking & pesan online | Bookinaja" },
  description:
    "Temukan cafe, tempat, dan jasa di sekitarmu. Lihat, booking, dan pesan online lewat Bookinaja, tanpa perlu login dulu.",
  alternates: { canonical: "/jelajah" },
  openGraph: {
    title: "Jelajah tempat, booking & pesan online | Bookinaja",
    description:
      "Temukan cafe, tempat, dan jasa di sekitarmu. Lihat, booking, dan pesan online lewat Bookinaja.",
    url: "https://bookinaja.com/jelajah",
    siteName: "Bookinaja",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Jelajah tempat, booking & pesan online | Bookinaja",
    description: "Temukan cafe, tempat, dan jasa di sekitarmu. Lihat, booking, dan pesan online lewat Bookinaja.",
  },
};

async function getInitialDiscoveryFeed(): Promise<DiscoveryFeedResponse | null> {
  const apiURL =
    process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";
  try {
    // Cache 60 dtk: feed jelajah tak perlu real-time; hemat render + panggilan API.
    const res = await fetch(`${apiURL}/public/discover/feed`, { next: { revalidate: 60 } });
    if (!res.ok) return null;
    return (await res.json()) as DiscoveryFeedResponse;
  } catch {
    return null;
  }
}

// Halaman jelajah = koleksi tempat (marketplace). Data organisasi & aplikasi
// untuk bisnis ada di landing root `/` - tak diduplikasi di sini.
const structuredData = [
  {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Jelajah tempat di Bookinaja",
    url: "https://bookinaja.com/jelajah",
    inLanguage: "id-ID",
    description:
      "Jelajah cafe, tempat, dan jasa di sekitarmu, booking & pesan online lewat Bookinaja.",
    isPartOf: { "@type": "WebSite", name: "Bookinaja", url: "https://bookinaja.com/" },
    breadcrumb: {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Bookinaja", item: "https://bookinaja.com/" },
        { "@type": "ListItem", position: 2, name: "Jelajah", item: "https://bookinaja.com/jelajah" },
      ],
    },
  },
];

export default async function JelajahPage() {
  // Surface discovery dimatikan → ke landing bisnis (jangan 404).
  if (!DISCOVERY_PUBLIC_ENABLED) redirect("/");
  const initialFeed = await getInitialDiscoveryFeed();
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <DiscoveryPageClient initialFeed={initialFeed} />
    </>
  );
}

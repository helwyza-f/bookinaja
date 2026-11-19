import type { Metadata } from "next";
import { redirect } from "next/navigation";
import DiscoveryPageClient from "./discovery/discovery-page-client";
import type { DiscoveryFeedResponse } from "@/lib/discovery";
import { DISCOVERY_PUBLIC_ENABLED } from "@/lib/feature-flags";

// Root customer-first: `bookinaja.com/` = feed jelajah (SSR), bukan lagi landing
// marketing (kini di /bisnis). Marketplace → konten discovery yang paling
// bernilai SEO ada di root. Lihat roadmap IA/SEO.
export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Bookinaja — Jelajah tempat, booking & pesan online",
  description:
    "Temukan cafe, tempat, dan jasa di sekitarmu. Lihat, booking, dan pesan online lewat Bookinaja — tanpa perlu login dulu.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "Bookinaja — Jelajah tempat, booking & pesan online",
    description:
      "Temukan cafe, tempat, dan jasa di sekitarmu. Lihat, booking, dan pesan online lewat Bookinaja.",
    url: "https://bookinaja.com/",
    siteName: "Bookinaja",
    type: "website",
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

const structuredData = [
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Bookinaja",
    url: "https://bookinaja.com/",
    inLanguage: "id-ID",
    description:
      "Jelajah cafe, tempat, dan jasa di sekitarmu — booking & pesan online lewat Bookinaja.",
    potentialAction: {
      "@type": "SearchAction",
      target: "https://bookinaja.com/?q={search_term_string}",
      "query-input": "required name=search_term_string",
    },
  },
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Bookinaja",
    legalName: "HELWIZA TEKNOLOGI NUSANTARA",
    url: "https://bookinaja.com/",
    logo: "https://bookinaja.com/logo/logo_bookinaja_frameless.webp",
    email: "support@bookinaja.com",
    address: {
      "@type": "PostalAddress",
      streetAddress: "Mangsang Permai Block J No 95",
      addressLocality: "Batam",
      addressRegion: "Kepulauan Riau",
      postalCode: "29437",
      addressCountry: "ID",
    },
    sameAs: ["https://instagram.com/bookinajacom"],
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Bookinaja",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, Android, iOS",
    url: "https://bookinaja.com/",
    inLanguage: "id-ID",
    description:
      "Aplikasi booking + kasir (POS) untuk semua bisnis. Jalankan reservasi saja, kasir saja, atau keduanya sekaligus — cocok untuk cafe, restoran, studio, gaming, sport, dan sewa ruang.",
    featureList: [
      "Reservasi & booking online",
      "Kasir / POS dan manajemen menu",
      "Mode fleksibel: booking saja, kasir saja, atau booking + kasir",
      "Manajemen unit, jadwal, dan sesi",
      "Pembayaran online & DP",
      "Laporan penjualan dan operasional",
    ],
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "IDR",
      lowPrice: "0",
      url: "https://bookinaja.com/pricing",
    },
    publisher: { "@type": "Organization", name: "Bookinaja" },
  },
];

export default async function HomePage() {
  // Fallback aman: bila surface discovery dimatikan, root jatuh ke landing bisnis
  // (jangan sampai homepage 404).
  if (!DISCOVERY_PUBLIC_ENABLED) redirect("/bisnis");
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

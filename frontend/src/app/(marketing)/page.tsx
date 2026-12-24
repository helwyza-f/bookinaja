import type { Metadata } from "next";
import { BOOKINAJA_SOCIALS } from "@/lib/brand";
import { fetchPlanPricing } from "@/lib/pricing";
import LandingPage from "./page.client";

// Landing produk untuk PEMILIK BISNIS di root `/` (sempat di /bisnis; kini
// /bisnis dialihkan ke sini). Marketplace ada di /jelajah.
export const metadata: Metadata = {
  // absolute: lewati template "%s | Bookinaja" supaya nama merek tak dobel
  // dan tetap di depan (sinyal kuat untuk pencarian "bookinaja").
  title: { absolute: "Bookinaja: Aplikasi Booking & Kasir (POS) untuk Semua Bisnis" },
  description:
    "Satu sistem untuk booking, kasir/POS, atau keduanya, untuk cafe, resto, toko, studio, lapangan, salon, dan rental. Pembayaran QRIS, stok, loyalti, dan laporan tersambung. Coba gratis 30 hari.",
  keywords: [
    "bookinaja",
    "aplikasi booking online",
    "aplikasi kasir",
    "aplikasi POS",
    "aplikasi kasir cafe",
    "sistem reservasi",
    "software booking rental",
    "aplikasi booking studio",
    "aplikasi booking lapangan",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    title: "Bookinaja: Aplikasi Booking & Kasir (POS) untuk Semua Bisnis",
    description:
      "Satu sistem untuk booking, kasir/POS, atau keduanya, untuk cafe, resto, toko, studio, lapangan, salon, dan rental. Pembayaran QRIS, stok, loyalti, dan laporan tersambung. Coba gratis 30 hari.",
    url: "https://bookinaja.com/",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Bookinaja: Aplikasi Booking & Kasir (POS) untuk Semua Bisnis",
    description:
      "Satu sistem untuk booking, kasir/POS, atau keduanya, untuk cafe, resto, toko, studio, lapangan, salon, dan rental. Pembayaran QRIS, stok, loyalti, dan laporan tersambung. Coba gratis 30 hari.",
  },
};

export default async function BisnisLandingPage() {
  const pricingOverrides = await fetchPlanPricing();
  const structuredData = [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Bookinaja",
      url: "https://bookinaja.com/",
      inLanguage: "id-ID",
      // Kotak cari sitelinks → pencarian tempat di marketplace.
      potentialAction: {
        "@type": "SearchAction",
        target: "https://bookinaja.com/jelajah?q={search_term_string}",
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
      // Profil resmi lain → bantu Google mengenali bookinaja.com sbg situs resmi merek.
      sameAs: [
        ...BOOKINAJA_SOCIALS.map((social) => social.href),
        "https://play.google.com/store/apps/details?id=id.bookinaja.app",
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Bookinaja",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web, Android",
      url: "https://bookinaja.com/",
      inLanguage: "id-ID",
      description:
        "Aplikasi booking dan kasir (POS) untuk bisnis Indonesia, reservasi, pembayaran QRIS, stok, loyalti, dan laporan dalam satu sistem.",
      audience: {
        "@type": "Audience",
        audienceType: "Pemilik cafe, resto, toko, studio, venue, dan bisnis berbasis jadwal",
      },
      areaServed: { "@type": "Country", name: "Indonesia" },
      featureList: [
        "Reservasi & booking online",
        "Kasir / POS dan manajemen menu",
        "Pembayaran QRIS & DP",
        "Stok & resep bahan",
        "Program loyalti",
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

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <LandingPage pricingOverrides={pricingOverrides} />
    </>
  );
}

import type { Metadata } from "next";
import { fetchPlanPricing } from "@/lib/pricing";
import LandingPage from "../page.client";

// Landing produk untuk PEMILIK BISNIS. Dulu di root `/`; dipindah ke `/bisnis`
// karena root kini jadi feed jelajah (customer-first). Lihat roadmap IA/SEO.
export const metadata: Metadata = {
  title: "Bookinaja untuk Bisnis | Sistem Operasional Bisnis Rental",
  description:
    "Berhenti jalankan bisnis secara manual. Bookinaja membantu booking lebih rapi, operasional lebih terkontrol, dan owner lebih tenang menjalankan bisnisnya.",
  keywords: [
    "bookinaja",
    "sistem operasional bisnis rental",
    "software booking rental",
    "aplikasi booking bisnis rental",
    "booking bisnis persewaan",
  ],
  alternates: { canonical: "/bisnis" },
  openGraph: {
    title: "Bookinaja untuk Bisnis | Sistem Operasional Bisnis Rental",
    description:
      "Berhenti jalankan bisnis secara manual. Bookinaja membantu booking lebih rapi, operasional lebih terkontrol, dan owner lebih tenang menjalankan bisnisnya.",
    url: "https://bookinaja.com/bisnis",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Bookinaja untuk Bisnis | Sistem Operasional Bisnis Rental",
    description:
      "Berhenti jalankan bisnis secara manual. Bookinaja membantu booking lebih rapi, operasional lebih terkontrol, dan owner lebih tenang menjalankan bisnisnya.",
  },
};

export default async function BisnisLandingPage() {
  const pricingOverrides = await fetchPlanPricing();
  const structuredData = [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Bookinaja",
      url: "https://bookinaja.com/bisnis",
      logo: "https://bookinaja.com/logo/logo_bookinaja_frameless.webp",
      email: "support@bookinaja.com",
      address: {
        "@type": "PostalAddress",
        addressLocality: "Batam",
        addressRegion: "Kepulauan Riau",
        addressCountry: "ID",
      },
      sameAs: ["https://instagram.com/bookinajacom"],
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Bookinaja",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: "https://bookinaja.com/bisnis",
      inLanguage: "id-ID",
      description:
        "Sistem operasional untuk bisnis rental yang membantu booking lebih rapi, operasional lebih terkontrol, dan owner lebih tenang menjalankan bisnisnya.",
      audience: {
        "@type": "Audience",
        audienceType: "Pemilik bisnis rental dan bisnis persewaan",
      },
      areaServed: { "@type": "Country", name: "Indonesia" },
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

import type { Metadata } from "next";
import { fetchPlanPricing } from "@/lib/pricing";
import LandingPage from "../page.client";

// Landing produk untuk PEMILIK BISNIS. Dulu di root `/`; dipindah ke `/bisnis`
// karena root kini jadi feed jelajah (customer-first). Lihat roadmap IA/SEO.
export const metadata: Metadata = {
  title: "Bookinaja untuk Bisnis | Aplikasi Booking & Kasir (POS) dalam Satu Sistem",
  description:
    "Satu sistem untuk booking, kasir/POS, atau keduanya — untuk cafe, resto, toko, studio, lapangan, salon, dan rental. Pembayaran QRIS, stok, loyalti, dan laporan tersambung. Coba gratis 60 hari.",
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
  alternates: { canonical: "/bisnis" },
  openGraph: {
    title: "Bookinaja untuk Bisnis | Aplikasi Booking & Kasir (POS) dalam Satu Sistem",
    description:
      "Satu sistem untuk booking, kasir/POS, atau keduanya — untuk cafe, resto, toko, studio, lapangan, salon, dan rental. Pembayaran QRIS, stok, loyalti, dan laporan tersambung. Coba gratis 60 hari.",
    url: "https://bookinaja.com/bisnis",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Bookinaja untuk Bisnis | Aplikasi Booking & Kasir (POS) dalam Satu Sistem",
    description:
      "Satu sistem untuk booking, kasir/POS, atau keduanya — untuk cafe, resto, toko, studio, lapangan, salon, dan rental. Pembayaran QRIS, stok, loyalti, dan laporan tersambung. Coba gratis 60 hari.",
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
      operatingSystem: "Web, Android",
      url: "https://bookinaja.com/bisnis",
      inLanguage: "id-ID",
      description:
        "Aplikasi booking dan kasir (POS) untuk bisnis Indonesia — reservasi, pembayaran QRIS, stok, loyalti, dan laporan dalam satu sistem.",
      audience: {
        "@type": "Audience",
        audienceType: "Pemilik cafe, resto, toko, studio, venue, dan bisnis berbasis jadwal",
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

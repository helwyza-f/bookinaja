import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { ConfirmHost } from "@/components/ui/confirm-dialog";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/components/theme-provider";
import { MetaPixel } from "@/components/analytics/meta-pixel";
import { GoogleAnalytics } from "@/components/analytics/google-analytics";
import { META_PIXEL_ID } from "@/lib/tracking";
import "./globals.css";

// Viewport Config
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#07070d" },
  ],
  width: "device-width",
  initialScale: 1,
  // maximumScale sengaja tidak dibatasi: mengunci zoom (maximumScale:1 /
  // user-scalable=no) menghalangi pengguna low-vision - a11y Lighthouse.
};

// Metadata & Ikon Terintegrasi (Next.js File-based Metadata)
export const metadata: Metadata = {
  title: {
    default: "Bookinaja | Aplikasi Booking & Kasir (POS) Semua Bisnis",
    template: "%s | Bookinaja",
  },
  description:
    "Bookinaja: satu aplikasi booking + kasir (POS) untuk semua bisnis, reservasi saja, kasir saja, atau keduanya. Cocok untuk cafe, resto, studio, gaming, lapangan, dan sewa ruang. Buatan Batam, Indonesia.",
  metadataBase: new URL("https://bookinaja.com"),
  applicationName: "Bookinaja",
  keywords: [
    "bookinaja",
    // Kasir / POS
    "aplikasi kasir",
    "aplikasi kasir cafe",
    "aplikasi kasir restoran",
    "software POS Indonesia",
    "aplikasi kasir warung",
    // Booking / reservasi
    "aplikasi booking",
    "aplikasi reservasi online",
    "software booking studio",
    "aplikasi booking lapangan",
    "sistem reservasi gaming",
    // Hybrid + lokal
    "aplikasi booking dan kasir",
    "sistem operasional bisnis",
    "aplikasi kasir Batam",
    "software booking Indonesia",
  ],
  authors: [{ name: "Bookinaja" }],
  creator: "Bookinaja",
  publisher: "Bookinaja",
  category: "business",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "id_ID",
    url: "https://bookinaja.com",
    siteName: "Bookinaja",
    title: "Bookinaja | Aplikasi Booking & Kasir (POS) Semua Bisnis",
    description:
      "Satu aplikasi booking + kasir (POS) untuk semua bisnis, reservasi saja, kasir saja, atau keduanya. Cocok untuk cafe, resto, studio, gaming, dan sewa ruang.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Bookinaja | Aplikasi Booking & Kasir (POS) Semua Bisnis",
    description:
      "Satu aplikasi booking + kasir (POS) untuk semua bisnis, reservasi saja, kasir saja, atau keduanya. Cocok untuk cafe, resto, studio, gaming, dan sewa ruang.",
  },
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
    other: [
      {
        rel: "android-chrome-192x192",
        url: "/android-chrome-192x192.png",
      },
      {
        rel: "android-chrome-512x512",
        url: "/android-chrome-512x512.png",
      },
    ],
  },
  manifest: "/site.webmanifest",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body
        suppressHydrationWarning
        className="font-sans antialiased bg-background text-foreground transition-colors duration-300"
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem={false}
          disableTransitionOnChange
        >
          {children}
          <Toaster position="top-center" richColors />
          <ConfirmHost />
        </ThemeProvider>
        <Suspense fallback={null}>
          <MetaPixel />
        </Suspense>
        <GoogleAnalytics />
        {META_PIXEL_ID && (
          <noscript>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              height="1"
              width="1"
              style={{ display: "none" }}
              alt=""
              src={`https://www.facebook.com/tr?id=${META_PIXEL_ID}&ev=PageView&noscript=1`}
            />
          </noscript>
        )}
      </body>
    </html>
  );
}

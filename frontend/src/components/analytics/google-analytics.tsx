import Script from "next/script";
import { GA_MEASUREMENT_ID } from "@/lib/tracking";

// GA4 (tersambung ke Google Ads). Page view per navigasi SPA ditangani
// enhanced measurement GA4 (history change), jadi tak perlu dikirim manual.
export function GoogleAnalytics() {
  if (!GA_MEASUREMENT_ID) return null;
  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
        strategy="afterInteractive"
      />
      <Script id="ga4-init" strategy="afterInteractive">
        {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}
gtag('js',new Date());gtag('config','${GA_MEASUREMENT_ID}');`}
      </Script>
    </>
  );
}

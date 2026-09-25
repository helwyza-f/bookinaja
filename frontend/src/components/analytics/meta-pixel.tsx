"use client";

import Script from "next/script";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { META_PIXEL_ID, captureAttribution, trackPageView } from "@/lib/tracking";

// MetaPixel memasang base Pixel (PageView pertama) + melacak PageView tiap
// perpindahan route (App Router = SPA, tak reload) dan menangkap UTM ke storage.
// Dibungkus <Suspense> oleh pemanggil karena memakai useSearchParams.
export function MetaPixel() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const firstRun = useRef(true);

  useEffect(() => {
    // Tangkap UTM di setiap load/navigasi (first-touch di dalam lib).
    captureAttribution(new URLSearchParams(searchParams.toString()));

    // PageView pertama sudah dikirim oleh base script; hindari dobel di mount.
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    trackPageView();
  }, [pathname, searchParams]);

  if (!META_PIXEL_ID) return null;

  return (
    <Script id="meta-pixel-base" strategy="afterInteractive">
      {`
        !function(f,b,e,v,n,t,s)
        {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
        n.callMethod.apply(n,arguments):n.queue.push(arguments)};
        if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
        n.queue=[];t=b.createElement(e);t.async=!0;
        t.src=v;s=b.getElementsByTagName(e)[0];
        s.parentNode.insertBefore(t,s)}(window, document,'script',
        'https://connect.facebook.net/en_US/fbevents.js');
        fbq('init', '${META_PIXEL_ID}');
        fbq('track', 'PageView');
      `}
    </Script>
  );
}

"use client";

import { useEffect } from "react";
import { useParams, usePathname } from "next/navigation";
import { trackSiteEvent } from "@/lib/site-analytics";

// Dipasang di layout website publik tenant. Halaman form booking
// (/bookings/<resource>) dicatat sebagai booking_view, sisanya page_view.
// Interaksi pertama di form booking = booking_start.
export function SiteBeacon({ slug }: { slug?: string }) {
  const params = useParams();
  const pathname = usePathname() || "";
  const tenantSlug = slug || (params?.tenant as string | undefined);

  useEffect(() => {
    if (!tenantSlug) return;
    if (new URLSearchParams(window.location.search).get("preview") === "1") return;
    const isBookingForm = /\/bookings\/[^/]+$/.test(pathname);
    trackSiteEvent(tenantSlug, isBookingForm ? "booking_view" : "page_view", pathname);
    if (!isBookingForm) return;
    const onFirstInput = () => trackSiteEvent(tenantSlug, "booking_start", pathname);
    document.addEventListener("click", onFirstInput, { once: true, capture: true });
    document.addEventListener("input", onFirstInput, { once: true, capture: true });
    return () => {
      document.removeEventListener("click", onFirstInput, { capture: true });
      document.removeEventListener("input", onFirstInput, { capture: true });
    };
  }, [tenantSlug, pathname]);

  return null;
}

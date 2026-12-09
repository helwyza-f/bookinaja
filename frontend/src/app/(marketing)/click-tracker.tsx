"use client";

import { useEffect } from "react";
import { trackCtaTrialClick, trackWhatsAppClick } from "@/lib/tracking";

function locationOf(el: Element): string {
  const tagged = el.closest("[data-cta]");
  if (tagged) return tagged.getAttribute("data-cta") || "unknown";
  if (el.closest("header")) return "navbar";
  if (el.closest("footer")) return "footer";
  return "body";
}

/** Satu listener untuk semua klik CTA daftar & WhatsApp di halaman marketing. */
export function MarketingClickTracker() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a) return;
      const href = a.getAttribute("href") || "";
      if (href.startsWith("/signup")) trackCtaTrialClick(locationOf(a));
      else if (/wa\.me|whatsapp\.com/i.test(href)) trackWhatsAppClick(locationOf(a));
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);
  return null;
}

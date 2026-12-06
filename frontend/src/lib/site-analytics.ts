// Beacon analitik website publik tenant → POST /public/site-events.
// Funnel: page_view → booking_view → booking_start → booking_submit.
// Sesi = id acak per tab (sessionStorage), tanpa data pribadi.

export type SiteEvent = "page_view" | "booking_view" | "booking_start" | "booking_submit";

const SESSION_KEY = "bkj_site_sid";

function sessionId(): string {
  try {
    let sid = sessionStorage.getItem(SESSION_KEY);
    if (!sid) {
      sid = Math.random().toString(36).slice(2) + Date.now().toString(36);
      sessionStorage.setItem(SESSION_KEY, sid);
    }
    return sid;
  } catch {
    return "";
  }
}

// Satu event per tahap per sesi per path, supaya refresh tak menggelembungkan angka.
function alreadySent(key: string): boolean {
  try {
    const k = `bkj_site_ev:${key}`;
    if (sessionStorage.getItem(k)) return true;
    sessionStorage.setItem(k, "1");
  } catch {
    // abaikan
  }
  return false;
}

export function trackSiteEvent(slug: string | null | undefined, event: SiteEvent, path?: string) {
  if (typeof window === "undefined" || !slug) return;
  const p = path ?? window.location.pathname;
  if (alreadySent(`${slug}:${event}:${event === "booking_submit" ? Date.now() : p}`)) return;
  const utm = new URLSearchParams(window.location.search).get("utm_source") || "";
  const referrer = document.referrer && !document.referrer.includes(window.location.host) ? document.referrer : "";
  const body = JSON.stringify({ slug, event, session_id: sessionId(), path: p, referrer, utm_source: utm });
  const url = `${process.env.NEXT_PUBLIC_API_URL}/public/site-events`;
  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon(url, new Blob([body], { type: "text/plain" }));
      return;
    }
  } catch {
    // jatuh ke fetch
  }
  void fetch(url, { method: "POST", body, headers: { "Content-Type": "text/plain" }, keepalive: true }).catch(() => {});
}

// Tracking Bookinaja: UTM attribution (first-party) + helper Meta Pixel.
//
// - UTM disimpan first-touch (30 hari) di localStorage supaya asal traffic tetap
//   terbawa walau user pindah /bisnis → /signup → dst (query hilang dari URL).
// - Attribution ikut dikirim saat signup → disimpan di DB (accounts) untuk tahu
//   "iklan mana menghasilkan tenant".
// - Meta Pixel dipanggil via window.fbq; event dilengkapi eventID untuk dedup
//   dengan Conversions API (server) di kemudian hari.

// Dataset/pixel yang tersambung ke campaign (Events Manager → "Bookinaja
// Website"). Harus sama dengan yang ditautkan ke iklan agar konversi terbaca.
export const META_PIXEL_ID =
  process.env.NEXT_PUBLIC_META_PIXEL_ID || "1766297301250617";

const UTM_STORAGE_KEY = "bookinaja_attribution";
const UTM_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 hari

export type Attribution = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  referrer?: string;
  landing_path?: string;
  saved_at?: number; // epoch ms
};

const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
] as const;

// captureAttribution membaca utm_* dari URL saat ini & menyimpannya first-touch
// (tidak menimpa yang sudah ada & masih dalam TTL). Aman dipanggil tiap navigasi.
export function captureAttribution(search: URLSearchParams): void {
  if (typeof window === "undefined") return;

  const incoming: Attribution = {};
  let hasUtm = false;
  for (const k of UTM_KEYS) {
    const v = search.get(k);
    if (v && v.trim()) {
      incoming[k] = v.trim().slice(0, 200);
      hasUtm = true;
    }
  }
  const existing = readAttribution();
  if (existing && !isStale(existing)) return; // first-touch menang

  if (!hasUtm) {
    // Kunjungan organik/langsung: tetap catat first-touch, sumber ditebak dari
    // referrer (google/instagram/…) supaya pendaftar tanpa UTM tak "kosong".
    const ref = document.referrer || "";
    let host = "";
    try {
      host = ref ? new URL(ref).hostname.replace(/^www\./, "") : "";
    } catch {
      host = "";
    }
    if (host.endsWith("bookinaja.com")) {
      // navigasi internal / dari halaman tenant tanpa UTM
      if (!host.startsWith("bookinaja.com")) {
        incoming.utm_source = "tenant_page";
        incoming.utm_medium = "referral";
        incoming.utm_campaign = host.split(".")[0];
      } else {
        return;
      }
    } else {
      const [source, medium] = classifyReferrer(host);
      incoming.utm_source = source;
      incoming.utm_medium = medium;
    }
  }

  incoming.referrer = document.referrer || "";
  incoming.landing_path = window.location.pathname || "";
  incoming.saved_at = Date.now();
  try {
    localStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(incoming));
  } catch {
    /* private mode / storage penuh → abaikan */
  }
}

// classifyReferrer memetakan host referrer → [source, medium].
function classifyReferrer(host: string): [string, string] {
  if (!host) return ["direct", "none"];
  const rules: [RegExp, string, string][] = [
    [/(^|\.)chatgpt\.com$|(^|\.)openai\.com$|perplexity\.ai$|claude\.ai$|gemini\.google/, "ai_assistant", "referral"],
    [/(^|\.)google\./, "google", "organic"],
    [/(^|\.)bing\.com$/, "bing", "organic"],
    [/(^|\.)yahoo\./, "yahoo", "organic"],
    [/duckduckgo\.com$/, "duckduckgo", "organic"],
    [/(^|\.)instagram\.com$/, "instagram", "social"],
    [/(^|\.)(facebook\.com|fb\.com|m\.facebook\.com)$/, "facebook", "social"],
    [/(^|\.)tiktok\.com$/, "tiktok", "social"],
    [/(^|\.)(t\.co|twitter\.com|x\.com)$/, "x", "social"],
    [/(^|\.)linkedin\.com$/, "linkedin", "social"],
    [/(^|\.)youtube\.com$/, "youtube", "social"],
    [/(^|\.)(wa\.me|whatsapp\.com)$/, "whatsapp", "social"],
  ];
  for (const [re, src, med] of rules) if (re.test(host)) return [src, med];
  return [host.slice(0, 200), "referral"];
}

// readAttribution mengembalikan attribution tersimpan (null bila tak ada/kedaluwarsa).
export function readAttribution(): Attribution | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(UTM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Attribution;
    if (isStale(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isStale(a: Attribution): boolean {
  if (!a.saved_at) return false;
  return Date.now() - a.saved_at > UTM_TTL_MS;
}

// --- Google Analytics 4 (tersambung ke Google Ads) ---
export const GA_MEASUREMENT_ID =
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || "G-J3K1D2KM0W";

function gtag(...args: unknown[]): void {
  if (typeof window === "undefined") return;
  const w = window as unknown as { gtag?: (...a: unknown[]) => void };
  if (typeof w.gtag === "function") w.gtag(...args);
}

// --- Meta Pixel helpers ---

type Fbq = (...args: unknown[]) => void;

function fbq(): Fbq | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { fbq?: Fbq };
  return typeof w.fbq === "function" ? w.fbq : null;
}

// trackPageView dipanggil tiap perpindahan route (SPA) - base Pixel sudah kirim
// PageView pertama saat load.
export function trackPageView(): void {
  fbq()?.("track", "PageView");
}

// randomEventID membuat id unik untuk dedup Pixel↔CAPI.
export function randomEventID(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `evt_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

// trackLead = user memulai registrasi (klik Daftar / submit form). Bukan konversi.
export function trackLead(): void {
  fbq()?.("track", "Lead", {}, { eventID: randomEventID() });
  gtag("event", "generate_lead");
}

// trackCompleteRegistration = registrasi BERHASIL (akun/bisnis dibuat). Jalankan
// hanya setelah backend memastikan sukses. Mengembalikan eventID yang dipakai -
// simpan/kirim ke server bila nanti CAPI mengirim event yang sama (dedup).
export function trackCompleteRegistration(): string {
  const eventID = randomEventID();
  fbq()?.("track", "CompleteRegistration", {}, { eventID });
  gtag("event", "sign_up");
  return eventID;
}

// trackSignupStep = progres wizard daftar (akun → whatsapp → bisnis), untuk
// melihat di langkah mana calon user berhenti. Hanya GA (bukan konversi Pixel).
export function trackSignupStep(step: "account" | "whatsapp" | "business"): void {
  gtag("event", "signup_step", { step });
}

// --- Event konversi marketing (landing & halaman solusi) ---
// Dipasang lewat satu listener klik global (lihat MarketingClickTracker), jadi
// tombol baru otomatis ikut terlacak selama href-nya /signup atau WhatsApp.
// `location` diambil dari atribut data-cta terdekat (hero, navbar, dst).

export function trackCtaTrialClick(location: string): void {
  gtag("event", "cta_trial_click", { location, page_path: window.location.pathname });
}

export function trackWhatsAppClick(location: string): void {
  gtag("event", "whatsapp_click", { location, page_path: window.location.pathname });
  gtag("event", "generate_lead", { method: "whatsapp", location });
}

export function trackDemoComplete(demo: "booking" | "kasir"): void {
  gtag("event", "demo_complete", { demo });
}

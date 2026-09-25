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
  if (!hasUtm) return; // tak ada UTM di URL → jangan sentuh yang tersimpan

  const existing = readAttribution();
  if (existing && !isStale(existing)) return; // first-touch menang

  incoming.referrer = document.referrer || "";
  incoming.landing_path = window.location.pathname || "";
  incoming.saved_at = Date.now();
  try {
    localStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(incoming));
  } catch {
    /* private mode / storage penuh → abaikan */
  }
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

// --- Meta Pixel helpers ---

type Fbq = (...args: unknown[]) => void;

function fbq(): Fbq | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { fbq?: Fbq };
  return typeof w.fbq === "function" ? w.fbq : null;
}

// trackPageView dipanggil tiap perpindahan route (SPA) — base Pixel sudah kirim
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
}

// trackCompleteRegistration = registrasi BERHASIL (akun/bisnis dibuat). Jalankan
// hanya setelah backend memastikan sukses. Mengembalikan eventID yang dipakai —
// simpan/kirim ke server bila nanti CAPI mengirim event yang sama (dedup).
export function trackCompleteRegistration(): string {
  const eventID = randomEventID();
  fbq()?.("track", "CompleteRegistration", {}, { eventID });
  return eventID;
}

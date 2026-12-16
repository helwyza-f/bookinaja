// Embedded Signup Meta (Bookinaja = Tech Provider): FB SDK → owner login
// Facebook, pilih/buat akun bisnis, verifikasi nomor. Hasil: code (FB.login) +
// waba_id & phone_number_id (postMessage WA_EMBEDDED_SIGNUP).
//
// HANYA dijalankan di halaman tetap domain utama (/connect/whatsapp), karena
// Meta mewajibkan domain terdaftar di "Allowed Domains for the JavaScript SDK"
// - subdomain tenant tak mungkin didaftarkan satu per satu.

type FBLoginResponse = { authResponse?: { code?: string } | null };
type FBSDK = {
  init: (o: Record<string, unknown>) => void;
  login: (cb: (r: FBLoginResponse) => void, o: Record<string, unknown>) => void;
};
declare global {
  interface Window {
    FB?: FBSDK;
    fbAsyncInit?: () => void;
  }
}

// Versi Graph API untuk FB.init (samakan dgn backend whatsapp.graphVersion).
const SDK_VERSION = "v27.0";

export function loadFacebookSDK(appId: string): Promise<FBSDK> {
  return new Promise((resolve, reject) => {
    if (window.FB) {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version: SDK_VERSION });
      return resolve(window.FB);
    }
    window.fbAsyncInit = () => {
      window.FB!.init({ appId, autoLogAppEvents: true, xfbml: false, version: SDK_VERSION });
      resolve(window.FB!);
    };
    const s = document.createElement("script");
    s.src = "https://connect.facebook.net/en_US/sdk.js";
    s.async = true;
    s.defer = true;
    s.crossOrigin = "anonymous";
    s.onerror = () => reject(new Error("Gagal memuat Facebook SDK"));
    document.body.appendChild(s);
  });
}

export type EmbeddedSignupResult = { code: string; waba_id?: string; phone_number_id?: string };

/** Jalankan popup Embedded Signup. Resolve null bila dibatalkan. SDK harus sudah dimuat. */
export function runEmbeddedSignup(FB: FBSDK, configId: string, coexist: boolean): Promise<EmbeddedSignupResult | null> {
  return new Promise((resolve) => {
    const session: { waba_id?: string; phone_number_id?: string } = {};
    const onMsg = (e: MessageEvent) => {
      try {
        if (!/(^|\.)facebook\.com$/.test(new URL(e.origin).hostname)) return;
        const d = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if (d?.type !== "WA_EMBEDDED_SIGNUP") return;
        // v4: FINISH (Cloud API) / FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING (coexistence).
        // waba_id ada di v4; v5 menggantinya dgn messaging_account_ids[] - dukung keduanya.
        if (String(d.event || "").startsWith("FINISH")) {
          session.waba_id = d.data?.waba_id || d.data?.messaging_account_ids?.[0];
          session.phone_number_id = d.data?.phone_number_id;
        }
      } catch {
        /* pesan lain dari facebook.com */
      }
    };
    window.addEventListener("message", onMsg);
    FB.login(
      (resp) => {
        const code = resp.authResponse?.code;
        if (!code) {
          window.removeEventListener("message", onMsg);
          resolve(null);
          return;
        }
        // Info sesi (postMessage) bisa tiba sesaat setelah callback login.
        let tries = 0;
        const wait = () => {
          if ((session.waba_id && session.phone_number_id) || tries >= 10) {
            window.removeEventListener("message", onMsg);
            resolve({ code, ...session });
            return;
          }
          tries += 1;
          setTimeout(wait, 300);
        };
        wait();
      },
      {
        config_id: configId,
        response_type: "code",
        override_default_response_type: true,
        // Embedded Signup v4 (v2/v3 deprecated 15 Okt 2026): versi ditentukan oleh
        // config_id (konfigurasi Facebook Login for Business baru dgn produk
        // WhatsApp). featureType = alur coexistence (nomor WhatsApp Business app).
        extras: coexist ? { setup: {}, featureType: "whatsapp_business_app_onboarding" } : { setup: {} },
      },
    );
  });
}

/** Origin halaman tetap Embedded Signup: domain utama prod / staging, atau origin sendiri (lokal). */
export function signupOrigin(): string {
  const { hostname, origin } = window.location;
  if (hostname === "dev.bookinaja.com" || hostname.endsWith(".dev.bookinaja.com")) return "https://dev.bookinaja.com";
  if (hostname === "bookinaja.com" || hostname.endsWith(".bookinaja.com")) return "https://bookinaja.com";
  return origin;
}

export const WABA_DONE_MESSAGE = "BK_WABA_SIGNUP_DONE";

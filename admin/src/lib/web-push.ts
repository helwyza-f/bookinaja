"use client";

// Notifikasi push admin platform (FCM web) - mis. telepon WhatsApp masuk saat
// panel admin tertutup. Token didaftarkan ke POST /platform/devices.
import api from "@/lib/api";

type WebPushConfig = {
  enabled: boolean;
  firebase?: { apiKey: string; projectId: string; messagingSenderId: string; appId: string };
  vapid_key?: string;
};

const TOKEN_KEY = "bookinaja_admin_push_token";

export function webPushSupported() {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    window.isSecureContext
  );
}

let configPromise: Promise<WebPushConfig> | null = null;
function getConfig() {
  configPromise ??= api
    .get<WebPushConfig>("/platform/devices/web-config")
    .then((r) => r.data)
    .catch(() => ({ enabled: false }));
  return configPromise;
}

async function registerToken(cfg: WebPushConfig) {
  if (!cfg.enabled || !cfg.firebase || !cfg.vapid_key) return false;
  const qs = new URLSearchParams(cfg.firebase).toString();
  const registration = await navigator.serviceWorker.register(`/firebase-messaging-sw.js?${qs}`);
  const [{ initializeApp, getApps }, { getMessaging, getToken }] = await Promise.all([
    import("firebase/app"),
    import("firebase/messaging"),
  ]);
  const app = getApps()[0] ?? initializeApp(cfg.firebase);
  const token = await getToken(getMessaging(app), {
    vapidKey: cfg.vapid_key,
    serviceWorkerRegistration: registration,
  });
  if (!token) return false;
  if (window.localStorage.getItem(TOKEN_KEY) !== token) {
    await api.post("/platform/devices", { token, platform: "web", app_version: "admin" });
    window.localStorage.setItem(TOKEN_KEY, token);
  }
  return true;
}

/** Minta izin lalu daftarkan. true = notifikasi aktif. */
export async function enableWebPush() {
  if (!webPushSupported()) return false;
  // Minta izin LEBIH DULU (masih dalam gestur klik); fetch config sesudahnya.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return false;
  const cfg = await getConfig();
  if (!cfg.enabled) return false;
  return registerToken(cfg);
}

/** Izin sudah ada → segarkan token diam-diam. */
export async function refreshWebPush() {
  if (!webPushSupported() || Notification.permission !== "granted") return;
  try {
    await registerToken(await getConfig());
  } catch {
    /* best-effort */
  }
}

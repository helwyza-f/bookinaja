"use client";

// Notifikasi browser untuk dashboard admin via Firebase Cloud Messaging.
// Token didaftarkan ke endpoint yang sama dgn app mobile (POST /devices,
// platform "web"), jadi backend mengirim push ke web & HP sekaligus.
import api from "@/lib/api";

type WebPushConfig = {
  enabled: boolean;
  firebase?: { apiKey: string; projectId: string; messagingSenderId: string; appId: string };
  vapid_key?: string;
};

const TOKEN_KEY = "bookinaja_web_push_token";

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
export function getWebPushConfig() {
  configPromise ??= api
    .get<WebPushConfig>("/devices/web-config")
    .then((res) => res.data)
    .catch(() => ({ enabled: false }));
  return configPromise;
}

/** Daftarkan service worker + ambil token FCM + kirim ke backend. */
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
    await api.post("/devices", { token, platform: "web", app_version: "web" });
    window.localStorage.setItem(TOKEN_KEY, token);
  }
  return true;
}

/** Minta izin lalu daftarkan. true = notifikasi aktif. */
export async function enableWebPush() {
  const cfg = await getWebPushConfig();
  if (!cfg.enabled) return false;
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return false;
  return registerToken(cfg);
}

/** Izin sudah diberikan sebelumnya → segarkan token diam-diam. */
export async function refreshWebPush() {
  if (!webPushSupported() || Notification.permission !== "granted") return;
  try {
    await registerToken(await getWebPushConfig());
  } catch {
    // best-effort
  }
}

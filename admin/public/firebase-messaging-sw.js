/* Service worker admin platform Bookinaja: notifikasi push (FCM) + syarat PWA.
 * Config Firebase dikirim lewat query string saat registrasi (dari backend
 * /platform/devices/web-config). Notifikasi "telepon WhatsApp masuk" diketuk →
 * buka/fokus admin di percakapan lead; kartu dering muncul via realtime. */
importScripts("/firebase/firebase-app-compat.js");
importScripts("/firebase/firebase-messaging-compat.js");

const params = new URL(self.location.href).searchParams;
const config = {
  apiKey: params.get("apiKey"),
  projectId: params.get("projectId"),
  messagingSenderId: params.get("messagingSenderId"),
  appId: params.get("appId"),
};

if (config.apiKey && config.projectId) {
  firebase.initializeApp(config);
  firebase.messaging();
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
// Handler fetch (no-op) agar admin bisa dipasang sebagai aplikasi (PWA).
self.addEventListener("fetch", () => {});

function targetPath(data) {
  if (data && data.type === "wa_call" && data.contact_id) {
    return "/wa-inbox?contact=" + encodeURIComponent(data.contact_id);
  }
  return "/wa-inbox";
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const payload = event.notification.data || {};
  const data = payload.FCM_MSG ? payload.FCM_MSG.data : payload;
  const url = new URL(targetPath(data), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});

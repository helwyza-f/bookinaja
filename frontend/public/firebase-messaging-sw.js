/* Service worker notifikasi browser dashboard Bookinaja (Firebase Cloud Messaging).
 * Config Firebase dikirim lewat query string saat registrasi (dari backend
 * /devices/web-config), jadi file ini tak perlu di-build ulang per lingkungan. */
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
  // Pesan ber-"notification" ditampilkan otomatis oleh FCM saat tab tertutup.
  firebase.messaging();
}

function targetPath(data) {
  if (!data) return "/admin/dashboard";
  // Notifikasi untuk customer → portal customer.
  if (data.audience === "customer") {
    if (data.booking_id) return "/user/me/bookings/" + data.booking_id;
    if (data.order_id) return "/user/me/orders/" + data.order_id;
    return "/user/me";
  }
  if (data.booking_id) return "/admin/bookings/" + data.booking_id;
  if (data.order_id) return "/admin/kasir/pesanan/" + data.order_id;
  return "/admin/notifications";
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

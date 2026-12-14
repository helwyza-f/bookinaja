// Akses pesanan tamu = "sesi perangkat" tanpa OTP. Server memberi token per
// pesanan (hanya membuka pesanan itu, bukan akun pelanggan, berlaku 30 hari).
// Token disimpan di localStorage perangkat ini agar tetap bisa dibuka dari tab
// baru / setelah browser ditutup. Link dengan #access=<token> juga diterima.

const PREFIX = "bookinaja:guest-order:";
const INDEX_KEY = "bookinaja:guest-orders";

export type GuestOrderRef = { id: string; tenantId?: string; createdAt: number };

export function guestOrderPath(orderId: string) {
  return `/user/order/${encodeURIComponent(orderId)}`;
}

// exp (detik) dari payload JWT, tanpa verifikasi (server tetap memverifikasi).
function tokenExpiry(token: string): number {
  try {
    const part = token.split(".")[1] || "";
    const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    return Number(json?.exp || 0) * 1000;
  } catch {
    return 0;
  }
}

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readIndex(store: Storage): GuestOrderRef[] {
  try {
    const list = JSON.parse(store.getItem(INDEX_KEY) || "[]") as GuestOrderRef[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Simpan akses pesanan tamu di perangkat ini (dipanggil setelah pesan). */
export function saveGuestOrderToken(orderId: string, token: string, tenantId?: string) {
  const store = storage();
  if (!store || !orderId || !token) return;
  try {
    store.setItem(PREFIX + orderId, token);
    const list = readIndex(store).filter((o) => o.id !== orderId);
    list.unshift({ id: orderId, tenantId, createdAt: Date.now() });
    store.setItem(INDEX_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    /* storage penuh/diblok → akses tetap jalan lewat link di tab ini */
  }
}

/** Token akses pesanan; kosong bila tak ada / kedaluwarsa. */
export function guestOrderToken(orderId: string): string {
  if (typeof window === "undefined") return "";
  const fromLink = window.location.pathname === guestOrderPath(orderId)
    ? new URLSearchParams(window.location.hash.slice(1)).get("access") || ""
    : "";
  if (fromLink) {
    saveGuestOrderToken(orderId, fromLink);
    try {
      // Kompatibel tab lama + jangan tinggalkan token di address bar.
      window.sessionStorage.setItem(PREFIX + orderId, fromLink);
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    } catch {
      /* abaikan */
    }
    return fromLink;
  }
  const store = storage();
  let token = store?.getItem(PREFIX + orderId) || "";
  if (!token) {
    try {
      token = window.sessionStorage.getItem(PREFIX + orderId) || "";
    } catch {
      token = "";
    }
  }
  const exp = token ? tokenExpiry(token) : 0;
  if (token && exp && exp < Date.now()) {
    forgetGuestOrder(orderId);
    return "";
  }
  return token;
}

export function forgetGuestOrder(orderId: string) {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(PREFIX + orderId);
    store.setItem(INDEX_KEY, JSON.stringify(readIndex(store).filter((o) => o.id !== orderId)));
  } catch {
    /* abaikan */
  }
}

/** Pesanan tamu dari perangkat ini (terbaru dulu), opsional per tenant. */
export function listGuestOrders(tenantId?: string): GuestOrderRef[] {
  const store = storage();
  if (!store) return [];
  return readIndex(store).filter(
    (o) => (!tenantId || !o.tenantId || o.tenantId === tenantId) && Boolean(guestOrderToken(o.id)),
  );
}

export function guestOrderPath(orderId: string) {
  return `/user/order/${encodeURIComponent(orderId)}`;
}

export function guestOrderToken(orderId: string): string {
  if (typeof window === "undefined") return "";
  const key = `bookinaja:guest-order:${orderId}`;
  const fromLink = window.location.pathname === guestOrderPath(orderId)
    ? new URLSearchParams(window.location.hash.slice(1)).get("access") || ""
    : "";
  try {
    if (fromLink) {
      window.sessionStorage.setItem(key, fromLink);
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      return fromLink;
    }
    return window.sessionStorage.getItem(key) || "";
  } catch {
    return fromLink;
  }
}

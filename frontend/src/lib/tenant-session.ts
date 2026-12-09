import { deleteCookie, getCookie, setCookie } from "cookies-next";

const COOKIE_DOMAIN = normalizeCookieDomain(
  process.env.NEXT_PUBLIC_COOKIE_DOMAIN || process.env.NEXT_PUBLIC_ROOT_DOMAIN,
);
const COOKIE_BASE_OPTIONS = {
  path: "/",
  sameSite: "lax" as const,
  secure: shouldUseSecureCookies(),
  ...(COOKIE_DOMAIN ? { domain: COOKIE_DOMAIN } : {}),
};

/**
 * Sinkronisasi cookie tenant agar backend mengenali context via Middleware
 */
export function syncTenantCookies(tenantSlug?: string | null) {
  const options = {
    maxAge: 60 * 60 * 24 * 7, // 7 Hari
    ...COOKIE_BASE_OPTIONS,
  };

  if (tenantSlug) {
    setCookie("current_tenant_slug", tenantSlug, options);
  }
}

// Cookie token admin/akun hidup selama refresh token (60 hari): JWT di dalamnya
// boleh kedaluwarsa (7 hari) - interceptor memperbaruinya via refresh. Dulu
// cookie 7/30 hari ≠ JWT 7 hari → cookie basi lolos middleware lalu API 401
// menendang pengguna ke login di tengah pemakaian.
export function setAdminAuthCookie(token: string) {
  setCookie("auth_token", token, {
    maxAge: 60 * 60 * 24 * 60,
    ...COOKIE_BASE_OPTIONS,
  });
}

export function setAccountAuthCookie(token: string) {
  setCookie("account_token", token, {
    maxAge: 60 * 60 * 24 * 60,
    ...COOKIE_BASE_OPTIONS,
  });
}

// Refresh token akun (60 hari, sliding). Access token hanya 7 hari → saat API
// membalas 401, interceptor menukar ini ke /auth/refresh (lihat lib/api.ts),
// jadi pengguna tak ditendang ke login di tengah pemakaian.
export const ACCOUNT_REFRESH_COOKIE = "account_refresh";

export function setAccountRefreshCookie(token?: string | null) {
  if (!token) return;
  setCookie(ACCOUNT_REFRESH_COOKIE, token, {
    maxAge: 60 * 60 * 24 * 60,
    ...COOKIE_BASE_OPTIONS,
  });
}

export function setCustomerAuthCookie(token: string) {
  setCookie("customer_auth", token, {
    maxAge: 60 * 60 * 24 * 7,
    ...COOKIE_BASE_OPTIONS,
  });
}

export function clearAdminSession(options?: { keepTenantSlug?: boolean }) {
  deleteCookie("auth_token", COOKIE_BASE_OPTIONS);
  deleteCookie("auth_token", { path: "/" });

  if (!options?.keepTenantSlug) {
    deleteCookie("current_tenant_slug", COOKIE_BASE_OPTIONS);
    deleteCookie("current_tenant_slug", { path: "/" });
  }
}

/** Lepas token notifikasi browser dari akun customer (best-effort) sebelum sesi dihapus,
 *  supaya notifikasi tak nyasar ke orang lain yang memakai browser yang sama. */
function unregisterCustomerWebPush() {
  if (typeof window === "undefined") return;
  const pushToken = window.localStorage.getItem("bookinaja_web_push_token");
  const auth = getCookie("customer_auth");
  if (!pushToken || !auth) return;
  const base = (process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1").replace(/\/$/, "");
  void fetch(`${base}/devices?token=${encodeURIComponent(pushToken)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${String(auth)}` },
    keepalive: true,
  }).catch(() => undefined);
  window.localStorage.removeItem("bookinaja_web_push_token");
}

export function clearCustomerSession(options?: { keepTenantSlug?: boolean }) {
  unregisterCustomerWebPush();
  deleteCookie("customer_auth", COOKIE_BASE_OPTIONS);
  deleteCookie("customer_auth", { path: "/" });

  if (!options?.keepTenantSlug) {
    deleteCookie("current_tenant_slug", COOKIE_BASE_OPTIONS);
    deleteCookie("current_tenant_slug", { path: "/" });
  }
}

export function clearAccountSession() {
  deleteCookie("account_token", COOKIE_BASE_OPTIONS);
  deleteCookie("account_token", { path: "/" });
  deleteCookie(ACCOUNT_REFRESH_COOKIE, COOKIE_BASE_OPTIONS);
  deleteCookie(ACCOUNT_REFRESH_COOKIE, { path: "/" });
}

/**
 * Membersihkan semua sesi saat logout atau auth error
 */
export function clearTenantSession(options?: { keepTenantSlug?: boolean }) {
  clearAdminSession({ keepTenantSlug: true });
  clearCustomerSession({ keepTenantSlug: true });
  clearAccountSession();

  if (!options?.keepTenantSlug) {
    deleteCookie("current_tenant_slug", COOKIE_BASE_OPTIONS);
    deleteCookie("current_tenant_slug", { path: "/" });
  }
}

/**
 * Pengecekan error khusus multi-tenancy
 */
export function isTenantAuthError(error: unknown) {
  const status = (error as { response?: { status?: number } })?.response
    ?.status;
  // 401: Unauthenticated (Login Habis)
  // 403: Forbidden (Salah tenant atau role tak cocok)
  return status === 401 || status === 403;
}

export function isCrossTenantSessionError(error: unknown) {
  const response = (error as {
    response?: { status?: number; data?: { error?: string; hint?: string } };
  })?.response;
  const message = `${response?.data?.error || ""} ${response?.data?.hint || ""}`
    .trim()
    .toLowerCase();

  return (
    response?.status === 403 &&
    (message.includes("token ini terdaftar untuk bisnis lain") ||
      message.includes("login di subdomain yang benar"))
  );
}

export function getTenantMismatchMessage(kind: "admin" | "customer" | "platform") {
  switch (kind) {
    case "admin":
      return {
        title: "Sesi bisnis sebelumnya sudah dilepas",
        description:
          "Kamu sedang membuka panel bisnis yang berbeda. Masuk lagi di bisnis ini supaya data yang tampil tetap sesuai.",
      };
    case "customer":
      return {
        title: "Sesi customer sebelumnya tidak cocok dengan bisnis ini",
        description:
          "Kamu baru pindah ke bisnis lain. Masuk lagi supaya booking dan data akun tersinkron dengan bisnis yang sedang dibuka.",
      };
    default:
      return {
        title: "Sesi sebelumnya sudah tidak cocok",
        description:
          "Kamu baru berpindah workspace. Masuk lagi supaya akses dibuka di area Bookinaja yang benar.",
      };
  }
}

function normalizeCookieDomain(value?: string | null) {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return "";
    }
    if (host.endsWith(".lvh.me")) {
      return ".lvh.me";
    }
  }

  const cleaned = (value || "").replace(/(^"|"$)/g, "").trim();
  if (!cleaned) return "";

  const withoutPort = cleaned.split(":")[0];
  if (
    withoutPort === "localhost" ||
    withoutPort === "127.0.0.1"
  ) {
    return "";
  }

  return withoutPort.startsWith(".") ? withoutPort : `.${withoutPort}`;
}

function shouldUseSecureCookies() {
  if (typeof window !== "undefined") {
    const { hostname, protocol } = window.location;
    if (
      protocol === "http:" &&
      (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "lvh.me" || hostname.endsWith(".lvh.me"))
    ) {
      return false;
    }
  }

  return process.env.NODE_ENV === "production";
}

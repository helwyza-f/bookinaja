import axios from "axios";
import { guestOrderToken } from "@/lib/guest-order";
import { resolveManagerPinRetry } from "@/lib/manager-pin";
import { getCookie } from "cookies-next";
import {
  getCentralAdminAuthUrl,
  getCentralCustomerAuthUrl,
  getCurrentPathWithSearch,
  getTenantSlugFromBrowser,
} from "@/lib/tenant";
import {
  ACCOUNT_REFRESH_COOKIE,
  clearAdminSession,
  clearAccountSession,
  clearCustomerSession,
  clearTenantSession,
  isCrossTenantSessionError,
  setAccountAuthCookie,
  setAccountRefreshCookie,
  setAdminAuthCookie,
} from "@/lib/tenant-session";

const baseURL =
  process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";

const api = axios.create({
  baseURL,
  headers: { "Content-Type": "application/json" },
  withCredentials: true,
});

function isPublicAccountAuthRequest(url?: string) {
  const requestPath = String(url || "");
  return (
    requestPath === "/auth/signup" ||
    requestPath === "/auth/login" ||
    requestPath === "/auth/google" ||
    requestPath === "/auth/link" ||
    requestPath === "/auth/email/verify" ||
    requestPath === "/auth/email/verify/request"
  );
}

function resolveRequestToken(url?: string) {
  if (isPublicAccountAuthRequest(url)) {
    return "";
  }

  const accountToken = getCookie("account_token");
  const adminToken = getCookie("auth_token");
  const customerToken = getCookie("customer_auth");
  const requestPath = String(url || "");

  if (requestPath.startsWith("/app/") || requestPath === "/app/workspaces" || requestPath.startsWith("/auth/account")) {
    return accountToken || adminToken;
  }

  if (typeof window === "undefined") {
    return accountToken || adminToken || customerToken;
  }

  const path = window.location.pathname;
  if (
    path === "/login" ||
    path === "/admin" ||
    path.startsWith("/admin/") ||
    path.startsWith("/dashboard")
  ) {
    return accountToken || adminToken;
  }

  if (
    path === "/user" ||
    path.startsWith("/user/") ||
    path === "/me" ||
    path.startsWith("/me/")
  ) {
    return customerToken;
  }

  return accountToken || adminToken || customerToken;
}

api.interceptors.request.use((config) => {
  const guestOrderID = config.url?.match(/^\/public\/guest-orders\/([a-f0-9-]+)(?:\/|$)/i)?.[1];
  if (guestOrderID) {
    const token = guestOrderToken(guestOrderID);
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  }
  const token = resolveRequestToken(config.url);
  const browserTenantSlug = getTenantSlugFromBrowser();
  const tenantSlug = browserTenantSlug
    ? browserTenantSlug
    : (getCookie("current_tenant_slug") as string);
  const isPublicAuth = isPublicAccountAuthRequest(config.url);

  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  if (!isPublicAuth && browserTenantSlug && tenantSlug) {
    config.headers["X-Tenant-Slug"] = tenantSlug;
  }

  if (!isPublicAuth && browserTenantSlug && tenantSlug) {
    if (config.method?.toLowerCase() === "get") {
      config.params = { ...config.params, slug: tenantSlug };
    }
  }

  return config;
});

// ── Refresh token akun (paritas api_client.dart mobile) ─────────────────────
// Access token 7 hari; refresh token 60 hari (sliding). Saat 401, tukar refresh
// → access baru lalu ulang request. Single-flight: banyak 401 berbarengan hanya
// memicu SATU refresh (refresh dirotasi; dipakai ulang = family dicabut).
let refreshInFlight: Promise<string | null> | null = null;

function isAdminOrAccountSurface() {
  if (typeof window === "undefined") return false;
  const path = window.location.pathname;
  return (
    path === "/login" ||
    path === "/admin" ||
    path.startsWith("/admin/") ||
    path === "/app" ||
    path.startsWith("/app/") ||
    path === "/dashboard" ||
    path.startsWith("/dashboard/")
  );
}

async function refreshAccountToken(): Promise<string | null> {
  const raw = getCookie(ACCOUNT_REFRESH_COOKIE);
  if (!raw) return null;
  if (!refreshInFlight) {
    refreshInFlight = axios
      .post(`${baseURL}/auth/refresh`, { refresh_token: String(raw) }, { headers: { "Content-Type": "application/json" } })
      .then((res) => {
        const token = String(res.data?.token || "");
        if (!token) return null;
        setAccountAuthCookie(token);
        setAdminAuthCookie(token);
        setAccountRefreshCookie(res.data?.refresh_token);
        return token;
      })
      .catch(() => null)
      .finally(() => {
        // Lepas setelah tick ini agar request paralel memakai hasil yang sama.
        setTimeout(() => {
          refreshInFlight = null;
        }, 0);
      });
  }
  return refreshInFlight;
}

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    if (String(err.config?.url || "").startsWith("/public/guest-orders/")) {
      return Promise.reject(err);
    }
    // Aksi berpelindung PIN Manajer → keypad, lalu ulang dgn header PIN.
    if (typeof window !== "undefined") {
      const retry = await resolveManagerPinRetry(err);
      if (retry) return api.request(retry);
    }
    // Access token kedaluwarsa → coba refresh sekali, lalu ulang request.
    const original = err.config as (typeof err.config & { _bkRefreshed?: boolean }) | undefined;
    if (
      err.response?.status === 401 &&
      original &&
      !original._bkRefreshed &&
      !isPublicAccountAuthRequest(original.url) &&
      isAdminOrAccountSurface()
    ) {
      const token = await refreshAccountToken();
      if (token) {
        original._bkRefreshed = true;
        original.headers = original.headers || {};
        original.headers.Authorization = `Bearer ${token}`;
        return api.request(original);
      }
    }
    if (isCrossTenantSessionError(err) && typeof window !== "undefined") {
      const hasAdminToken = Boolean(getCookie("auth_token") || getCookie("account_token"));
      const hasCustomerToken = Boolean(getCookie("customer_auth"));
      const tenantSlug = getTenantSlugFromBrowser();
      const isTenantSurface = Boolean(tenantSlug);
      const nextPath = getCurrentPathWithSearch();
      const path = window.location.pathname;
      const isAdminSurface =
        path === "/login" ||
        path === "/admin" ||
        path.startsWith("/admin/") ||
        path.startsWith("/dashboard");
      const isCustomerSurface =
        path === "/user" ||
        path.startsWith("/user/") ||
        path === "/me" ||
        path.startsWith("/me/");

      const target = hasAdminToken
        ? isAdminSurface && isTenantSurface
          ? getCentralAdminAuthUrl({
              tenantSlug,
              next: nextPath,
              reason: "tenant-mismatch",
            })
          : isAdminSurface
            ? `/login?reason=tenant-mismatch&next=${nextPath}`
            : null
        : hasCustomerToken
          ? isCustomerSurface && isTenantSurface
            ? getCentralCustomerAuthUrl("login", {
                tenantSlug,
                next: nextPath,
                reason: "tenant-mismatch",
              })
            : isCustomerSurface
              ? `/user/login?reason=tenant-mismatch&next=${nextPath}`
              : null
          : null;

      if (isAdminSurface) {
        clearAdminSession({ keepTenantSlug: isTenantSurface });
      } else if (isCustomerSurface) {
        clearCustomerSession({ keepTenantSlug: isTenantSurface });
      } else {
        clearTenantSession({ keepTenantSlug: isTenantSurface });
      }

      if (target && window.location.href !== target) {
        window.location.replace(target);
      }
    }

    if (err.response?.status === 401) {
      if (typeof window !== "undefined") {
        const path = window.location.pathname;
        const isAccountSurface =
          path === "/login" ||
          path === "/app" ||
          path.startsWith("/app/") ||
          path === "/dashboard" ||
          path.startsWith("/dashboard/");
        if (
          path === "/admin" ||
          path.startsWith("/admin/")
        ) {
          clearAdminSession({ keepTenantSlug: true });
          clearAccountSession();
          // Sesi habis → tendang ke login (balik ke halaman ini setelahnya),
          // jangan biarkan admin di halaman yg semua aksinya gagal diam-diam.
          if (path !== "/admin/login") {
            window.location.replace(
              getCentralAdminAuthUrl({
                tenantSlug: getTenantSlugFromBrowser(),
                next: getCurrentPathWithSearch(),
              }),
            );
          }
        } else if (isAccountSurface) {
          clearAccountSession();
          clearAdminSession({ keepTenantSlug: true });
        } else if (
          path === "/user" ||
          path.startsWith("/user/") ||
          path === "/me" ||
          path.startsWith("/me/")
        ) {
          clearCustomerSession({ keepTenantSlug: true });
        } else {
          clearTenantSession({ keepTenantSlug: true });
        }
      }
    }
    return Promise.reject(err);
  },
);

export default api;

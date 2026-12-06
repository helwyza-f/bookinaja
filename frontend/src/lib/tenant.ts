const ROOT_DOMAIN = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || "bookinaja.local")
  .replace(/(^"|"$)/g, "")
  .trim();

const RESERVED_SLUGS = new Set([
  "",
  "www",
  "api",
  "admin",
  "user",
  "login",
  "register",
  "tenants",
  "public",
  "me",
  "localhost",
  // Segmen path top-level (bukan tenant) - relevan untuk path-based routing.
  "app",
  "auth",
  "discover",
  "discovery",
  "jelajah",
  "preview",
  "signup",
  "t",
  "table",
  "tenant",
  "verify-email",
  "dashboard",
]);

function normalizeSlug(value?: string | null) {
  return value?.trim().toLowerCase() || "";
}

export function getTenantSlugFromHostname(hostname?: string | null) {
  const host = normalizeSlug(hostname);
  if (!host) return null;

  const rootDomain = resolveRootDomainForHost(host, ROOT_DOMAIN);

  if (
    host === rootDomain ||
    host === `www.${rootDomain}` ||
    host === "localhost"
  ) {
    return null;
  }

  if (!host.endsWith(`.${rootDomain}`)) {
    return null;
  }

  const slug = normalizeSlug(host.slice(0, -`.${rootDomain}`.length));
  if (!slug || RESERVED_SLUGS.has(slug)) {
    return null;
  }

  return slug;
}

// Path-mode (staging): tenant ada di segmen URL, bukan subdomain. Ambil dari
// pathname: `/t/<slug>` (landing publik) atau `/<slug>/...` (dashboard apex).
export function getTenantSlugFromPathname(pathname?: string | null) {
  const parts = (pathname || "").split("/").filter(Boolean);
  if (parts.length === 0) return null;
  if (parts[0] === "t") {
    const slug = normalizeSlug(parts[1]);
    return slug && !RESERVED_SLUGS.has(slug) ? slug : null;
  }
  const slug = normalizeSlug(parts[0]);
  return slug && !RESERVED_SLUGS.has(slug) ? slug : null;
}

export function getTenantSlugFromBrowser() {
  if (typeof window === "undefined") return null;
  if (isPathBasedTenantRouting()) {
    return getTenantSlugFromPathname(window.location.pathname);
  }
  return getTenantSlugFromHostname(window.location.hostname);
}

function resolveRootDomainForHost(host: string, configuredRootDomain: string) {
  const configured = configuredRootDomain?.trim();
  if (configured) {
    const configuredHost = stripPort(configured);
    if (host === configuredHost || host.endsWith(`.${configuredHost}`)) {
      return configuredHost;
    }
  }

  const parts = host.split(".").filter(Boolean);
  if (parts.length >= 2) {
    return parts.slice(-2).join(".");
  }

  return stripPort(configured) || "bookinaja.local";
}

export function getTenantUrl(
  slug: string,
  path = "/",
  searchParams?: Record<string, string | number | boolean | null | undefined>,
) {
  const normalizedSlug = normalizeSlug(slug);
  if (!normalizedSlug) return path || "/";

  const root = resolveConfiguredRoot();
  const [pathnamePart, searchPart = ""] = path.split("?");
  const safePath = pathnamePart.startsWith("/")
    ? pathnamePart
    : `/${pathnamePart}`;
  const mergedSearch = new URLSearchParams(searchPart);

  if (searchParams) {
    for (const [key, value] of Object.entries(searchParams)) {
      if (value === undefined || value === null) continue;
      mergedSearch.set(key, String(value));
    }
  }

  const search = mergedSearch.toString();

  // Path-mode (staging): hindari subdomain dua tingkat (SSL tak ter-cover).
  // - Tanpa sub-path  → rute landing publik kanonik `/t/<slug>`.
  // - Dengan sub-path → rute apex `[tenant]` `/<slug><path>` (route yang sama
  //   yang dilayani middleware rewrite untuk subdomain - mis. /<slug>/admin/...).
  // Semua di root satu tingkat → SSL Cloudflare gratis tetap valid.
  if (isPathBasedTenantRouting()) {
    const hasSubPath = !!safePath && safePath !== "/";
    const rel = hasSubPath ? `/${normalizedSlug}${safePath}` : `/t/${normalizedSlug}`;
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.hostname = root.host;
      url.port = root.port || "";
      url.pathname = rel;
      url.search = search ? `?${search}` : "";
      url.hash = "";
      return url.toString();
    }
    const proto = process.env.NODE_ENV === "production" ? "https:" : "http:";
    const rootPort = root.port ? `:${root.port}` : "";
    return `${proto}//${root.host}${rootPort}${rel}${search ? `?${search}` : ""}`;
  }

  if (typeof window !== "undefined") {
    const url = new URL(window.location.href);
    url.hostname = `${normalizedSlug}.${root.host}`;
    if (isLocalBrowserHost(window.location.hostname) && root.host === "lvh.me" && window.location.port) {
      url.port = window.location.port;
    } else if (root.port) {
      url.port = root.port;
    }
    url.pathname = safePath;
    url.search = search ? `?${search}` : "";
    url.hash = "";
    return url.toString();
  }

  const protocol = process.env.NODE_ENV === "production" ? "https:" : "http:";
  const port = root.port ? `:${root.port}` : "";
  return `${protocol}//${normalizedSlug}.${root.host}${port}${safePath}${search ? `?${search}` : ""}`;
}

export function getRootPortalUrl(
  path = "/",
  searchParams?: Record<string, string | number | boolean | null | undefined>,
) {
  const root = resolveConfiguredRoot();
  const [pathnamePart, searchPart = ""] = path.split("?");
  const safePath = pathnamePart.startsWith("/")
    ? pathnamePart
    : `/${pathnamePart}`;
  const mergedSearch = new URLSearchParams(searchPart);

  if (searchParams) {
    for (const [key, value] of Object.entries(searchParams)) {
      if (value === undefined || value === null) continue;
      mergedSearch.set(key, String(value));
    }
  }

  const search = mergedSearch.toString();

  if (typeof window !== "undefined") {
    const url = new URL(window.location.href);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      url.pathname = safePath;
      url.search = search ? `?${search}` : "";
      url.hash = "";
      return url.toString();
    }
    url.hostname = root.host;
    if (root.port) {
      url.port = root.port;
    } else {
      url.port = "";
    }
    url.pathname = safePath;
    url.search = search ? `?${search}` : "";
    url.hash = "";
    return url.toString();
  }

  const protocol = process.env.NODE_ENV === "production" ? "https:" : "http:";
  const port = root.port ? `:${root.port}` : "";
  return `${protocol}//${root.host}${port}${safePath}${search ? `?${search}` : ""}`;
}

export function getGlobalAuthLoginUrl(
  searchParams?: Record<string, string | number | boolean | null | undefined>,
) {
  const params = { ...(searchParams || {}) };
  if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
    const url = new URL(window.location.href);
    url.hostname = "localhost";
    url.port = "3000";
    url.pathname = "/login";
    url.search = "";
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null) continue;
      url.searchParams.set(key, String(value));
    }
    url.hash = "";
    return url.toString();
  }
  return getRootPortalUrl("/login", params);
}

export function getCurrentPathWithSearch() {
  if (typeof window === "undefined") return "/";
  return `${window.location.pathname}${window.location.search}`;
}

export function getCentralCustomerAuthUrl(
  mode: "login" | "register",
  options?: {
    tenantSlug?: string | null;
    next?: string | null;
    reason?: string | null;
  },
) {
  const path = mode === "register" ? "/user/register" : "/user/login";
  const tenantSlug = normalizeSlug(options?.tenantSlug);
  const next = normalizeNextPath(options?.next);
  const reason = (options?.reason || "").trim();

  return getRootPortalUrl(path, {
    ...(tenantSlug ? { tenant: tenantSlug, intent: "customer" } : {}),
    ...(next ? { next } : {}),
    ...(reason ? { reason } : {}),
  });
}

export function getCentralAdminAuthUrl(options?: {
  tenantSlug?: string | null;
  next?: string | null;
  reason?: string | null;
  plan?: string | null;
  interval?: string | null;
  welcome?: string | null;
}) {
  const tenantSlug = normalizeSlug(options?.tenantSlug);
  const next = normalizeNextPath(options?.next);
  const reason = (options?.reason || "").trim();
  const plan = (options?.plan || "").trim();
  const interval = (options?.interval || "").trim();
  const welcome = (options?.welcome || "").trim();

  return getRootPortalUrl("/admin/login", {
    ...(tenantSlug ? { tenant: tenantSlug, intent: "admin" } : {}),
    ...(next ? { next } : {}),
    ...(reason ? { reason } : {}),
    ...(plan ? { plan } : {}),
    ...(interval ? { interval } : {}),
    ...(welcome ? { welcome } : {}),
  });
}

export function getCentralAdminForgotPasswordUrl(options?: {
  tenantSlug?: string | null;
}) {
  const tenantSlug = normalizeSlug(options?.tenantSlug);
  return getRootPortalUrl("/admin/forgot-password", {
    ...(tenantSlug ? { tenant: tenantSlug, intent: "admin" } : {}),
  });
}

export function getCentralAdminGoogleConnectUrl(options?: {
  tenantSlug?: string | null;
  next?: string | null;
}) {
  const tenantSlug = normalizeSlug(options?.tenantSlug);
  const next = normalizeNextPath(options?.next || "/admin/settings/akun");
  return getRootPortalUrl("/admin/account/google", {
    ...(tenantSlug ? { tenant: tenantSlug, intent: "admin" } : {}),
    ...(next ? { next } : {}),
  });
}

export function getCentralTenantRegisterUrl(options?: {
  plan?: string | null;
  interval?: string | null;
  ref?: string | null;
  category?: string | null;
}) {
  const plan = (options?.plan || "").trim();
  const interval = (options?.interval || "").trim();
  const ref = (options?.ref || "").trim();
  const category = (options?.category || "").trim();

  return getRootPortalUrl("/signup", {
    ...(plan ? { plan } : {}),
    ...(interval ? { interval } : {}),
    ...(ref ? { ref } : {}),
    ...(category ? { category } : {}),
  });
}

export function getCustomerPostAuthUrl(options?: {
  tenantSlug?: string | null;
  next?: string | null;
}) {
  const tenantSlug = normalizeSlug(options?.tenantSlug);
  const normalizedNext = normalizeNextPath(options?.next) || "/user/me";
  if (isCustomerPortalPath(normalizedNext)) {
    return getRootPortalUrl(normalizeCustomerPortalPath(normalizedNext));
  }

  if (!tenantSlug) {
    return normalizedNext;
  }
  return getTenantUrl(tenantSlug, mapCustomerNextPathToTenant(normalizedNext));
}

// Staging co-located memakai root domain dua tingkat (mis. dev.bookinaja.com),
// sehingga subdomain tenant `slug.dev.bookinaja.com` = TIGA tingkat dan TIDAK
// ter-cover sertifikat SSL gratis Cloudflare. Untuk itu staging mengaktifkan
// NEXT_PUBLIC_TENANT_ROUTING=path → redirect tenant diarahkan ke rute path
// kanonik `/(root)/t/<slug>` (satu tingkat, SSL aman). Prod tanpa flag = subdomain.
function isPathBasedTenantRouting() {
  return (process.env.NEXT_PUBLIC_TENANT_ROUTING || "").trim().toLowerCase() === "path";
}

function resolveConfiguredRoot() {
  const cleaned = ROOT_DOMAIN || "bookinaja.local";
  const [host, portFromDomain] = cleaned.split(":");
  const port = portFromDomain || "";
  return {
    host: host || "bookinaja.local",
    port,
  };
}

function isLocalBrowserHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "lvh.me" || hostname.endsWith(".lvh.me");
}

function stripPort(value: string) {
  return value.split(":")[0];
}

function normalizeNextPath(value?: string | null) {
  const trimmed = (value || "").trim();
  if (!trimmed) return "";
  if (!trimmed.startsWith("/")) return "";
  if (trimmed.startsWith("//")) return "";
  return trimmed;
}

function mapCustomerNextPathToTenant(value: string) {
  if (value === "/user" || value === "/user/") {
    return "/";
  }
  if (value.startsWith("/user/")) {
    return value.slice("/user".length) || "/";
  }
  return value;
}

function isCustomerPortalPath(value: string) {
  return (
    value === "/user" ||
    value === "/user/" ||
    value === "/me" ||
    value === "/me/" ||
    value.startsWith("/user/") ||
    value.startsWith("/me/")
  );
}

function normalizeCustomerPortalPath(value: string) {
  if (value === "/me" || value === "/me/") {
    return "/user/me";
  }
  if (value.startsWith("/me/")) {
    return `/user${value}`;
  }
  if (value === "/user" || value === "/user/") {
    return "/user/me";
  }
  return value;
}

// src/proxy.ts
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export default async function proxy(req: NextRequest) {
  const url = req.nextUrl;
  const path = url.pathname;
  // Refresh token akun ikut dihitung sbg sesi: access token basi diperbarui
  // interceptor (lib/api.ts) setelah halaman terbuka.
  const accountToken =
    req.cookies.get("account_token")?.value || req.cookies.get("account_refresh")?.value;
  const adminToken = req.cookies.get("auth_token")?.value;
  const customerToken = req.cookies.get("customer_auth")?.value;

  // 1. HARD FILTER: Abaikan asset statis & internal
  const isStaticFile = /\.(.*)$/.test(path);
  if (
    path.startsWith("/_next") ||
    path.startsWith("/api") ||
    path.startsWith("/preview") ||
    path === "/favicon.ico" ||
    path === "/site.webmanifest" ||
    isStaticFile
  ) {
    return NextResponse.next();
  }

  const host = req.headers.get("host") || "";
  const hostname = host.split(":")[0];
  const rootConfig = resolveRootDomainConfig(hostname);
  const rootDomain = rootConfig.host;
  const isRootDomainHost =
    hostname === rootDomain ||
    hostname === `www.${rootDomain}` ||
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "" ||
    hostname.startsWith("api.");
  // www → domain utama (301) supaya Google hanya melihat satu versi situs.
  if (hostname === `www.${rootDomain}` && rootDomain.includes(".")) {
    return NextResponse.redirect(`https://${rootDomain}${path}${url.search}`, 301);
  }
  const hasBookingTokenQuery =
    url.pathname.startsWith("/me/bookings/") && url.searchParams.has("token");
  const rootRedirect = resolveRootRedirect(path, {
    hasAdminToken: Boolean(adminToken || accountToken),
    hasCustomerToken: Boolean(customerToken),
    hasBookingTokenQuery:
      url.pathname.startsWith("/user/me/bookings/") &&
      url.searchParams.has("token"),
    search: url.search,
    signedOut: url.searchParams.get("signed_out") === "1",
  });

  if (isRootDomainHost && rootRedirect) {
    return NextResponse.redirect(buildRootRedirectUrl(req, rootRedirect, rootConfig));
  }

  // 2. BYPASS DOMAIN UTAMA & SISTEM
  if (isRootDomainHost) {
    return NextResponse.next();
  }

  // 3. LOGIKA TENANT SLUG
  const tenantSlug = hostname.endsWith(`.${rootDomain}`)
    ? hostname.replace(`.${rootDomain}`, "")
    : null;

  const reservedKeywords = [
    "admin",
    "me",
    "user",
    "tenants",
    "login",
    "register",
    "dashboard",
    "public",
    "api",
  ];

  if (
    tenantSlug &&
    tenantSlug !== "www" &&
    !reservedKeywords.includes(tenantSlug)
  ) {
    if (
      path.startsWith("/user") ||
      // /t/<slug>/... (terms, privacy, halaman kanonik) hanya ada di apex -
      // link relatif dari footer tenant di subdomain dulu jadi 404.
      path.startsWith("/t/") ||
      path.startsWith("/tenants") ||
      path.startsWith("/discovery") ||
      path.startsWith("/jelajah") ||
      path.startsWith("/pricing")
    ) {
      // Permanen (308): halaman ini memang hanya hidup di apex.
      return NextResponse.redirect(
        buildRootUrl(req, path, url.search, rootConfig),
        308,
      );
    }

    const redirectTarget = resolveTenantRedirect(path, {
      hasAdminToken: Boolean(adminToken || accountToken),
      hasCustomerToken: Boolean(customerToken),
      hasBookingTokenQuery,
    });

    if (redirectTarget) {
      if (redirectTarget === "/admin/login") {
        return NextResponse.redirect(
          buildRootUrl(req, "/login", `?next=${encodeURIComponent(publicRequestUrl(req))}`, rootConfig)
        );
      }
      return NextResponse.redirect(new URL(redirectTarget, req.url));
    }

    const rewritePath = path === "/" ? `/${tenantSlug}` : `/${tenantSlug}${path}`;
    const rewriteUrl = new URL(`${rewritePath}${url.search}`, req.url);
    const response = NextResponse.rewrite(rewriteUrl);

    // --- FIX: IDENTITAS TERTUKAR (Cookie Sync) ---
    const currentSlugCookie = req.cookies.get("current_tenant_slug")?.value;

    if (currentSlugCookie !== tenantSlug) {
      const isProd = process.env.NODE_ENV === "production";
      const isLocalHttp = resolveRequestProtocol(req) === "http:" && isLocalRootHost(rootDomain);
      const cookieDomain = process.env.NEXT_PUBLIC_COOKIE_DOMAIN;

      // Update Slug Baru
      response.cookies.set("current_tenant_slug", tenantSlug, {
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
        httpOnly: false,
        sameSite: "lax",
        secure: isProd && !isLocalHttp,
        ...(isProd && cookieDomain ? { domain: cookieDomain } : {}),
      });

    }

    return response;
  }

  return NextResponse.next();
}

function resolveRootDomainConfig(hostname: string) {
  if (isLocalRootHost(hostname)) {
    return { host: hostname, port: "" };
  }

  const configured = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || "")
    .replace(/(^"|"$)/g, "")
    .trim();
  const configuredHost = stripPort(configured);
  const configuredPort = configured.includes(":")
    ? configured.split(":").slice(1).join(":")
    : "";

  if (configuredHost && hostname) {
    if (hostname === configuredHost || hostname.endsWith(`.${configuredHost}`)) {
      return { host: configuredHost, port: configuredPort };
    }
  }

  // Fallback: infer from host (e.g. gaming-demo.bookinaja.com -> bookinaja.com)
  const parts = (hostname || "").split(".").filter(Boolean);
  if (parts.length >= 2) {
    return { host: parts.slice(-2).join("."), port: configuredPort };
  }
  return { host: configuredHost || "bookinaja.local", port: configuredPort };
}

function buildRootUrl(
  req: NextRequest,
  pathname: string,
  search: string,
  rootConfig: { host: string; port: string },
) {
  const rootUrl = new URL(req.url);
  rootUrl.protocol = resolveRequestProtocol(req);
  rootUrl.hostname = rootConfig.host;
  if (rootConfig.port) {
    rootUrl.port = rootConfig.port;
  } else if (!isLocalRootHost(rootConfig.host)) {
    rootUrl.port = "";
  }
  rootUrl.pathname = pathname;
  rootUrl.search = search;
  return rootUrl;
}

function buildRootRedirectUrl(
  req: NextRequest,
  target: string,
  rootConfig: { host: string; port: string },
) {
  const [pathname, rawSearch = ""] = target.split("?");
  const search = rawSearch ? `?${rawSearch}` : "";
  return buildRootUrl(req, pathname, search, rootConfig);
}

function stripPort(value: string) {
  return value.split(":")[0];
}

function isLocalRootHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "lvh.me";
}

// URL publik request (domain tenant asli). Di belakang reverse proxy, req.url
// berisi alamat internal container (mis. https://0.0.0.0:3000/...) → link
// "next" setelah login jadi rusak. Pakai header host (+ x-forwarded-host).
function publicRequestUrl(req: NextRequest) {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  return `${resolveRequestProtocol(req)}//${host}${req.nextUrl.pathname}${req.nextUrl.search}`;
}

function resolveRequestProtocol(req: NextRequest) {
  const forwardedProto = req.headers.get("x-forwarded-proto");
  if (forwardedProto) {
    const normalized = forwardedProto.split(",")[0]?.trim();
    if (normalized === "http" || normalized === "https") {
      return `${normalized}:`;
    }
  }

  return req.nextUrl.protocol || new URL(req.url).protocol;
}

function resolveTenantRedirect(
  path: string,
  auth: {
    hasAdminToken: boolean;
    hasCustomerToken: boolean;
    hasBookingTokenQuery?: boolean;
  },
) {
  const isAdminLogin = path === "/admin/login";
  const isAdminArea = path === "/admin" || path.startsWith("/admin/");
  const isCustomerLogin = path === "/login";
  const isCustomerArea = path === "/me" || path.startsWith("/me/");

  if (isAdminLogin) {
    if (auth.hasAdminToken) {
      return "/admin/dashboard";
    }
    return null;
  }

  if (isAdminArea) {
    if (auth.hasAdminToken) {
      return null;
    }
    return "/admin/login";
  }

  if (isCustomerLogin) {
    if (auth.hasCustomerToken) {
      return "/me";
    }
    return null;
  }

  if (isCustomerArea) {
    if (auth.hasBookingTokenQuery) {
      return null;
    }
    if (auth.hasCustomerToken) {
      return null;
    }
    return "/login";
  }

  return null;
}

function resolveRootRedirect(
  path: string,
  auth: {
    hasAdminToken: boolean;
    hasCustomerToken: boolean;
    hasBookingTokenQuery?: boolean;
    search?: string;
    signedOut?: boolean;
  },
) {
  const isPlatformLogin = path === "/login";
  const isPlatformDashboard = path === "/dashboard" || path.startsWith("/dashboard/");
  const isRootWorkspaceAdminArea =
    path === "/admin" ||
    path === "/admin/dashboard" ||
    path.startsWith("/admin/dashboard/");
  const isCustomerAuthPage =
    path === "/user/login" ||
    path === "/user/register";
  const isCustomerArea = path === "/user" || path === "/user/me" || path.startsWith("/user/me/");
  const isCustomerVerify = path === "/user/verify" || path.startsWith("/user/verify/");

  if (isPlatformLogin) {
    if (auth.signedOut) {
      return null;
    }
    if (auth.hasAdminToken) {
      return "/app";
    }
    return null;
  }

  if (isRootWorkspaceAdminArea) {
    if (auth.hasAdminToken) {
      return "/app/workspaces";
    }
    return "/login";
  }

  if (isPlatformDashboard) {
    if (auth.hasAdminToken) {
      return null;
    }
    if (auth.hasCustomerToken) {
      return "/user/me";
    }
    return `/login${buildNextQuery(path, auth.search)}`;
  }

  if (isCustomerAuthPage) {
    if (auth.hasCustomerToken) {
      return "/user/me";
    }
    return null;
  }

  if (isCustomerVerify) {
    return null;
  }

  if (isCustomerArea) {
    if (auth.hasBookingTokenQuery) {
      return null;
    }
    if (auth.hasCustomerToken) {
      return null;
    }
    return `/user/login${buildNextQuery(path, auth.search)}`;
  }

  return null;
}

function buildNextQuery(pathname: string, search = "") {
  const nextValue = `${pathname}${search || ""}`;
  return `?next=${encodeURIComponent(nextValue)}`;
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|site.webmanifest|robots.txt|android-chrome|apple-touch-icon).*)",
  ],
};

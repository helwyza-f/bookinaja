import { analyzeTenantFeatureAccess, type TenantFeatureKey } from "@/lib/plan-access";
import { expandPermissionKeys } from "@/lib/permission-catalog";

export type AdminSessionUser = {
  id?: string;
  name?: string;
  email?: string;
  logo_url?: string;
  role?: string;
  permission_keys?: string[];
  tenant_id?: string;
  email_verified_at?: string | null;
  password_setup_required?: boolean;
  google_linked?: boolean;
  plan?: string;
  subscription_status?: string;
  plan_features?: string[];
  plan_feature_matrix?: Record<string, string[]>;
};

type RouteRule = {
  prefix: string;
  /** Cocok hanya path persis prefix (tanpa sub-path). */
  exact?: boolean;
  ownerOnly?: boolean;
  permissions?: string[];
  feature?: TenantFeatureKey;
  anyFeatures?: TenantFeatureKey[];
};

export type AdminRouteGate = {
  visible: boolean;
  accessible: boolean;
  lockedByPlan: boolean;
  requiredPlanLabel?: string;
};

const DASHBOARD_PERMISSIONS = [
  "dashboard.read",
  "bookings.read",
  "resources.read",
  "customers.read",
  "expenses.read",
  "pos.read",
  "fnb.read",
  "analytics.read",
  "reports.finance",
];

const ROUTE_RULES: RouteRule[] = [
  { prefix: "/admin/setup", ownerOnly: true },
  { prefix: "/admin/referral", ownerOnly: true },
  { prefix: "/admin/onboarding", permissions: ["settings.content"] },
  { prefix: "/admin/brand", permissions: ["settings.content"] },
  { prefix: "/admin/feedback", ownerOnly: true },
  { prefix: "/admin/community", ownerOnly: true },
  { prefix: "/admin/growth", ownerOnly: true },
  { prefix: "/admin/settings/staff", permissions: ["staff.manage"], anyFeatures: ["staff_accounts", "role_permissions"] },
  { prefix: "/admin/settings/crm", ownerOnly: true, anyFeatures: ["crm_basic", "customer_import", "whatsapp_blast"] },
  { prefix: "/admin/settings/promo", permissions: ["promos.read"] },
  { prefix: "/admin/settings/payment-methods", permissions: ["settings.payments"], anyFeatures: ["payment_method_management", "manual_payment_verification"] },
  { prefix: "/admin/settings/payment-gateway", permissions: ["settings.payments"], anyFeatures: ["payment_method_management"] },
  { prefix: "/admin/settings/bookinaja-pay", permissions: ["settings.payments"] },
  { prefix: "/admin/settings/pembayaran", permissions: ["settings.payments"] },
  { prefix: "/admin/settings/payment-policy", permissions: ["settings.payments"] },
  { prefix: "/admin/settings/payment-setup", permissions: ["settings.payments"] },
  { prefix: "/admin/settings/pricing-rules", permissions: ["settings.content"], anyFeatures: ["pricing_rules_flexible"] },
  { prefix: "/admin/settings/bogo-promos", permissions: ["settings.content"], anyFeatures: ["pricing_rules_flexible"] },
  { prefix: "/admin/settings/loyalty", ownerOnly: true, anyFeatures: ["membership_enabled"] },
  { prefix: "/admin/settings/nota", permissions: ["settings.receipts"] },
  { prefix: "/admin/settings/booking-questions", permissions: ["settings.content"] },
  { prefix: "/admin/settings/staff-reminders", permissions: ["settings.content"] },
  { prefix: "/admin/settings/smart-point", ownerOnly: true, feature: "smart_device" },
  { prefix: "/admin/settings", ownerOnly: true },
  { prefix: "/admin/analytics", permissions: ["analytics.read"], feature: "advanced_analytics" },
  // Laporan penjualan per kanal (reports.cashier / reports.booking): hub + Penjualan/Transaksi/Uang Masuk saja.
  // reports.finance (alias lama reports.read) mencakup keduanya. Sub-laporan
  // keuangan & operasional lain = reports.finance.
  { prefix: "/admin/reports", exact: true, permissions: ["reports.cashier", "reports.booking"] },
  { prefix: "/admin/reports/sales", permissions: ["reports.cashier", "reports.booking"] },
  { prefix: "/admin/reports/transactions", permissions: ["reports.cashier", "reports.booking"] },
  { prefix: "/admin/reports/cash-in", permissions: ["reports.cashier", "reports.booking"] },
  // Laporan Stok = izin stok (paritas mobile: inventoryRead), bukan reports.finance.
  { prefix: "/admin/reports/stock", permissions: ["inventory.read"], feature: "inventory" },
  { prefix: "/admin/reports", permissions: ["reports.finance"] },
  { prefix: "/admin/resources", permissions: ["resources.read"] },
  { prefix: "/admin/devices", permissions: ["devices.read"], feature: "smart_device" },
  { prefix: "/admin/expenses", permissions: ["expenses.read"] },
  { prefix: "/admin/bookings", permissions: ["bookings.read"] },
  { prefix: "/admin/pos", permissions: ["pos.read"] },
  { prefix: "/admin/fnb", permissions: ["fnb.read"] },
  { prefix: "/admin/inventory", permissions: ["inventory.read"], feature: "inventory" },
  { prefix: "/admin/loyalty", anyFeatures: ["membership_enabled"] },
  { prefix: "/admin/customers", permissions: ["customers.read"] },
  { prefix: "/admin/dashboard", permissions: DASHBOARD_PERMISSIONS },
];

export function normalizeAdminPath(pathname: string) {
  const adminIndex = pathname.indexOf("/admin");
  if (adminIndex >= 0) {
    return pathname.slice(adminIndex);
  }
  return pathname;
}

export function hasPermission(
  user: AdminSessionUser | null | undefined,
  required: string | string[],
) {
  if (user?.role === "owner") return true;
  const requiredList = Array.isArray(required) ? required : [required];
  const permissions = expandPermissionKeys(user?.permission_keys);
  return requiredList.some((permission) => permissions.includes(permission));
}

export function canAccessAdminRoute(
  pathname: string,
  user: AdminSessionUser | null | undefined,
) {
  return getAdminRouteGate(pathname, user).accessible;
}

export function getAdminRouteGate(
  pathname: string,
  user: AdminSessionUser | null | undefined,
): AdminRouteGate {
  const normalizedPath = normalizeAdminPath(pathname);

  if (
    normalizedPath === "/admin" ||
    normalizedPath === "/admin/forbidden" ||
    normalizedPath === "/admin/login"
  ) {
    return { visible: true, accessible: true, lockedByPlan: false };
  }

  const matchingRule = ROUTE_RULES.find((rule) =>
    normalizedPath === rule.prefix || (!rule.exact && normalizedPath.startsWith(`${rule.prefix}/`)),
  );

  if (!matchingRule) {
    return { visible: true, accessible: true, lockedByPlan: false };
  }

  if (matchingRule.ownerOnly) {
    if (user?.role !== "owner") {
      return { visible: false, accessible: false, lockedByPlan: false };
    }
  }

  if (matchingRule.feature || matchingRule.anyFeatures?.length) {
    const analysis = analyzeTenantFeatureAccess(user || {}, {
      feature: matchingRule.feature,
      anyFeatures: matchingRule.anyFeatures,
    });
    if (!analysis.accessible) {
      return {
        visible: user?.role === "owner",
        accessible: user?.role === "owner",
        lockedByPlan: true,
        requiredPlanLabel: analysis.requiredPlanLabel,
      };
    }
  }

  if (!matchingRule.permissions || matchingRule.permissions.length === 0) {
    return { visible: true, accessible: true, lockedByPlan: false };
  }

  const allowed = hasPermission(user, matchingRule.permissions);
  return {
    visible: allowed,
    accessible: allowed,
    lockedByPlan: false,
  };
}

export function getRouteUpgradeHref(pathname: string) {
  return `/admin/settings/billing/subscribe?source=${encodeURIComponent(normalizeAdminPath(pathname))}`;
}

export function getFirstAccessibleAdminPath(
  user: AdminSessionUser | null | undefined,
) {
  if (canAccessAdminRoute("/admin/dashboard", user)) {
    return "/admin/dashboard";
  }

  const fallback = [
    "/admin/bookings",
    "/admin/pos",
    "/admin/resources",
    "/admin/devices",
    "/admin/fnb",
    "/admin/expenses",
    "/admin/customers",
  ].find((path) => canAccessAdminRoute(path, user));

  return fallback || "/admin/forbidden";
}

export function canAccessDashboard(user: AdminSessionUser | null | undefined) {
  return canAccessAdminRoute("/admin/dashboard", user);
}

export function isOwner(user: AdminSessionUser | null | undefined) {
  return user?.role === "owner";
}
